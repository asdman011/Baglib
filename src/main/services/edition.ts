import fs from 'node:fs';
import path from 'node:path';
import { FULL_EDITION, parseEdition, type Edition } from '../../shared/edition';

let known: Edition | null = null;

/** Read once. BAGLIB_EDITION names a file for a development run that should look like the installed version. */
export function edition(): Edition {
  if (known) return known;
  const file = (process.defaultApp && process.env.BAGLIB_EDITION) || (process.resourcesPath ? path.join(process.resourcesPath, 'edition.json') : '');
  try { known = file ? parseEdition(fs.readFileSync(file, 'utf8')) : FULL_EDITION; } catch { known = FULL_EDITION; }
  return known;
}

export function setEditionForTests(value: Edition | null): void { known = value; }
