import fs from 'node:fs';
import path from 'node:path';

/**
 * KEY-470: parts of BagLib added after installing live under `<profile>/features`, with the same folders as the
 * installer's resources. Set once at start; code that runs outside Electron simply finds nothing here.
 */
let root: string | null = null;

export function setAddedResources(directory: string | null): void { root = directory; }

/** The added copy of a resource folder or file, when there is one. */
export function addedResource(relative: string): string | null {
  if (!root) return null;
  const found = path.join(root, relative);
  return fs.existsSync(found) ? found : null;
}

/** True for a link to the installer's own folder rather than an added copy. */
export function isLinkedPart(file: string): boolean {
  try { return fs.lstatSync(file).isSymbolicLink(); } catch { return false; }
}

/**
 * The PDF tools and text recognition are folders of one engine folder. When one of them was added later, the others are
 * linked beside it, so every tool still finds the whole engine in one place. Nothing is copied.
 */
export function mergeEngineParts(installed: string, added: string): void {
  let names: string[];
  try { names = fs.readdirSync(installed); } catch { return; }
  for (const name of names) {
    const link = path.join(added, name);
    try {
      const target = path.join(installed, name);
      if (isLinkedPart(link)) { if (fs.existsSync(link)) continue; fs.unlinkSync(link); }
      else if (fs.existsSync(link)) continue;
      if (fs.statSync(target).isDirectory()) fs.symlinkSync(target, link, 'junction');
    } catch { /* the part stays where it is */ }
  }
}
