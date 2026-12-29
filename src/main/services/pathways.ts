import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { StudyPlannerRepository } from '../database/repositories/study-planner.repository';
import { parseBookTarget } from '../../shared/study-notes';
import { SqliteSettingsRepository } from '../database/repositories/settings.repository';
import { parseOutline, type Placed, type PlaceInput, type Pathway, type PathwayDetail, type PathwayTask, type PathwayInput, type PathwayItem, type PathwayItemInput, type PathwayTemplate, type ReferenceFormat } from '../../shared/pathways';
import { hasAiGeneratedMarker } from '../../shared/ai-principles';
import { deckOfReference, partFinished, partUnderWay, placeInPart, sourceOfReference, type StepPart, type StepPartInput, type StepRef, type StepState } from '../../shared/step-parts';
import { seriesListRef } from '../../shared/library-series';
import { listInPathway } from './add-material/just-added';
import { DURATIONS_KEY } from './lectures/lecture-library';
import { SqliteTagRepository } from '../database/repositories/tag.repository';
import { pathwaySettingKeys, removeWithUndo, restoreRemoved } from './pathway-undo';

const TEMPLATES_KEY = 'pathways.templates.v1';
const KINDS = `c.collection_type IN ('research','curriculum')`;
const LIST = `SELECT c.id, c.name, COALESCE(c.description,'') AS description, c.collection_type AS kind,
    COUNT(CASE WHEN i.kind='step' AND COALESCE(t.status,'open')<>'cancelled' THEN 1 END) AS steps,
    COUNT(CASE WHEN t.status='completed' THEN 1 END) AS done,
    COUNT(CASE WHEN i.kind<>'step' THEN 1 END) AS resources,
    NULLIF(MAX(MAX(COALESCE(t.completed_at,''), COALESCE(t.updated_at,''), COALESCE(i.created_at,''))), '') AS lastActivity
  FROM collection c LEFT JOIN pathway_item i ON i.collection_id=c.id
  LEFT JOIN study_task t ON i.kind='step' AND i.reference='task:'||t.id
  WHERE ${KINDS}`;

interface ItemRow { id: string; collection_id: string; section: string; kind: PathwayItem['kind']; reference: string | null; title: string; url: string | null; pinned: number; sort_order: number; created_at: string; status: string | null }
const decode = (row: ItemRow): PathwayItem => ({ id: row.id, pathwayId: row.collection_id, section: row.section, kind: row.kind, reference: row.reference, title: row.title, url: row.url, pinned: row.pinned === 1, sortOrder: row.sort_order, createdAt: row.created_at, done: row.status === 'completed', ...(row.status === 'cancelled' ? { cancelled: true } : {}) });

interface PartRow { id: string; step_id: string; reference: string; title: string; unit: StepPart['unit']; part_start: number | null; part_end: number | null; reached: number | null; done: number; created_at: string }

interface Citation { key: string; title: string; author?: string; publisher?: string; year?: number; url?: string; note?: string }
const braces = (value: string) => value.replace(/[\\{}]/gu, ' ').replace(/\s+/gu, ' ').trim();
const bibtex = (items: Citation[]) => items.map(item => {
  const fields = [['title', item.title], ['author', item.author], ['publisher', item.publisher], ['year', item.year?.toString()], ['url', item.url], ['note', item.note]]
    .filter(([, value]) => value).map(([name, value]) => `  ${name} = {${braces(value!)}}`);
  return `@${item.url ? 'online' : item.author || item.publisher ? 'book' : 'misc'}{${item.key},\n${fields.join(',\n')}\n}`;
}).join('\n\n');
const markdown = (name: string, items: Citation[], aiMarker?: string) => [`# ${name}`, ...(aiMarker ? ['', `> ${aiMarker}`] : []), '', ...items.map(item => `- ${[item.author, item.title, item.publisher, item.year, item.note].filter(Boolean).join('. ')}${item.url ? ` <${item.url}>` : ''}`)].join('\n');

/** Bibliography text. Citation fields are copied as stored, so titles keep their spelling. */
export function referenceText(name: string, items: Citation[], format: ReferenceFormat, aiMarker?: string): string {
  if (format === 'bibtex') {
    return `${aiMarker ? `% ${aiMarker}\n\n` : ''}${bibtex(items)}\n`;
  }
  return `${markdown(name, items, aiMarker)}\n`;
}

