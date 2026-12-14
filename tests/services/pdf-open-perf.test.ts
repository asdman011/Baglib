import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSignedPdf } from '../../src/main/services/pdf-editor/signed';
import { fileSha256 } from '../../src/main/services/pdf-editor/source';

test('KEY-684: isSignedPdf detects /ByteRange across 1 MB chunk boundary and ignores unsigned PDFs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-signed-'));
  try {
    const unsignedFile = path.join(dir, 'unsigned.pdf');
    fs.writeFileSync(unsignedFile, Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1_200_000, 0x41)]));
    const [r1, r2] = await Promise.all([isSignedPdf(unsignedFile), isSignedPdf(unsignedFile)]);
    assert.equal(r1, false);
    assert.equal(r2, false);

    // Put /ByteRange right across the 1 MiB (1048576) boundary
    const signedBoundary = path.join(dir, 'signed-boundary.pdf');
    const prefix = Buffer.alloc(1024 * 1024 - 4, 0x20);
    const marker = Buffer.from('/ByteRange [0 100 200 300]');
    fs.writeFileSync(signedBoundary, Buffer.concat([prefix, marker, Buffer.from('\n%%EOF\n')]));
    assert.equal(await isSignedPdf(signedBoundary), true);

    // False positive guard: /ByteRange without bracket + digit is not a signature
    const notSigned = path.join(dir, 'fake-byterange.pdf');
    fs.writeFileSync(notSigned, Buffer.from('%PDF-1.7\n/ByteRange text only\n%%EOF\n'));
    assert.equal(await isSignedPdf(notSigned), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-684: fileSha256 caches unchanged large files and invalidates on modification', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-sha-'));
  try {
    const bigFile = path.join(dir, 'big.pdf');
    const buf1 = Buffer.alloc(600 * 1024, 0x31);
    fs.writeFileSync(bigFile, buf1);
    const expected1 = crypto.createHash('sha256').update(buf1).digest('hex');

    const [h1, h2] = await Promise.all([fileSha256(bigFile), fileSha256(bigFile)]);
    assert.equal(h1, expected1);
    assert.equal(h2, expected1);

    // Modify file with different length & content -> cache must invalidate
    const buf2 = Buffer.alloc(600 * 1024 + 17, 0x32);
    fs.writeFileSync(bigFile, buf2);
    const expected2 = crypto.createHash('sha256').update(buf2).digest('hex');
    assert.equal(await fileSha256(bigFile), expected2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-684: modesty:status is read-only and never warms WebGPU/LiteRT when PDF modesty is off', () => {
  const modestyIpc = fs.readFileSync(path.resolve('src/main/ipc/modesty.ts'), 'utf8');
  const statusHandler = modestyIpc.slice(
    modestyIpc.indexOf("ipcMain.handle('modesty:status'"),
    modestyIpc.indexOf("ipcMain.handle('modesty:warm'"),
  );
  assert.ok(statusHandler.length > 0, 'modesty:status handler must exist');
  assert.equal(statusHandler.includes('modestyEngine.warm'), false, 'modesty:status must not call modestyEngine.warm');

  const layerSrc = fs.readFileSync(path.resolve('src/renderer/components/reader/PdfModestyLayer.tsx'), 'utf8');
  assert.match(layerSrc, /if\s*\(!on\)\s*return;/u, 'PdfModestyLayer must skip modesty status/warm when book modesty is off');
});
