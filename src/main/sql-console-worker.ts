import { runReadOnlyQuery } from './services/sql-console';

/** One query, one process: a query that never ends is stopped by ending the process. */
process.parentPort.once('message', event => {
  const { file, sql } = event.data as { file: string; sql: string };
  try { process.parentPort.postMessage(runReadOnlyQuery(file, sql)); }
  catch { process.parentPort.postMessage({ ok: false, error: 'failed' }); }
});