/** A pathway is a typed `collection`; its steps are planner tasks, so status has one owner. See ADR-009. */
export class PathwayService {
  private planner: StudyPlannerRepository;
  private settings: SqliteSettingsRepository;
  constructor(private db: Database) { this.planner = new StudyPlannerRepository(db); this.settings = new SqliteSettingsRepository(db); }

  list(): Pathway[] { return this.db.prepare(`${LIST} GROUP BY c.id ORDER BY c.name`).all() as Pathway[]; }

  taskSteps(): PathwayTask[] {
    return this.db.prepare(`SELECT substr(i.reference, 6) AS taskId, c.id AS pathwayId, c.name AS pathway FROM pathway_item i JOIN collection c ON c.id=i.collection_id
      WHERE ${KINDS} AND i.kind='step' AND i.reference LIKE 'task:%' ORDER BY c.name, c.id, i.sort_order, i.created_at, i.id`).all() as PathwayTask[];
  }

  get(id: string): PathwayDetail {
    const pathway = this.db.prepare(`${LIST} AND c.id=? GROUP BY c.id`).get(id) as Pathway | undefined;
    if (!pathway) throw new Error('invalid-request');
    const rows = this.db.prepare(`SELECT i.*, t.status FROM pathway_item i LEFT JOIN study_task t ON i.kind='step' AND i.reference='task:'||t.id
      WHERE i.collection_id=? ORDER BY i.sort_order, i.created_at, i.id`).all(id) as ItemRow[];
    const parts = new Map<string, StepPart[]>();
    for (const row of this.db.prepare('SELECT p.* FROM pathway_step_part p JOIN pathway_item i ON i.id=p.step_id WHERE i.collection_id=? ORDER BY p.sort_order, p.created_at, p.id').all(id) as PartRow[]) {
      parts.set(row.step_id, [...(parts.get(row.step_id) ?? []), this.part(row)]);
    }
    return { ...pathway, items: rows.map(row => ({ ...decode(row), ...(parts.has(row.id) ? { parts: parts.get(row.id) } : {}) })) };
  }

  /** The cards of a deck are counted from the reviews themselves, since the step was given that deck. */
  private part(row: PartRow): StepPart {
    const deck = row.unit === 'cards' ? deckOfReference(row.reference) : null;
    const reached = deck === null ? row.reached : (this.db.prepare(`WITH RECURSIVE sub(id) AS (SELECT ? UNION SELECT d.id FROM deck d JOIN sub ON d.parent_id=sub.id)
      SELECT COUNT(DISTINCT r.knowledge_id) AS n FROM srs_review_log r JOIN deck_card c ON c.knowledge_id=r.knowledge_id
      WHERE c.deck_id IN (SELECT id FROM sub) AND r.rating >= 1 AND r.reviewed_at >= ?`).get(deck, row.created_at) as { n: number }).n;
    return { id: row.id, reference: row.reference, title: row.title, unit: row.unit, start: row.part_start, end: this.endOf(row), reached, done: row.done === 1 };
  }

  /** A lecture heard whole ends where it ends, which is often known only once it has been opened. */
  private endOf(row: PartRow): number | null {
    if (row.part_end !== null || row.unit !== 'seconds' || row.part_start !== null) return row.part_end;
    const length = this.settings.get<Record<string, number>>(DURATIONS_KEY)?.[sourceOfReference(row.reference).replace(/^book:/u, '')];
    return length ? Math.floor(length) : null;
  }

