import path from 'node:path';
import type { Session } from 'electron';

/**
 * KEY-740: whether `ses` is the session of the persistent partition `partition` ("persist:name"), told by its folder
 * (<data>/Partitions/name). Unlike comparing with `session.fromPartition(partition)`, this never creates the session,
 * so asking doesn't open the Feed or Coursera browser profile on disk at start.
 */
export function isPartitionSession(ses: Session | null | undefined, partition: string): boolean {
  if (!ses || !partition.startsWith('persist:')) return false;
  let dir: string | null = null;
  try { dir = ses.storagePath ?? ses.getStoragePath?.() ?? null; } catch { dir = null; }
  if (!dir) return false;
  const name = partition.slice('persist:'.length).toLowerCase();
  return path.basename(dir).toLowerCase() === name && path.basename(path.dirname(dir)).toLowerCase() === 'partitions';
}
