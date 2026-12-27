interface TagRow { id: string; name: string; origin: 'manual' | 'calibre' | 'import' | 'ai' | 'folder'; category?: string; workCount: number; usage_count: number; usageCount: number; }
import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { withKnowledgeHistory } from '../../services/knowledge-history';
import { getDatabase } from '../connection';
import { normalizeTagMatchKey } from '../../../shared/folder-tags';
import type {
  Tag,
  TagWithCount,
  TagCreateInput,
  TagUpdateInput,
  TagMergeInput,
} from '../../../shared/types/tag';
import type { ITagRepository } from '../../../shared/types/repository';

export class SqliteTagRepository implements ITagRepository {
  constructor(private db?: Database) {}

  private getDb(): Database {
    return this.db ?? getDatabase();
  }

  /**
   * Creates a new tag or returns the existing tag if one with the same name already exists.
   */
  public createTag(name: string, category?: string): Tag {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      throw new Error('Tag name cannot be empty');
    }

    const db = this.getDb();
    const existing = db.prepare('SELECT id, name, origin, category FROM tag WHERE LOWER(name) = LOWER(?)').get(trimmed) as TagRow | undefined;
    if (existing) {
      return {
        id: existing.id,
        name: existing.name,
        origin: existing.origin || 'manual',
        category: existing.category || null,
      };
    }

    const id = randomUUID();
    const cat = category || 'subject';
    db.prepare('INSERT INTO tag (id, name, origin, category) VALUES (?, ?, ?, ?)').run(
      id,
      trimmed,
      'manual',
      cat
    );