  private nextOrder(id: string): number {
    return (this.db.prepare('SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM pathway_item WHERE collection_id=?').get(id) as { next: number }).next;
  }
  private insert(id: string, kind: PathwayItem['kind'], section: string, title: string, reference: string | null, url: string | null): PathwayItem {
    const item = randomUUID();
    this.db.prepare('INSERT INTO pathway_item (id,collection_id,section,kind,reference,title,url,sort_order,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(item, id, section, kind, reference, title, url, this.nextOrder(id), new Date().toISOString());
    return decode({ ...(this.db.prepare('SELECT * FROM pathway_item WHERE id=?').get(item) as Omit<ItemRow, 'status'>), status: null });
  }
  private task(title: string) {
    return this.planner.save({ title, description: '', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 0, references: [] });
  }
  private assertPathway(id: string): void {
    if (!this.db.prepare(`SELECT 1 FROM collection c WHERE c.id=? AND ${KINDS}`).get(id)) throw new Error('invalid-request');
  }

  save(input: PathwayInput): Pathway {
    return this.db.transaction(() => {
      const id = input.id ?? randomUUID();
      if (input.id) {
        this.assertPathway(id);
        this.db.prepare('UPDATE collection SET name=?, description=? WHERE id=?').run(input.name, input.description, id);
      } else {
        this.db.prepare('INSERT INTO collection (id,name,description,collection_type) VALUES (?,?,?,?)').run(id, input.name, input.description, input.kind);
        for (const step of parseOutline(input.outline ?? '')) this.addStep(id, step.section, step.title);
      }
      return this.db.prepare(`${LIST} AND c.id=? GROUP BY c.id`).get(id) as Pathway;
    })();
  }

  /** Its steps leave the planner with it. The key returned undoes that. */
  remove(id: string): string {
    this.assertPathway(id);
    return removeWithUndo(this.db, id, 'all', () => {
      this.db.prepare('DELETE FROM collection WHERE id=?').run(id);
      for (const key of pathwaySettingKeys(id)) this.settings.delete(key);
    });
  }
  restore(key: string): void { restoreRemoved(this.db, key); }

  addItem(input: PathwayItemInput): PathwayItem {
    this.assertPathway(input.pathwayId);
    return this.insert(input.pathwayId, input.kind, input.section, input.title, input.reference ?? null, input.url ?? null);
  }
  addStep(id: string, section: string, title: string): PathwayItem {
    this.assertPathway(id);
    return this.db.transaction(() => this.insert(id, 'step', section, title, `task:${this.task(title).id}`, null))();
  }
  removeItem(id: string): string {
    const item = this.db.prepare('SELECT collection_id AS pathway FROM pathway_item WHERE id=?').get(id) as { pathway: string } | undefined;
    if (!item) throw new Error('invalid-request');
    return removeWithUndo(this.db, item.pathway, [id]);
  }
  setPinned(id: string, pinned: boolean): void { this.db.prepare('UPDATE pathway_item SET pinned=? WHERE id=?').run(pinned ? 1 : 0, id); }

  /** The planner row is the status. A task removed in the planner is made again for this step. */
  setDone(id: string, done: boolean): void {
    this.db.transaction(() => {
      this.finish(id, done);
      // Opened again to be done once more: its parts begin anew.
      if (!done) this.db.prepare('UPDATE pathway_step_part SET done=0, reached=NULL, created_at=? WHERE step_id=? AND done=1').run(new Date().toISOString(), id);
    })();
  }
  private finish(id: string, done: boolean): void {
    this.db.transaction(() => {
      const item = this.db.prepare(`SELECT * FROM pathway_item WHERE id=? AND kind='step'`).get(id) as ItemRow | undefined;
      if (!item) throw new Error('invalid-request');
      let task = this.planner.list().find(row => `task:${row.id}` === item.reference);
      if (!task) {
        task = this.task(item.title);
        this.db.prepare('UPDATE pathway_item SET reference=? WHERE id=?').run(`task:${task.id}`, id);
      }
      this.planner.save({ id: task.id, expectedUpdatedAt: task.updatedAt, title: task.title, description: task.description, status: done ? 'completed' : 'open', startDate: task.startDate, dueDate: task.dueDate, priority: task.priority, sortOrder: task.sortOrder, references: task.references });
    })();
  }

  reorder(id: string, ids: string[]): void {
    this.db.transaction(() => {
      const current = (this.db.prepare('SELECT id FROM pathway_item WHERE collection_id=?').all(id) as { id: string }[]).map(row => row.id);
      if (current.length !== ids.length || new Set(ids).size !== ids.length || ids.some(item => !current.includes(item))) throw new Error('invalid-request');
      const update = this.db.prepare('UPDATE pathway_item SET sort_order=? WHERE id=?');
      ids.forEach((item, order) => update.run(order, item));
    })();
  }

  private step(id: string): ItemRow {
    const item = this.db.prepare("SELECT i.*, t.status FROM pathway_item i LEFT JOIN study_task t ON i.reference='task:'||t.id WHERE i.id=? AND i.kind='step'").get(id) as ItemRow | undefined;
    if (!item) throw new Error('invalid-request');
    return item;
  }

  setParts(stepId: string, parts: StepPartInput[]): void {
    this.db.transaction(() => {
      const step = this.step(stepId), now = new Date().toISOString();
      const before = new Map((this.db.prepare('SELECT * FROM pathway_step_part WHERE step_id=?').all(stepId) as PartRow[]).map(row => [row.id, row]));
      this.db.prepare('DELETE FROM pathway_step_part WHERE step_id=?').run(stepId);
      const add = this.db.prepare('INSERT INTO pathway_step_part (id,step_id,sort_order,reference,title,unit,part_start,part_end,reached,done,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      parts.forEach((part, order) => {
        const old = part.id ? before.get(part.id) : undefined;
        // How far one was stays only while it is still the same source; other pages are counted anew from there.
        const same = old && old.reference === part.reference && old.unit === part.unit;
        const reached = same && old.reached !== null && (part.unit === 'parts' || placeInPart(part, old.reached) !== null) ? old.reached : null;
        const row = { unit: part.unit, start: part.start, end: part.end, reached, done: false };
        add.run(same ? old.id : randomUUID(), stepId, order, part.reference, part.title, part.unit, part.start, part.end, reached, same && old.done && part.start === old.part_start && part.end === old.part_end || partFinished(row) ? 1 : 0, same ? old.created_at : now);
      });
      // A book or a lecture of a step is one of the pathway's sources, unless the playlist it is from is already there.
      const known = new Set((this.db.prepare("SELECT reference FROM pathway_item WHERE collection_id=? AND kind='resource'").all(step.collection_id) as { reference: string }[]).map(row => sourceOfReference(row.reference)));
      for (const source of new Set(parts.map(part => sourceOfReference(part.reference)))) {
        if (known.has(source)) continue;
        const series = source.startsWith('book:') ? this.db.prepare('SELECT series_id AS id FROM lecture_series_item WHERE work_id=?').all(source.slice(5)) as { id: string }[] : [];
        if (series.some(row => known.has(seriesListRef(row.id)))) continue;
        if (source.startsWith('book:')) listInPathway(this.db, { workIds: [source.slice(5)], pathwayId: step.collection_id, section: step.section });
        else if (!/^(?:deck|course):/u.test(source)) this.insert(step.collection_id, 'resource', step.section, parts.find(part => sourceOfReference(part.reference) === source)!.title, source, null);
      }
    })();
  }

