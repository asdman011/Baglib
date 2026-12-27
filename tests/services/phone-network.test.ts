import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lanAddresses } from '../../src/main/services/phone-camera/home-network';
import { phoneLanguage } from '../../src/main/services/phone-camera/phone-language';
import { encodeQr, qrPenalty, qrSvgPath } from '../../src/shared/qr-code';

test('the home Wi-Fi address comes before virtual and VPN adapters', () => {
  const entry = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: `${address}/24` });
  const found = lanAddresses({
    'vEthernet (WSL)': [entry('172.20.16.1')],
    'Loopback Pseudo-Interface 1': [entry('127.0.0.1', true)],
    Ethernet: [entry('169.254.10.2')],
    'Wi-Fi': [entry('192.168.1.23'), { ...entry('fe80::1'), family: 'IPv6' as const }],
    'Tailscale': [entry('100.64.0.5')],
  });
  assert.deepEqual(found.map(entry => entry.address), ['192.168.1.23', '172.20.16.1', '100.64.0.5']);
  assert.equal(found[0].preferred, true);
  assert.equal(found[1].preferred, false);
});

test('the phone page speaks the first language of the phone that BagLib knows', () => {
  assert.equal(phoneLanguage('ar-EG,ar;q=0.9,en;q=0.8'), 'ar');
  assert.equal(phoneLanguage('en-GB,ar;q=0.5'), 'en');
  assert.equal(phoneLanguage('fr-FR'), 'en');
});

test('the QR encoder picks the smallest version and draws the fixed patterns', () => {
  const small = encodeQr('HELLO');
  assert.equal(small.version, 1);
  assert.equal(small.size, 21);
  const url = encodeQr(`http://192.168.100.200:65535/p/${'x'.repeat(43)}`);
  assert.equal(url.version, 5);
  assert.equal(url.size, 37);
  for (const [x, y] of [[0, 0], [url.size - 7, 0], [0, url.size - 7]]) {
    assert.equal(url.modules[y][x], true);
    assert.equal(url.modules[y + 1][x + 1], false);
    assert.equal(url.modules[y + 3][x + 3], true);
  }
  assert.equal(url.modules[url.size - 8][8], true, 'the dark module');
  assert.ok(qrPenalty(url.modules) > 0);
  assert.match(qrSvgPath(small), /^M\d+ \d+h1v1h-1z/u);
  assert.equal(encodeQr('x'.repeat(213)).version, 10);
  assert.throws(() => encodeQr('x'.repeat(214)), /qr-too-long/u);
});
