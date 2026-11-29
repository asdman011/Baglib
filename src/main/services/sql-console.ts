import Database from 'better-sqlite3';
import { SQL_CONSOLE_LIMITS, type SqlCell, type SqlQueryResult } from '../../shared/catalog-export';

/** Information pragmas only; none of these changes anything. */
const PRAGMA = /^pragma\s+(?:table_info|table_xinfo|table_list|index_list|index_info|index_xinfo|foreign_key_list|foreign_key_check|integrity_check|quick_check|page_count|page_size|freelist_count|user_version|schema_version|database_list|compile_options|encoding|function_list)\s*(?:\([^()]*\))?\s*;?\s*$/iu;
const leadingComments = /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/u;

/**
 * Runs one reading statement (KEY-64). Three layers keep it reading: the file is opened read-only,
 * SQLite says whether the statement writes, and only statements that return rows are run.
 */
export function runReadOnlyQuery(file: string, sql: string): SqlQueryResult {
  const started = Date.now();
  const text = sql.replace(leadingComments, '');
  if (!text.trim()) return { ok: false, error: 'empty' };
  if (!/^(?:select|with|values|explain|pragma)\b/iu.test(text) || /^pragma\b/iu.test(text) && !PRAGMA.test(text)) return { ok: false, error: 'not-reading' };
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    db.pragma('query_only = ON');
    db.pragma('busy_timeout = 3000');
    let statement: Database.Statement;
    try { statement = db.prepare(text); }
    catch (error) {
      const message = (error as Error).message;
      return /more than one statement/iu.test(message) ? { ok: false, error: 'one-statement' } : { ok: false, error: 'sql', message: message.slice(0, 500) };
    }
    if (!statement.reader || !statement.readonly) return { ok: false, error: 'not-reading' };
    const rows: SqlCell[][] = [];
    let more = false, size = 0;
    try {
      const columns = statement.columns().map(column => column.name);
      for (const raw of statement.raw(true).safeIntegers(true).iterate() as IterableIterator<unknown[]>) {
        if (rows.length >= SQL_CONSOLE_LIMITS.rows || size > SQL_CONSOLE_LIMITS.bytes) { more = true; break; }
        const row = raw.map(cell);
        size += row.reduce<number>((sum, value) => sum + (typeof value === 'string' ? value.length : 8), 0);
        rows.push(row);
      }
      return { ok: true, columns, rows, more, ms: Date.now() - started };
    } catch (error) { return { ok: false, error: 'sql', message: (error as Error).message.slice(0, 500) }; }
  } finally { db.close(); }
}
function cell(value: unknown): SqlCell {
  if (value === null || typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (value instanceof Uint8Array) return { blob: value.length };
  const text = String(value);
  return text.length > SQL_CONSOLE_LIMITS.cell ? text.slice(0, SQL_CONSOLE_LIMITS.cell) + '…' : text;
}