  renameStep(id: string, title: string): void {
    this.db.transaction(() => {
      const item = this.step(id);
      this.db.prepare('UPDATE pathway_item SET title=? WHERE id=?').run(title, id);
      const task = this.planner.list().find(row => `task:${row.id}` === item.reference);
      if (task) this.planner.save({ id: task.id, expectedUpdatedAt: task.updatedAt, title, description: task.description, status: task.status, startDate: task.startDate, dueDate: task.dueDate, priority: task.priority, sortOrder: task.sortOrder, references: task.references });
    })();
  }

  holding(reference: string): string[] {
    const source = sourceOfReference(reference), here = new Set<string>();
    const lists = source.startsWith('book:') ? (this.db.prepare('SELECT series_id AS id FROM lecture_series_item WHERE work_id=?').all(source.slice(5)) as { id: string }[]).map(row => seriesListRef(row.id)) : [];
    const rows = this.db.prepare(`SELECT i.collection_id AS id, i.reference FROM pathway_item i JOIN collection c ON c.id=i.collection_id WHERE ${KINDS} AND i.kind='resource' AND i.reference IS NOT NULL
      UNION SELECT i.collection_id, p.reference FROM pathway_step_part p JOIN pathway_item i ON i.id=p.step_id JOIN collection c ON c.id=i.collection_id WHERE ${KINDS}`).all() as { id: string; reference: string }[];
    for (const row of rows) if (sourceOfReference(row.reference) === source || lists.includes(row.reference)) here.add(row.id);
    return [...here];
  }

