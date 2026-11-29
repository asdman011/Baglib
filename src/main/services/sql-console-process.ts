import { utilityProcess } from 'electron';
import path from 'node:path';
import { SQL_CONSOLE_LIMITS, type SqlQueryResult } from '../../shared/catalog-export';

let stop: (() => void) | null = null;
export function cancelSqlQuery(): void { stop?.(); }

/** Runs the query in its own process, so the window stays usable and the query can be stopped. */
export function runSqlQuery(file: string, sql: string): Promise<SqlQueryResult> {
  if (stop) return Promise.resolve({ ok: false, error: 'busy' });
  return new Promise(resolve => {
    const child = utilityProcess.fork(path.join(__dirname, 'sql-console-worker.js'), [], { serviceName: 'Baglib SQL console', stdio: 'ignore', execArgv: ['--max-old-space-size=512'] });
    let result: SqlQueryResult = { ok: false, error: 'failed' };
    const end = (value: SqlQueryResult) => { result = value; clearTimeout(timer); child.kill(); };
    const timer = setTimeout(() => end({ ok: false, error: 'timeout' }), SQL_CONSOLE_LIMITS.ms);
    stop = () => end({ ok: false, error: 'cancelled' });
    child.once('spawn', () => child.postMessage({ file, sql }));
    child.once('message', (value: SqlQueryResult) => end(value));
    child.once('exit', () => { clearTimeout(timer); stop = null; resolve(result); });
  });
}
