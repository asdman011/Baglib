/** Baglib — the freeze log line (KEY-620), kept free of Electron so it can be tested. */
/**
 * The freeze line (KEY-620). BagLib's own processor time during the stall tells its causes apart: close to the
 * stall's length means BagLib's own code was busy; far less means it was waiting (a database lock, the disk) or the
 * computer was too busy to run it, which the whole computer's busy share then shows.
 */
export function describeStall(stallMs: number, requests: string[], processCpuMs: number, computerBusyPercent: number | null): string {
  const busyOwn = processCpuMs >= stallMs * 0.6;
  const cause = busyOwn
    ? 'BagLib was busy itself'
    : computerBusyPercent !== null && computerBusyPercent >= 85
      ? 'BagLib was waiting: the computer was too busy'
      : 'BagLib was waiting (a lock, the disk or another program)';
  const computer = computerBusyPercent === null ? '' : `, computer ${computerBusyPercent}% busy`;
  return `[baglib:freeze] The main process was blocked for ${stallMs} ms (${cause}; BagLib used ${Math.round(processCpuMs)} ms of processor time${computer}).${requests.length ? ` Requests running: ${requests.join(', ')}` : ''}`;
}