  place({ pathwayId, reference, title, total }: PlaceInput): Placed {
    this.assertPathway(pathwayId);
    return this.db.transaction((): Placed => {
      // It goes to the stage one is in now.
      const section = this.get(pathwayId).items.find(item => item.kind === 'step' && !item.done && !item.cancelled)?.section ?? '';
      if (this.holding(reference).includes(pathwayId)) return { itemId: null, section, tag: 'none' };
      const source = sourceOfReference(reference), deck = deckOfReference(reference);
      if (source.startsWith('book:')) {
        const named = new SqliteTagRepository(this.db).namesTag(source.slice(5), this.get(pathwayId).name);
        const { tagsCreated, linksAdded } = listInPathway(this.db, { workIds: [source.slice(5)], pathwayId, section });
        const item = this.db.prepare('SELECT id FROM pathway_item WHERE collection_id=? AND reference=?').get(pathwayId, source) as { id: string } | undefined;
        if (!item) throw new Error('invalid-request');
        return { itemId: item.id, section, tag: named ? 'none' : tagsCreated ? 'made' : linksAdded ? 'linked' : 'none' };
      }
      const step = this.addStep(pathwayId, section, title.slice(0, 300));
      const cards = deck === null ? 0 : (this.db.prepare('WITH RECURSIVE sub(id) AS (SELECT ? UNION SELECT d.id FROM deck d JOIN sub ON d.parent_id=sub.id) SELECT COUNT(DISTINCT knowledge_id) AS n FROM deck_card WHERE deck_id IN (SELECT id FROM sub)').get(deck) as { n: number }).n;
      this.setParts(step.id, [{ reference, title, unit: deck === null ? 'parts' : 'cards', start: null, end: deck === null ? total ?? null : Math.min(cards || 20, 20) }]);
      return { itemId: step.id, section, tag: 'none' };
    })();
  }

  unplace({ itemId, tag }: Placed): void {
    if (!itemId) return;
    this.db.transaction(() => {
      const item = this.db.prepare(`SELECT i.*, c.name FROM pathway_item i JOIN collection c ON c.id=i.collection_id WHERE i.id=? AND ${KINDS}`).get(itemId) as { kind: string; reference: string | null; name: string } | undefined;
      if (!item) return;
      this.removeItem(itemId);
      const work = item.reference?.startsWith('book:') && tag !== 'none' ? item.reference.slice(5) : null;
      if (work) new SqliteTagRepository(this.db).dropTagOfWork(work, item.name, tag === 'made');
    })();
  }

  private stateOf(partId: string, open = true): StepState | null {
    const row = this.db.prepare('SELECT p.step_id AS step, i.collection_id AS pathway FROM pathway_step_part p JOIN pathway_item i ON i.id=p.step_id WHERE p.id=?').get(partId) as { step: string; pathway: string } | undefined;
    if (!row) return null;
    const pathway = this.get(row.pathway), steps = pathway.items.filter(item => item.kind === 'step' && !item.cancelled), index = steps.findIndex(item => item.id === row.step);
    if (index < 0 || open && steps[index].done) return null;
    const ref = (item: PathwayItem): StepRef => ({ id: item.id, pathwayId: item.pathwayId, title: item.title, done: item.done, parts: item.parts ?? [] });
    const next = steps.slice(index + 1).find(item => !item.done) ?? steps.slice(0, index).find(item => !item.done) ?? null;
    const others = (this.db.prepare("SELECT DISTINCT i.collection_id AS id FROM pathway_step_part p JOIN pathway_item i ON i.id=p.step_id JOIN study_task t ON i.reference='task:'||t.id WHERE t.status='open' AND i.collection_id<>?").all(row.pathway) as { id: string }[])
      .flatMap(({ id }) => this.get(id).items);
    const underWay = [...steps, ...others].filter(item => item.kind === 'step' && !item.done && !item.cancelled && item.id !== row.step && item.id !== next?.id && item.parts?.some(part => partUnderWay(part) || partFinished(part)));
    return { pathwayId: pathway.id, pathwayName: pathway.name, step: ref(steps[index]), partId, next: next && ref(next), underWay: underWay.slice(0, 4).map(ref) };
  }

