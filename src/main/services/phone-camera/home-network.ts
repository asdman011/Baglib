import os from 'node:os';
import type { LanAddress } from '../../../shared/book-scanner';

const VIRTUAL_ADAPTER = /vethernet|hyper-v|wsl|virtualbox|vmware|vmnet|docker|tailscale|zerotier|hamachi|vpn|tap-|tun|wireguard|loopback|bluetooth|local area connection\*|wi-fi direct|npcap/iu;
const PHYSICAL_ADAPTER = /wi-?fi|wlan|wireless|ethernet|eth\d|en\d|wl/iu;
const isPrivate = (address: string) => /^10\./u.test(address) || /^192\.168\./u.test(address) || /^172\.(1[6-9]|2\d|3[01])\./u.test(address);

/** Home-network IPv4 addresses, the likely one first: private, physical Wi-Fi or Ethernet, not virtual or link-local. */
export function lanAddresses(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): LanAddress[] {
  const found: Array<LanAddress & { score: number }> = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue;
      let score = 0;
      if (isPrivate(entry.address)) score += 4;
      if (PHYSICAL_ADAPTER.test(name)) score += 2;
      if (/wi-?fi|wlan|wireless/iu.test(name)) score += 1;
      if (VIRTUAL_ADAPTER.test(name)) score -= 8;
      found.push({ address: entry.address, name, preferred: false, score });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.map(({ score, ...entry }, index) => ({ ...entry, preferred: index === 0 && score > 0 }));
}
