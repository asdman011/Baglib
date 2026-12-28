/** Read an error message at untyped IPC, network and filesystem boundaries. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message);
  }
  return String(error);
}

export function errorCode(error: unknown): string | number | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' || typeof error.code === 'number' ? error.code : undefined;
}

/** Whether a technical message says that the other side can't be reached: no internet, a wrong address, a server that is off. */
export function isUnreachable(reason: string): boolean {
  return /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|timed? ?out|terminated|ERR_(?:INTERNET|NAME|CONNECTION|ADDRESS|NETWORK)/i.test(reason);
}
