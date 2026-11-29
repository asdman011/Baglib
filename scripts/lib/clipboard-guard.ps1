# Keeps the user's Windows clipboard safe while a live test uses it. Started by clipboard-guard.cjs, never by hand.
# It copies every clipboard format it can read (text, HTML, RTF, images, copied files, private formats) into its own
# memory, prints "ready", and puts them back when its input closes, which also happens if the test crashes.
# Nothing is written to disk. If another program wrote to the clipboard meanwhile, that newer content is kept.
param([int]$TestProcess)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
public static class ClipboardGuard {
  [DllImport("user32.dll", SetLastError = true)] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint format);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr data);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr handle);
  [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr handle);
  // Handles that are not plain memory. Windows makes the bitmap ones again from the DIB formats.
  static readonly HashSet<uint> skipped = new HashSet<uint> { 2, 3, 9, 14, 0x80, 0x82, 0x83, 0x8E };
  static bool Open(IntPtr owner) { for (int i = 0; i < 100; i++) { if (OpenClipboard(owner)) return true; Thread.Sleep(20); } return false; }
  public static List<KeyValuePair<uint, byte[]>> Save() {
    var saved = new List<KeyValuePair<uint, byte[]>>();
    if (!Open(IntPtr.Zero)) throw new Exception("clipboard busy");
    try {
      for (uint format = EnumClipboardFormats(0); format != 0; format = EnumClipboardFormats(format)) {
        if (skipped.Contains(format) || (format >= 0x300 && format <= 0x3FF)) continue;
        IntPtr handle = GetClipboardData(format);
        if (handle == IntPtr.Zero) continue;
        ulong size = GlobalSize(handle).ToUInt64();
        if (size == 0 || size > 268435456) continue;
        IntPtr pointer = GlobalLock(handle);
        if (pointer == IntPtr.Zero) continue;
        try { var bytes = new byte[size]; Marshal.Copy(pointer, bytes, 0, (int)size); saved.Add(new KeyValuePair<uint, byte[]>(format, bytes)); }
        finally { GlobalUnlock(handle); }
      }
    } finally { CloseClipboard(); }
    return saved;
  }
  public static bool Restore(List<KeyValuePair<uint, byte[]>> saved, IntPtr owner) {
    if (!Open(owner)) return false;
    try {
      EmptyClipboard();
      foreach (var item in saved) {
        IntPtr handle = GlobalAlloc(0x0042, (UIntPtr)(ulong)item.Value.Length);
        IntPtr pointer = GlobalLock(handle);
        Marshal.Copy(item.Value, 0, pointer, item.Value.Length);
        GlobalUnlock(handle);
        if (SetClipboardData(item.Key, handle) == IntPtr.Zero) GlobalFree(handle);
      }
    } finally { CloseClipboard(); }
    return true;
  }
  // On a thread of its own: reading the console input blocks, and the watch has to keep running.
  public static System.Threading.Tasks.Task WaitForEnd() { return System.Threading.Tasks.Task.Factory.StartNew(() => { Console.In.Read(); }, System.Threading.Tasks.TaskCreationOptions.LongRunning); }
  public static uint Writer() { uint process; IntPtr window = GetClipboardOwner(); if (window == IntPtr.Zero) return 0; GetWindowThreadProcessId(window, out process); return process; }
}
'@
$saved = [ClipboardGuard]::Save()
$sequence = [ClipboardGuard]::GetClipboardSequenceNumber()
$byTest = $false
$window = New-Object System.Windows.Forms.NativeWindow
$window.CreateHandle((New-Object System.Windows.Forms.CreateParams))
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
$end = [ClipboardGuard]::WaitForEnd()
$changed = $false
function Watch-Writer {
  $now = [ClipboardGuard]::GetClipboardSequenceNumber()
  if ($now -eq $script:sequence) { return }
  $script:sequence = $now
  $script:changed = $true
  # Electron's own window owns what the test writes. Any other owner, or none, means another program wrote last.
  $writer = [ClipboardGuard]::Writer()
  # A test that died takes its window with it, which Windows also counts as a change.
  if ($writer -eq 0 -and -not (Get-Process -Id $TestProcess -ErrorAction SilentlyContinue)) { return }
  $script:byTest = $writer -eq $TestProcess
}
do { Watch-Writer; $finished = $end.Wait(40) } until ($finished -or -not (Get-Process -Id $TestProcess -ErrorAction SilentlyContinue))
Watch-Writer
$result = 'unchanged'
if ($byTest) { if ([ClipboardGuard]::Restore($saved, $window.Handle)) { $result = 'restored' } else { $result = 'failed' } }
elseif ($changed) { $result = 'kept' }
[Console]::Out.WriteLine($result + ' ' + $saved.Count); [Console]::Out.Flush()
