/**
 * pdf.js takes a process of Electron other than the main one for a web page, and then cannot read anything there.
 * Call it before pdf.js is loaded in a utility process.
 */
export function asNodeProcess(): void {
  if ((process as { type?: string }).type === 'utility') Object.defineProperty(process, 'type', { value: 'browser', configurable: true });
}
