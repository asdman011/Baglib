import type { DriveBackupResult, KeptDatabase, PendingDatabase } from './drive-backup';

export const CATALOG_TABLES = [
  'work_type', 'work', 'author', 'work_author', 'edition', 'source',
  'file_source_detail', 'physical_source_detail', 'wishlist_source_detail',
  'tag', 'work_tag', 'category', 'collection', 'work_collection',
  'personal_list', 'personal_list_item',
] as const;
export type CatalogRow = Record<string, string | number | null>;
export interface CatalogExport {
  format: 'baglib-catalog';
  version: 1;
  exportedAt: string;
  tables: Record<typeof CATALOG_TABLES[number], CatalogRow[]>;
}
export interface DatabaseHealth {
  integrity: string[];
  pageCount: number;
  pageSize: number;
  sizeBytes: number;
  rows: { table: string; count: number }[];
}
export interface RebuildProgress { completed: number; total: number }
/** KEY-64: shows the SQL console and the library reset. Off until the user turns it on. */
export const ADVANCED_USER_SETTING = 'advanced.user.v1';
export const SQL_CONSOLE_LIMITS = { rows: 500, cell: 2000, bytes: 4_000_000, ms: 15_000, sql: 20_000 } as const;
export type SqlCell = string | number | null | { blob: number };
export type SqlQueryError = 'empty' | 'not-reading' | 'one-statement' | 'sql' | 'timeout' | 'cancelled' | 'busy' | 'failed';
export type SqlQueryResult = { ok: true; columns: string[]; rows: SqlCell[][]; more: boolean; ms: number } | { ok: false; error: SqlQueryError; message?: string };
export interface AdvancedAPI {
  query(sql: string): Promise<SqlQueryResult>;
  cancelQuery(): Promise<void>;
  /** Prepares an empty library for the next start; `phrase` is what the user typed to confirm. */
  prepareReset(phrase: string, language: 'ar' | 'en'): Promise<DriveBackupResult<PendingDatabase>>;
  keptLibraries(): Promise<KeptDatabase[]>;
  preparePutBack(name: string): Promise<DriveBackupResult<PendingDatabase>>;
  exportCatalog(format: 'json' | 'csv', language: 'ar' | 'en'): Promise<{ path: string } | null>;
  health(): Promise<DatabaseHealth>;
  rebuildSearch(): Promise<RebuildProgress>;
  onRebuildProgress(callback: (progress: RebuildProgress) => void): () => void;
}

/** One rectangular CSV includes the table identity and every stored catalog column. */
export function catalogToCsv(catalog: CatalogExport): string {
  const columns = [...new Set(CATALOG_TABLES.flatMap(table => catalog.tables[table].flatMap(row => Object.keys(row))))].sort();
  const quote = (value: string | number | null | undefined) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const lines = [['table', ...columns].map(quote).join(',')];
  for (const table of CATALOG_TABLES) {
    for (const row of catalog.tables[table]) lines.push([table, ...columns.map(column => row[column])].map(quote).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