  stepsOf(reference: string): StepState[] {
    const source = sourceOfReference(reference);
    const rows = this.db.prepare(`SELECT p.id, p.reference FROM pathway_step_part p JOIN pathway_item i ON i.id=p.step_id JOIN collection c ON c.id=i.collection_id
      JOIN study_task t ON i.reference='task:'||t.id WHERE t.status='open' AND ${KINDS} ORDER BY c.name, i.sort_order, p.sort_order`).all() as { id: string; reference: string }[];
    return rows.filter(row => sourceOfReference(row.reference) === source).flatMap(row => this.stateOf(row.id) ?? []);
  }

  reach(partId: string, place: number, total?: number): { state: StepState | null; finished: boolean } {
    return this.db.transaction(() => {
      const row = this.db.prepare('SELECT * FROM pathway_step_part WHERE id=?').get(partId) as PartRow | undefined;
      if (!row || this.step(row.step_id).status === 'completed') return { state: null, finished: false };
      if (row.unit === 'parts' && total !== undefined && total !== row.part_end) { this.db.prepare('UPDATE pathway_step_part SET part_end=?, part_start=NULL WHERE id=?').run(total, partId); row.part_end = total; row.part_start = null; }
      const now = placeInPart({ unit: row.unit, start: row.part_start, end: this.endOf(row) }, place);
      if (now !== null && row.unit !== 'cards' && now > (row.reached ?? -1)) { this.db.prepare('UPDATE pathway_step_part SET reached=? WHERE id=?').run(now, partId); row.reached = now; }
      if (!row.done && partFinished(this.part(row))) this.db.prepare('UPDATE pathway_step_part SET done=1 WHERE id=?').run(partId);
      const left = this.db.prepare('SELECT COUNT(*) AS n FROM pathway_step_part WHERE step_id=? AND done=0').get(row.step_id) as { n: number };
      const finished = left.n === 0;
      if (finished) this.finish(row.step_id, true);
      return { state: this.stateOf(partId, false), finished };
    })();
  }

  undoDone(stepId: string): void {
    this.db.transaction(() => {
      this.finish(stepId, false);
      this.db.prepare(`UPDATE pathway_step_part SET done=0, reached=CASE WHEN unit='pages' THEN MAX(COALESCE(part_start,1), part_end-1) WHEN unit='seconds' THEN MAX(COALESCE(part_start,0), part_end-60) ELSE reached END
        WHERE step_id=? AND done=1`).run(stepId);
    })();
  }

  private citations(id: string): Citation[] {
    const book = this.db.prepare(`SELECT w.title, (SELECT GROUP_CONCAT(a.name, ' and ') FROM work_author j JOIN author a ON a.id=j.author_id WHERE j.work_id=w.id) AS author,
      e.publisher, e.publication_year AS year FROM work w LEFT JOIN edition e ON e.work_id=w.id WHERE w.id=? LIMIT 1`);
    return this.get(id).items.filter(item => item.kind !== 'step' && !item.reference?.startsWith('note:')).map((item, index) => {
      const key = `baglib${index + 1}`;
      if (item.kind === 'link') return { key, title: item.title, url: item.url! };
      if (!item.reference!.startsWith('book:')) return { key, title: item.title, note: item.reference! };
      // Book targets carry an optional source and position (book:<work>@<source>#p=…); the citation needs the work id.
      const row = book.get(parseBookTarget(item.reference!)?.id ?? item.reference!.slice(5)) as { title: string; author: string | null; publisher: string | null; year: number | null } | undefined;
      return { key, title: row?.title ?? item.title, author: row?.author ?? undefined, publisher: row?.publisher ?? undefined, year: row?.year ?? undefined };
    });
  }
  exportText(id: string, format: ReferenceFormat): { name: string; text: string } {
    const { name, description } = this.get(id);
    return { name, text: referenceText(name, this.citations(id), format, hasAiGeneratedMarker(description) ? description.trim() : undefined) };
  }

  templates(): PathwayTemplate[] { return this.settings.get<PathwayTemplate[]>(TEMPLATES_KEY) ?? []; }
  saveTemplate(input: Omit<PathwayTemplate, 'id'>): PathwayTemplate {
    const template = { ...input, id: randomUUID() };
    this.settings.set(TEMPLATES_KEY, [...this.templates(), template]);
    return template;
  }
  removeTemplate(id: string): void { this.settings.set(TEMPLATES_KEY, this.templates().filter(template => template.id !== id)); }
}
