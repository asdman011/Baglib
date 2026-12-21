#!/usr/bin/env python3
"""KEY-688: shrinks the Tesseract folder the OCR pack ships, without changing what it reads.

UB Mannheim's Windows build carries libraries tesseract.exe never loads (they serve the training tools) and about
93 MB of DWARF debugging data inside libtesseract-5.dll. This script:

  1. walks the import tables from tesseract.exe and deletes every other .dll in the folder;
  2. drops the trailing .debug_* sections (and with them the unverifiable signature) from tesseract.exe and the
     libraries it loads.

The training .exe files, docs and tessdata/ stay; electron-builder.yml ships only tesseract.exe and *.dll.
Checked on 2026-12-21: BagLib's OCR worker gave byte-identical text on all 18 benchmark pages (9 Arabic, 9 English)
at the same speed, folder 160 MB -> 22 MB as shipped. Standard library only; run it with any Python 3.

Usage: trim-tesseract.py <tesseract folder> [--dry-run]
"""
from __future__ import annotations

import argparse
import struct
import sys
from pathlib import Path


def _sections(data: bytes) -> tuple[int, int, list[tuple[str, int, int, int, int]]]:
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe:pe + 4] != b"PE\0\0":
        raise ValueError("not a PE file")
    count = struct.unpack_from("<H", data, pe + 6)[0]
    optional = pe + 24
    table = optional + struct.unpack_from("<H", data, pe + 20)[0]
    symbols, symbol_count = struct.unpack_from("<II", data, pe + 12)
    strings = symbols + symbol_count * 18
    result = []
    for index in range(count):
        raw, virtual_size, virtual_address, raw_size, raw_pointer = struct.unpack_from("<8sIIII", data, table + index * 40)
        name = raw.rstrip(b"\0").decode("latin-1")
        if name.startswith("/") and symbols:
            start = strings + int(name[1:])
            name = data[start:data.index(b"\0", start)].decode("latin-1")
        result.append((name, virtual_size, virtual_address, raw_size, raw_pointer))
    return pe, table, result


def imports(path: Path) -> list[str]:
    """Names of the DLLs a PE file imports directly."""
    data = path.read_bytes()
    pe, _table, sections = _sections(data)
    optional = pe + 24
    magic = struct.unpack_from("<H", data, optional)[0]
    directory = optional + (112 if magic == 0x20B else 96)
    rva = struct.unpack_from("<I", data, directory + 8)[0]
    if not rva:
        return []

    def offset(address: int) -> int:
        for _name, virtual_size, virtual_address, raw_size, raw_pointer in sections:
            if virtual_address <= address < virtual_address + max(virtual_size, raw_size):
                return raw_pointer + address - virtual_address
        raise ValueError("address outside the file")

    names, entry = [], offset(rva)
    while True:
        name_rva = struct.unpack_from("<5I", data, entry)[3]
        if not name_rva:
            return names
        start = offset(name_rva)
        names.append(data[start:data.index(b"\0", start)].decode("latin-1"))
        entry += 20


def strip_debug(path: Path, dry_run: bool = False) -> int:
    """Removes trailing .debug_* sections; returns the bytes saved (0 when there are none or they are not last)."""
    data = bytearray(path.read_bytes())
    pe, table, sections = _sections(bytes(data))
    keep = [section for section in sections if not section[0].startswith(".debug")]
    if len(keep) == len(sections) or any(not s[0].startswith(".debug") for s in sections[len(keep):]):
        return 0
    optional = pe + 24
    end = max(raw_pointer + raw_size for _n, _v, _a, raw_size, raw_pointer in keep)
    # The certificate table sits after the debug data, so cutting the file drops it. UB Mannheim signs only
    # tesseract.exe and libtesseract-5.dll, and on Windows 11 neither signature verifies (Get-AuthenticodeSignature:
    # UnknownError, 2026-12-21); the other 25 libraries are unsigned. The certificate entry is cleared to match.
    certificate = optional + (112 if struct.unpack_from("<H", data, optional)[0] == 0x20B else 96) + 32
    struct.pack_into("<II", data, certificate, 0, 0)
    alignment = struct.unpack_from("<I", data, optional + 32)[0]
    _name, virtual_size, virtual_address, _raw, _pointer = keep[-1]
    struct.pack_into("<H", data, pe + 6, len(keep))
    struct.pack_into("<II", data, pe + 12, 0, 0)
    struct.pack_into("<I", data, optional + 56, (virtual_address + virtual_size + alignment - 1) // alignment * alignment)
    struct.pack_into("<I", data, optional + 64, 0)
    for index in range(len(keep), len(sections)):
        data[table + index * 40:table + index * 40 + 40] = b"\0" * 40
    saved = len(data) - end
    if not dry_run:
        path.write_bytes(bytes(data[:end]))
    return saved


def needed(folder: Path) -> set[str]:
    present = {item.name.lower(): item for item in folder.iterdir() if item.is_file()}
    found: set[str] = set()
    pending = ["tesseract.exe"]
    while pending:
        name = pending.pop().lower()
        if name in found or name not in present:
            continue
        found.add(name)
        pending.extend(imports(present[name]))
    return found


def trim(folder: Path, dry_run: bool = False) -> dict:
    if not (folder / "tesseract.exe").is_file():
        raise SystemExit(f"tesseract.exe not found in {folder}")
    keep = needed(folder)
    removed = saved = 0
    for item in sorted(folder.iterdir()):
        if item.is_file() and item.suffix.lower() == ".dll" and item.name.lower() not in keep:
            removed += item.stat().st_size
            if not dry_run:
                item.unlink()
    for item in sorted(folder.iterdir()):
        if item.is_file() and item.name.lower() in keep:
            saved += strip_debug(item, dry_run)
    shipped = sum(item.stat().st_size for item in folder.iterdir() if item.is_file() and item.name.lower() in keep)
    return {"libraries": len(keep), "removedMB": round(removed / 2**20, 1), "debugMB": round(saved / 2**20, 1),
            "shippedMB": round((shipped - (saved if dry_run else 0)) / 2**20, 1)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    print(trim(args.folder, args.dry_run))


if __name__ == "__main__":
    sys.exit(main())
