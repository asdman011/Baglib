import { createHash, createPrivateKey, createPublicKey, createSign, generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';

/**
 * KEY-787: a phone lets a page use its live camera only over a secure address, so BagLib makes its own certificate for this
 * computer's address on the home network. It is kept, and used again until the address changes or it runs out, so that the
 * phone shows its warning once. It is trusted by nobody and for nothing else: it only stands for that one address.
 */
export interface HomeCertificate { cert: string; key: string }

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts), size = body.length;
  const length = size < 128 ? [size] : size < 256 ? [0x81, size] : [0x82, size >> 8, size & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (text: string) => {
  const [a, b, ...rest] = text.split('.').map(Number), out = [a * 40 + b];
  for (const value of rest) { const bytes = [value & 127]; for (let left = value >> 7; left; left >>= 7) bytes.unshift(left & 127 | 128); out.push(...bytes); }
  return der(0x06, Buffer.from(out));
};
/** The form certificates use for dates until 2050. */
const time = (date: Date) => der(0x17, Buffer.from(date.toISOString().replace(/[-:T]/gu, '').slice(2, 14) + 'Z', 'ascii'));
const number = (bytes: Buffer) => der(0x02, bytes[0] & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);

export function makeCertificate(address: string, now = new Date()): HomeCertificate {
  if (isIP(address) !== 4) throw new Error('invalid-address');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ type: 'spki', format: 'der' });
  const signing = seq(oid('1.2.840.10045.4.3.2')), name = seq(der(0x31, seq(oid('2.5.4.3'), der(0x0c, Buffer.from('BagLib')))));
  const serial = randomBytes(12); serial[0] = serial[0] & 0x7f | 1;
  const extension = (id: string, value: Buffer, critical = false) => seq(oid(id), ...(critical ? [der(0x01, Buffer.from([255]))] : []), der(0x04, value));
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))), number(serial), signing, name,
    // A day back, for a phone whose clock is a little behind; a little over a year is the most phones accept.
    seq(time(new Date(now.getTime() - 86_400_000)), time(new Date(now.getTime() + 396 * 86_400_000))), name, key,
    der(0xa3, seq(
      extension('2.5.29.19', seq(), true),
      extension('2.5.29.15', der(0x03, Buffer.from([7, 0x80])), true),
      extension('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))),
      extension('2.5.29.17', seq(der(0x87, Buffer.from(address.split('.').map(Number))))),
      extension('2.5.29.14', der(0x04, createHash('sha1').update(key).digest())),
    )),
  );
  const signature = createSign('SHA256').update(body).sign(privateKey);
  const whole = seq(body, signing, der(0x03, Buffer.from([0]), signature));
  return { cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').match(/.{1,64}/gu)!.join('\n')}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
}

/** Good for this address for at least another week. */
export function certificateFits(home: HomeCertificate, address: string, now = new Date()): boolean {
  try {
    const cert = new X509Certificate(home.cert);
    return cert.checkIP(address) === address && new Date(cert.validTo).getTime() > now.getTime() + 7 * 86_400_000 && new Date(cert.validFrom) <= now
      && createPublicKey(createPrivateKey(home.key)).export({ type: 'spki', format: 'der' }).equals(cert.publicKey.export({ type: 'spki', format: 'der' }));
  } catch { return false; }
}

/** The kept certificate for this address, made when there is none. */
export function homeCertificate(folder: string, address: string): HomeCertificate {
  const file = path.join(folder, `phone-${address.replace(/[^\d.]/gu, '')}.json`);
  try { const kept = JSON.parse(readFileSync(file, 'utf8')) as HomeCertificate; if (certificateFits(kept, address)) return kept; } catch { /* none yet */ }
  const fresh = makeCertificate(address);
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, JSON.stringify(fresh), { encoding: 'utf8', mode: 0o600 });
  return fresh;
}