    return {
      id,
      name: trimmed,
      origin: 'manual',
      category: cat,
    };
  }

  /**
   * Retrieves all tags with their associated work count.
   */
  public getAllTags(): TagWithCount[] {
    const db = this.getDb();
    const rows = db.prepare(`
      SELECT 
        t.id,
        t.name,
        t.origin,
        t.category,
        COUNT(DISTINCT wt.work_id) as workCount
      FROM tag t
      LEFT JOIN work_tag wt ON wt.tag_id = t.id
      GROUP BY t.id
      ORDER BY t.name COLLATE NOCASE ASC
    `).all() as TagRow[];

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      origin: r.origin || 'manual',
      category: r.category || null,
      workCount: Number(r.workCount) || 0,
    }));
  }

  /**
   * Retrieves most popular tags sorted by work count descending.
   */
  public getPopularTags(limit: number = 20): TagWithCount[] {
    const db = this.getDb();
    const rows = db.prepare(`
      SELECT 
        t.id,
        t.name,
        t.origin,
        t.category,
        COUNT(DISTINCT wt.work_id) as workCount
      FROM tag t
      LEFT JOIN work_tag wt ON wt.tag_id = t.id
      GROUP BY t.id
      ORDER BY workCount DESC, t.name COLLATE NOCASE ASC
      LIMIT ?
    `).all(limit) as TagRow[];

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      origin: r.origin || 'manual',
      category: r.category || null,
      workCount: Number(r.workCount) || 0,
    }));
  }

  /**
   * Renames a tag and synchronizes its occurrence in work metadata JSON.
   */
  public updateTag(id: string, name: string): Tag {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      throw new Error('Tag name cannot be empty');
    }

    const db = this.getDb();
    const tag = db.prepare('SELECT id, name, origin, category FROM tag WHERE id = ?').get(id) as TagRow | undefined;
    if (!tag) {
      throw new Error(`Tag with ID "${id}" not found`);
    }

    if (tag.name === trimmed) {
      return {
        id: tag.id,
        name: tag.name,
        origin: tag.origin || 'manual',
        category: tag.category || null,
      };
    }

    // Check if another tag already uses this name
    const collision = db.prepare('SELECT id FROM tag WHERE LOWER(name) = LOWER(?) AND id != ?').get(trimmed, id);
    if (collision) {
      throw new Error(`A tag with name "${trimmed}" already exists. Use merge instead.`);
    }

    const oldName = tag.name;

    const tx = db.transaction(() => {
      db.prepare('UPDATE tag SET name = ? WHERE id = ?').run(trimmed, id);

      // Fetch all works associated with this tag to update metadata_json
      const affectedWorks = db.prepare('SELECT work_id FROM work_tag WHERE tag_id = ?').all(id) as { work_id: string }[];
      if (affectedWorks.length > 0) {
        const selectMeta = db.prepare('SELECT metadata_json FROM work WHERE id = ?');
        const updateMeta = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');

        for (const { work_id } of affectedWorks) {
          const row = selectMeta.get(work_id) as { metadata_json?: string } | undefined;
          if (row?.metadata_json) {
            try {
              const meta = JSON.parse(row.metadata_json);
              if (Array.isArray(meta.tags)) {
                meta.tags = meta.tags.map((t: string) => (t === oldName ? trimmed : t));
                // Remove duplicates if any
                meta.tags = Array.from(new Set(meta.tags));
                updateMeta.run(JSON.stringify(meta), work_id);
              }
            } catch {
              // Ignore corrupted metadata JSON
            }
          }
        }
      }
    });

    withKnowledgeHistory(db,(db.prepare('SELECT knowledge_id AS id FROM knowledge_tag WHERE tag_id=?').all(id) as {id:string}[]).map(row=>row.id),'tag-update',()=>tx());

    return {
      id: tag.id,
      name: trimmed,
      origin: tag.origin || 'manual',
      category: tag.category || null,
    };
  }

  /**
   * Deletes a tag, removing work_tag associations and updating work metadata JSON.
   */
  public deleteTag(id: string): boolean {
    const db = this.getDb();
    const tag = db.prepare('SELECT id, name FROM tag WHERE id = ?').get(id) as { id: string; name: string } | undefined;
    if (!tag) {
      return false;
    }

    const tx = db.transaction(() => {
      const affectedWorks = db.prepare('SELECT work_id FROM work_tag WHERE tag_id = ?').all(id) as { work_id: string }[];

      // Delete relational associations
      db.prepare('DELETE FROM work_tag WHERE tag_id = ?').run(id);
      db.prepare('DELETE FROM knowledge_tag WHERE tag_id = ?').run(id);
      db.prepare('DELETE FROM tag WHERE id = ?').run(id);

      // Clean metadata_json on works
      if (affectedWorks.length > 0) {
        const selectMeta = db.prepare('SELECT metadata_json FROM work WHERE id = ?');
        const updateMeta = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');

        for (const { work_id } of affectedWorks) {
          const row = selectMeta.get(work_id) as { metadata_json?: string } | undefined;
          if (row?.metadata_json) {
            try {
              const meta = JSON.parse(row.metadata_json);
              if (Array.isArray(meta.tags)) {
                meta.tags = meta.tags.filter((t: string) => t !== tag.name);
                updateMeta.run(JSON.stringify(meta), work_id);
              }
            } catch {
              // Ignore malformed JSON
            }
          }
        }
      }
    });

    withKnowledgeHistory(db,(db.prepare('SELECT knowledge_id AS id FROM knowledge_tag WHERE tag_id=?').all(id) as {id:string}[]).map(row=>row.id),'tag-delete',()=>tx());
    return true;
  }

  /**
   * Merges source tag into target tag. Re-points all work_tag links, cleans metadata, and removes source tag.
   */
  public mergeTags(sourceTagId: string, targetTagId: string): number {
    if (sourceTagId === targetTagId) {
      return 0;
    }

    const db = this.getDb();
    const sourceTag = db.prepare('SELECT id, name FROM tag WHERE id = ?').get(sourceTagId) as { id: string; name: string } | undefined;
    const targetTag = db.prepare('SELECT id, name FROM tag WHERE id = ?').get(targetTagId) as { id: string; name: string } | undefined;

    if (!sourceTag) {
      throw new Error(`Source tag with ID "${sourceTagId}" not found`);
    }
    if (!targetTag) {
      throw new Error(`Target tag with ID "${targetTagId}" not found`);
    }

    const tx = db.transaction(() => {
      // Find all works tagged with source tag
      const sourceWorks = db.prepare('SELECT work_id FROM work_tag WHERE tag_id = ?').all(sourceTagId) as { work_id: string }[];
      
      const insertWorkTag = db.prepare('INSERT OR IGNORE INTO work_tag (work_id, tag_id) VALUES (?, ?)');
      const deleteWorkTag = db.prepare('DELETE FROM work_tag WHERE tag_id = ?');
      const selectMeta = db.prepare('SELECT metadata_json FROM work WHERE id = ?');
      const updateMeta = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');

      for (const { work_id } of sourceWorks) {
        // Link to target
        insertWorkTag.run(work_id, targetTagId);

        // Sync metadata JSON
        const row = selectMeta.get(work_id) as { metadata_json?: string } | undefined;
        if (row?.metadata_json) {
          try {
            const meta = JSON.parse(row.metadata_json);
            if (Array.isArray(meta.tags)) {
              // Replace sourceTag.name with targetTag.name
              meta.tags = meta.tags.map((t: string) => (t === sourceTag.name ? targetTag.name : t));
              meta.tags = Array.from(new Set(meta.tags));
              updateMeta.run(JSON.stringify(meta), work_id);
            }
          } catch {
            // ignore
          }
        }
      }

      // Delete all links to source tag
      deleteWorkTag.run(sourceTagId);
      db.prepare('INSERT OR IGNORE INTO knowledge_tag(knowledge_id,tag_id) SELECT knowledge_id,? FROM knowledge_tag WHERE tag_id=?').run(targetTagId,sourceTagId);
      db.prepare('DELETE FROM knowledge_tag WHERE tag_id = ?').run(sourceTagId);

      // Delete source tag itself
      db.prepare('DELETE FROM tag WHERE id = ?').run(sourceTagId);

      return sourceWorks.length;
    });

    return withKnowledgeHistory(db,(db.prepare('SELECT knowledge_id AS id FROM knowledge_tag WHERE tag_id=?').all(sourceTagId) as {id:string}[]).map(row=>row.id),'tag-merge',()=>tx());
  }

  /**
   * Applies folder-derived tags to newly created Works in a single database transaction.
   * Reuses existing tags matching after trimming and Arabic normalization (keeping ة/ه distinct),
   * creates missing tags with origin 'folder', links via INSERT OR IGNORE, and syncs metadata_json.tags.
   */
  public applyFolderTagsBatch(
    assignments: readonly { workId: string; tags: readonly string[] }[]
  ): { tagsCreated: number; linksAdded: number } {
    if (!assignments || assignments.length === 0) {
      return { tagsCreated: 0, linksAdded: 0 };
    }

    const db = this.getDb();
    const tx = db.transaction(() => {
      const existingRows = db
        .prepare('SELECT id, name FROM tag ORDER BY rowid ASC')
        .all() as { id: string; name: string }[];
      const tagByKey = new Map<string, { id: string; name: string }>();
      for (const row of existingRows) {
        const key = normalizeTagMatchKey(row.name);
        if (key && !tagByKey.has(key)) {
          tagByKey.set(key, { id: row.id, name: row.name });
        }
      }

      const insertTag = db.prepare(
        'INSERT OR IGNORE INTO tag (id, name, origin, category) VALUES (?, ?, ?, ?)'
      );
      const selectExactTag = db.prepare('SELECT id, name FROM tag WHERE name = ?');
      const insertWorkTag = db.prepare(
        'INSERT OR IGNORE INTO work_tag (work_id, tag_id) VALUES (?, ?)'
      );
      const selectWorkMeta = db.prepare('SELECT metadata_json FROM work WHERE id = ?');
      const updateWorkMeta = db.prepare('UPDATE work SET metadata_json = ? WHERE id = ?');

      let tagsCreated = 0;
      let linksAdded = 0;

      for (const assignment of assignments) {
        const { workId, tags } = assignment;
        if (!workId || !tags || tags.length === 0) continue;

        const workRow = selectWorkMeta.get(workId) as { metadata_json?: string } | undefined;
        if (!workRow) continue;

        const resolvedNames: string[] = [];
        const seenWorkKeys = new Set<string>();

        for (const rawName of tags) {
          const trimmed = (rawName || '').trim();
          const key = normalizeTagMatchKey(trimmed);
          if (!key || seenWorkKeys.has(key)) continue;
          seenWorkKeys.add(key);

          let tag = tagByKey.get(key);
          if (!tag) {
            const newId = randomUUID();
            const info = insertTag.run(newId, trimmed, 'folder', 'subject');
            if (info.changes > 0) {
              tag = { id: newId, name: trimmed };
              tagsCreated++;
            } else {
              const fallback = selectExactTag.get(trimmed) as { id: string; name: string } | undefined;
              if (fallback) tag = fallback;
            }
            if (tag) {
              tagByKey.set(key, tag);
            }
          }

          if (tag) {
            const linkInfo = insertWorkTag.run(workId, tag.id);
            linksAdded += linkInfo.changes;
            resolvedNames.push(tag.name);
          }
        }

        if (resolvedNames.length > 0) {
          let meta: Record<string, unknown> = {};
          if (workRow.metadata_json) {
            try {
              meta = JSON.parse(workRow.metadata_json) as Record<string, unknown>;
            } catch {
              meta = {};
            }
          }
          const currentTags: string[] = Array.isArray(meta.tags)
            ? meta.tags.filter((t): t is string => typeof t === 'string')
            : [];
          const existingMetaKeys = new Set(
            currentTags.map((t) => normalizeTagMatchKey(t)).filter(Boolean)
          );
          for (const tagName of resolvedNames) {
            const key = normalizeTagMatchKey(tagName);
            if (key && !existingMetaKeys.has(key)) {
              existingMetaKeys.add(key);
              currentTags.push(tagName);
            }
          }
          meta.tags = currentTags;
          updateWorkMeta.run(JSON.stringify(meta), workId);
        }
      }

      return { tagsCreated, linksAdded };
    });

    return tx();
  }

  /** Whether the book itself names this tag, also when the link to it was never made. */
  public namesTag(workId: string, name: string): boolean {
    const row = this.getDb().prepare('SELECT metadata_json AS json FROM work WHERE id=?').get(workId) as { json: string | null } | undefined;
    try { const tags = (JSON.parse(row?.json ?? 'null') as { tags?: unknown } | null)?.tags; return Array.isArray(tags) && tags.some(value => typeof value === 'string' && normalizeTagMatchKey(value) === normalizeTagMatchKey(name)); } catch { return false; }
  }

  /** Takes one tag off a book again; `andTag` removes the tag too when no other book has it. */
  public dropTagOfWork(workId: string, name: string, andTag: boolean): void {
    const db = this.getDb(), key = normalizeTagMatchKey(name);
    const tag = (db.prepare('SELECT id, name FROM tag ORDER BY rowid ASC').all() as { id: string; name: string }[]).find(row => normalizeTagMatchKey(row.name) === key);
    if (!tag) return;
    db.prepare('DELETE FROM work_tag WHERE work_id=? AND tag_id=?').run(workId, tag.id);
    const row = db.prepare('SELECT metadata_json AS json FROM work WHERE id=?').get(workId) as { json: string | null } | undefined;
    try {
      const meta = JSON.parse(row?.json ?? 'null') as Record<string, unknown> | null;
      if (meta && Array.isArray(meta.tags)) {
        meta.tags = meta.tags.filter(value => typeof value !== 'string' || normalizeTagMatchKey(value) !== key);
        db.prepare('UPDATE work SET metadata_json=? WHERE id=?').run(JSON.stringify(meta), workId);
      }
    } catch { /* unreadable details are left as they are */ }
    if (andTag && !db.prepare('SELECT 1 FROM work_tag WHERE tag_id=?').get(tag.id)) db.prepare('DELETE FROM tag WHERE id=?').run(tag.id);
  }

  /**
   * Synchronizes work_tag rows for a single Work to match the provided tag names.
   * Reuses existing tags after trimming & Arabic normalization and creates missing ones with origin 'manual'.
   */
  public syncWorkTags(workId: string, rawTags: readonly string[]): string[] {
    const db = this.getDb();
    const existingRows = db
      .prepare('SELECT id, name FROM tag ORDER BY rowid ASC')
      .all() as { id: string; name: string }[];
    const tagByKey = new Map<string, { id: string; name: string }>();
    for (const row of existingRows) {
      const key = normalizeTagMatchKey(row.name);
      if (key && !tagByKey.has(key)) {
        tagByKey.set(key, { id: row.id, name: row.name });
      }
    }

    const insertTag = db.prepare(
      'INSERT OR IGNORE INTO tag (id, name, origin, category) VALUES (?, ?, ?, ?)'
    );
    const selectExactTag = db.prepare('SELECT id, name FROM tag WHERE name = ?');
    const insertWorkTag = db.prepare(
      'INSERT OR IGNORE INTO work_tag (work_id, tag_id) VALUES (?, ?)'
    );

    db.prepare('DELETE FROM work_tag WHERE work_id = ?').run(workId);

    const resolvedNames: string[] = [];
    const seenKeys = new Set<string>();
    for (const rawName of rawTags) {
      const trimmed = (rawName || '').trim();
      const key = normalizeTagMatchKey(trimmed);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      let tag = tagByKey.get(key);
      if (!tag) {
        const newId = randomUUID();
        const info = insertTag.run(newId, trimmed, 'manual', 'subject');
        if (info.changes > 0) {
          tag = { id: newId, name: trimmed };
        } else {
          const fallback = selectExactTag.get(trimmed) as { id: string; name: string } | undefined;
          if (fallback) tag = fallback;
        }
        if (tag) {
          tagByKey.set(key, tag);
        }
      }

      if (tag) {
        insertWorkTag.run(workId, tag.id);
        resolvedNames.push(tag.name);
      }
    }

    return resolvedNames;
  }
}

export { SqliteTagRepository as TagRepository };
export const tagRepository = new SqliteTagRepository();

