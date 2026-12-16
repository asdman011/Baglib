/**
 * Baglib — Tag Domain Types
 */

export type TagOrigin = 'manual' | 'calibre' | 'import' | 'ai' | 'folder';

export interface Tag {
  id: string;
  name: string;
  origin?: TagOrigin;
  category?: string | null;
}

export interface TagWithCount extends Tag {
  workCount: number;
}

export interface TagCreateInput {
  name: string;
  origin?: TagOrigin;
  category?: string | null;
}

export interface TagUpdateInput {
  id: string;
  name: string;
}

export interface TagMergeInput {
  sourceTagId: string;
  targetTagId: string;
}
