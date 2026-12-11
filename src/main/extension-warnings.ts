/**
 * Baglib — Electron's extension load warnings, shortened (KEY-620).
 *
 * Electron prints a multi-line "ExtensionLoadWarning" every time an extension loads into a session, for permissions
 * it does not implement (cookies, contextMenus, privacy, webNavigation, identity) and for Manifest V2. BagLib loads
 * the same extensions into several browsing sessions, so each launch printed the same blocks again and again. They
 * are harmless: BagLib's own shims cover what those extensions need. This keeps one short line per extension per run.
 */
import fs from 'node:fs';
import path from 'node:path';

const PREFIX = 'Warnings loading extension at ';

/** The short line for one Electron warning, or null when it is not an extension load warning. */
export function summarizeExtensionWarning(text: string, nameOf: (dir: string) => string | null = manifestName): { key: string; line: string } | null {
  if (!text.startsWith(PREFIX)) return null;
  const [head, ...rest] = text.split(/\r?\n/u);
  const dir = head.slice(PREFIX.length).replace(/:\s*$/u, '').trim();
  const unknown = rest.map(line => /Permission '([^']+)' is unknown/u.exec(line)?.[1]).filter((p): p is string => !!p);
  const mv2 = rest.some(line => /Manifest version 2 is deprecated/u.test(line));
  const other = rest.map(line => line.trim()).filter(line => line && !/Permission '[^']+' is unknown|Manifest version 2 is deprecated/u.test(line));
  const parts = [
    unknown.length ? `Electron lacks ${unknown.join(', ')}` : '',
    mv2 ? 'Manifest V2' : '',
    ...other,
  ].filter(Boolean);
  const name = nameOf(dir) ?? path.basename(dir);
  return { key: `${dir}\n${parts.join('|')}`, line: `[baglib:extensions] ${name}: ${parts.join('; ')} (harmless).` };
}

function manifestName(dir: string): string | null {
  try {
    const name = (JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { name?: unknown }).name;
    return typeof name === 'string' && !name.startsWith('__MSG_') ? name : null;
  } catch {
    return null;
  }
}

let installed = false;

/** Routes Electron's extension load warnings through `summarizeExtensionWarning`, once each per run. */
export function installExtensionWarningFilter(log: (line: string) => void = line => console.info(line)): void {
  if (installed) return;
  installed = true;
  const seen = new Set<string>();
  const original = process.emitWarning.bind(process) as (...args: unknown[]) => void;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const type = typeof rest[0] === 'string' ? rest[0] : (rest[0] as { type?: string } | undefined)?.type;
    if (type === 'ExtensionLoadWarning') {
      const summary = summarizeExtensionWarning(typeof warning === 'string' ? warning : warning.message);
      if (summary) {
        if (!seen.has(summary.key)) { seen.add(summary.key); log(summary.line); }
        return;
      }
    }
    original(warning, ...rest);
  }) as typeof process.emitWarning;
}
