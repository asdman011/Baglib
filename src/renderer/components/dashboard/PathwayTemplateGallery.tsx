import type { PathwayKind } from '../../../shared/pathways';
import type { TranslationKey } from '../../translations';

/** Ready-made structures. Names and outlines are localized text; they name no books (ADR-009).
 *  KEY-754: they are shown, with the learner's own templates, in the New pathway dialog. */
export const BUILT_IN_TEMPLATES: { id: string; name: TranslationKey; outline: TranslationKey; kind: PathwayKind }[] = [
  { id: 'research', name: 'pathwayTemplateResearch', outline: 'pathwayOutlineResearch', kind: 'research' },
  { id: 'book', name: 'pathwayTemplateBook', outline: 'pathwayOutlineBook', kind: 'curriculum' },
  { id: 'staged', name: 'pathwayTemplateStaged', outline: 'pathwayOutlineStaged', kind: 'curriculum' },
];
