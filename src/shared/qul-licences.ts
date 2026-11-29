import licences from './data/qul-licences.json';

const notes = licences.notes as Record<string, string>;
const unchecked = new Set<string>(licences.unchecked);

/** What QUL's Licence tab says about a resource, in its own words, or nothing (KEY-488). */
export const qulLicence = (id: string): string | undefined => notes[id];

export type QulRights = 'copyrighted' | 'stated' | 'unstated' | 'unknown';
/** `unstated`: QUL itself says it has no copyright information. `unknown`: its page was not read. */
export const qulRights = (id: string, copyrighted: boolean): QulRights => copyrighted ? 'copyrighted' : notes[id] ? 'stated' : unchecked.has(id) || !/^[a-z-]+\/\d+$/u.test(id) ? 'unknown' : 'unstated';
