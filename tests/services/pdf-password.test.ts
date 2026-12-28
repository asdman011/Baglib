import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  PdfPasswordError,
  PdfPasswordStore,
  getPdfPasswordError,
  isPdfPasswordError,
  normalizePdfPasswordKey,
} from '../../src/shared/pdf-password';
import { PdfRasterClient } from '../../src/shared/pdf-raster-client';
import { inspectPdfFile } from '../../src/main/services/pdf-editor/inspection';
import { plainLetters } from '../../src/shared/utils/pdf-page-text';
import { classifyExtractionError } from '../../src/shared/book-text-status';
import { getOcrStatusChipInfo } from '../../src/renderer/components/reader/pdf-tool-catalogue';
import { enTranslations as en } from '../../src/renderer/locales/en';
import { arTranslations as ar } from '../../src/renderer/locales/ar';
import { DigitalImportPipelineService } from '../../src/main/services/digital/digital-import-pipeline.service';
import type { DigitalFileValidatorService } from '../../src/main/services/digital/digital-file-validator.service';
import type { EbookMetadataExtractorService } from '../../src/main/services/digital/ebook-metadata-extractor.service';
import type { WorkRepository } from '../../src/main/database/repositories/work.repository';

const PYTHON = path.resolve(process.cwd(), '.baglib-data', 'pdf-engine', 'venv', 'Scripts', 'python.exe');
const HAS_PIKEPDF = fs.existsSync(PYTHON);

function generateTestPdfs(dir: string, passwords: { openOnly: string; ownerOnly: string; bothUser: string; bothOwner: string }) {
  const script = `
import sys, os, pikepdf, pymupdf

out_dir, p_open, p_owner_only, p_both_user, p_both_owner = sys.argv[1:6]
plain_path = os.path.join(out_dir, "plain.pdf")

doc = pymupdf.open()
font_dir = os.path.abspath("assets/pdf-editor/fonts")
archive = pymupdf.Archive(font_dir) if os.path.isdir(font_dir) else None
css = "@font-face { font-family: ArFont; src: url('DejaVuSans.ttf'); } body { font-family: ArFont, sans-serif; font-size: 15px; line-height: 1.6; }"

p1 = doc.new_page(width=595, height=842)
p1.insert_htmlbox(
    pymupdf.Rect(50, 60, 545, 780),
    "<div>"
    "<h1>Lantern Study Notes — Page One</h1>"
    "<p>This synthetic chapter discusses astronomy, optics, and careful reading across two clear pages for automated checks.</p>"
    "<p dir='rtl'>هذا نص تجريبي عربي في الصفحة الأولى للتحقق من فتح الكتب المقفلة والبحث فيها داخل المكتبة.</p>"
    "</div>",
    css=css,
    archive=archive,
)
p2 = doc.new_page(width=595, height=842)
p2.insert_htmlbox(
    pymupdf.Rect(50, 60, 545, 780),
    "<div>"
    "<h1>Second Page — Meridian Index</h1>"
    "<p>Here on the second page stands the unique beacon word QUASARLIGHT alongside further readable sentences for search verification.</p>"
    "<p dir='rtl'>في الصفحة الثانية توجد كلمة سراجية مميزة للبحث السريع والتأكد من سلامة القراءة باللغتين.</p>"
    "</div>",
    css=css,
    archive=archive,
)
doc.save(plain_path)
doc.close()

# 1. Opening password only (AES-256, R=6)
with pikepdf.open(plain_path) as pdf:
    pdf.save(os.path.join(out_dir, "open-only.pdf"), encryption=pikepdf.Encryption(user=p_open, owner=p_open, R=6))

# 2. Owner password only (empty opening password, AES-256, R=6)
with pikepdf.open(plain_path) as pdf:
    pdf.save(
        os.path.join(out_dir, "owner-only.pdf"),
        encryption=pikepdf.Encryption(user="", owner=p_owner_only, R=6, allow=pikepdf.Permissions(print_highres=False, extract=True)),
    )

# 2b. Owner password only with copy disabled (AES-256, R=6)
with pikepdf.open(plain_path) as pdf:
    pdf.save(
        os.path.join(out_dir, "owner-only-nocopy.pdf"),
        encryption=pikepdf.Encryption(user="", owner=p_owner_only, R=6, allow=pikepdf.Permissions(print_highres=False, extract=False)),
    )

# 3. Both opening + separate owner password (AES-256, R=6)
with pikepdf.open(plain_path) as pdf:
    pdf.save(
        os.path.join(out_dir, "both-aes256.pdf"),
        encryption=pikepdf.Encryption(user=p_both_user, owner=p_both_owner, R=6, allow=pikepdf.Permissions(print_highres=False, extract=True)),
    )
`;
  execFileSync(PYTHON, ['-I', '-c', script, dir, passwords.openOnly, passwords.ownerOnly, passwords.bothUser, passwords.bothOwner], {
    stdio: 'pipe',
    timeout: 30_000,
  });
  return {
    plain: path.join(dir, 'plain.pdf'),
    openOnly: path.join(dir, 'open-only.pdf'),
    ownerOnly: path.join(dir, 'owner-only.pdf'),
    ownerOnlyNoCopy: path.join(dir, 'owner-only-nocopy.pdf'),
    bothAes256: path.join(dir, 'both-aes256.pdf'),
  };
}

test('PdfPasswordStore normalizes paths/URLs, never serializes, and clears on close', () => {
  const store = new PdfPasswordStore();
  const winPath = 'D:\\Books\\Locked Study\\Chapter 1.pdf';
  const assetUrl = 'baglib-asset://local/D%3A/Books/Locked%20Study/Chapter%201.pdf?v=abc123';
  const localPdfUrl = 'local-pdf:///d:/books/locked%20study/chapter%201.pdf?view=xyz';
  const fileUrl = 'file:///D:/Books/Locked%20Study/Chapter%201.pdf#page=2';

  assert.equal(normalizePdfPasswordKey(winPath), normalizePdfPasswordKey(assetUrl));
  assert.equal(normalizePdfPasswordKey(winPath), normalizePdfPasswordKey(localPdfUrl));
  assert.equal(normalizePdfPasswordKey(winPath), normalizePdfPasswordKey(fileUrl));

  const secret = 'ephemeral-test-pass-898';
  store.set(assetUrl, secret, 'tab-1');
  assert.equal(store.get(winPath), secret);
  assert.equal(store.get(localPdfUrl), secret);
  assert.equal(store.has(fileUrl), true);

  // Never serializable to JSON
  assert.equal(JSON.stringify(store), '{}');
  assert.ok(!JSON.stringify(store).includes(secret));

  // Retaining from a second tab keeps it alive when the first closes
  store.retain(winPath, 'tab-2');
  store.release('tab-1');
  assert.equal(store.get(winPath), secret);

  // Closing the last tab immediately wipes the password from memory
  store.release('tab-2');
  assert.equal(store.get(winPath), undefined);
  assert.equal(store.has(assetUrl), false);

  // Explicit clear wipes immediately (e.g. after removing lock)
  store.set(winPath, secret, 'tab-3');
  store.clear(assetUrl);
  assert.equal(store.get(winPath), undefined);
});

test('getPdfPasswordError classifies PasswordException codes without leaking secrets', () => {
  const needed = new PdfPasswordError('needed');
  const incorrect = new PdfPasswordError('incorrect');

  assert.equal(needed.name, 'PasswordException');
  assert.equal(needed.code, 1);
  assert.equal(getPdfPasswordError(needed), 'needed');
  assert.equal(incorrect.code, 2);
  assert.equal(getPdfPasswordError(incorrect), 'incorrect');

  assert.equal(getPdfPasswordError({ name: 'PasswordException', code: 1, message: 'No password given' }), 'needed');
  assert.equal(getPdfPasswordError({ name: 'PasswordException', code: 2, message: 'Incorrect Password' }), 'incorrect');
  assert.equal(getPdfPasswordError(new Error('PDF_PASSWORD_REQUIRED')), 'needed');
  assert.equal(getPdfPasswordError(Object.assign(new Error('locked'), { code: 'ENCRYPTED' })), 'needed');
  assert.equal(getPdfPasswordError(new Error('Invalid PDF structure')), null);
  assert.equal(isPdfPasswordError(new Error('ENOENT')), false);

  assert.equal(classifyExtractionError('PasswordException: No password given'), 'encrypted');
  assert.equal(classifyExtractionError('PasswordException: Incorrect Password'), 'encrypted');
});

test('PdfRasterClient passes password to worker and propagates password-error codes immediately', async () => {
  const sent: Array<Record<string, unknown>> = [];
  let terminated = false;
  const port = {
    onmessage: null as Worker['onmessage'],
    onerror: null as Worker['onerror'],
    onmessageerror: null as Worker['onmessageerror'],
    postMessage: (msg: Record<string, unknown>) => { sent.push(msg); },
    terminate: () => { terminated = true; },
  };

  const client = new PdfRasterClient(port, 'baglib-asset://local/book.pdf', 'file:///vendor/pdfjs/', {
    timeoutMs: 5000,
    password: 'wrong-attempt-password',
  });
  assert.equal(sent[0]?.type, 'init');
  assert.equal(sent[0]?.password, 'wrong-attempt-password');

  port.onmessage?.call(port as unknown as Worker, { data: { type: 'password-error', code: 2 } } as MessageEvent);
  const ready = await client.whenReady;
  assert.equal(ready, null);
  assert.equal(client.passwordError, 2);
  assert.equal(client.ready, false);
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(terminated, true);
});

test('OCR status chip supports locked state in English and Arabic without endless checking', () => {
  const tEn = (key: keyof typeof en) => String(en[key]);
  const tAr = (key: keyof typeof ar) => String(ar[key]);

  const infoEn = getOcrStatusChipInfo('locked', null, tEn);
  const infoAr = getOcrStatusChipInfo('locked', null, tAr);
  assert.equal(infoEn.state, 'locked');
  assert.equal(infoEn.label, en.ocrChipLocked);
  assert.equal(infoAr.state, 'locked');
  assert.equal(infoAr.label, ar.ocrChipLocked);
  assert.ok(!/damaged|corrupt/iu.test(en.pdfLockedTitle));
  assert.ok(!/damaged|corrupt/iu.test(en.pdfLockedBody));
  assert.ok(!/damaged|corrupt/iu.test(en.pdfWrongPassword));
});

test('DigitalImportPipelineService imports a password-protected PDF cleanly when cover rendering reports encrypted', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key898-import-'));
  const pdfFile = path.join(tmpDir, 'locked-sample.pdf');
  fs.writeFileSync(pdfFile, '%PDF-1.7\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj\n%%EOF\n');
  let addedTitle = '';
  try {
    const fakeRepo = {
      addBook: (input: { title: string }) => { addedTitle = input.title; return 'work-locked-1'; },
    } as unknown as WorkRepository;
    const fakeValidator = {
      validateFile: async () => ({
        isValid: true,
        format: 'PDF' as const,
        mimeType: 'application/pdf',
        filePath: pdfFile,
        fileName: 'locked-sample.pdf',
        extension: '.pdf',
        fileSizeBytes: 64,
      }),
    } as unknown as DigitalFileValidatorService;
    const fakeExtractor = {
      extract: async () => ({
        title: 'locked-sample',
        authors: [],
        format: 'PDF' as const,
        extractionSource: 'filename' as const,
      }),
    } as unknown as EbookMetadataExtractorService;

    const pipeline = new DigitalImportPipelineService(
      fakeRepo,
      fakeValidator,
      fakeExtractor,
      undefined,
      undefined,
      async () => {
        throw Object.assign(new Error('PDF_PASSWORD_REQUIRED'), { code: 'ENCRYPTED' });
      },
    );

    const res = await pipeline.importFile({ filePath: pdfFile, duplicateAction: 'import_anyway' });
    assert.equal(res.success, true);
    assert.equal(addedTitle, 'locked-sample');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Real AES-256 locked, owner-only, and unlocked PDFs behave accurately with right, wrong, and no password', { skip: !HAS_PIKEPDF }, async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key898-pdfs-'));
  const pw = {
    openOnly: 'openPass898!',
    ownerOnly: 'ownerOnlyPass898!',
    bothUser: 'userOpen898!',
    bothOwner: 'ownerAdmin898!',
  };
  try {
    const files = generateTestPdfs(tmpDir, pw);

    // 1. Opening-password-only PDF: fails with no password or wrong password, opens with right password
    await assert.rejects(() => inspectPdfFile(files.openOnly, undefined, () => {}), /encrypted/);
    await assert.rejects(() => inspectPdfFile(files.openOnly, 'totally-wrong', () => {}), /encrypted/);
    const openOk = await inspectPdfFile(files.openOnly, pw.openOnly, () => {});
    assert.equal(openOk.totalPages, 2);
    assert.ok(openOk.pages[1].text.includes('QUASARLIGHT'), 'Page 2 English text should be readable');
    const arPage2 = plainLetters(openOk.pages[1].text);
    assert.ok(arPage2.includes('سراجية') || arPage2.includes('ةيجارس'), `Page 2 Arabic text should be readable, got: ${arPage2}`);

    // 2. Owner-password-only PDF (AES-256): opens WITHOUT any password
    const ownerOnlyOk = await inspectPdfFile(files.ownerOnly, undefined, () => {});
    assert.equal(ownerOnlyOk.totalPages, 2);
    assert.ok(ownerOnlyOk.pages[0].text.includes('Lantern Study Notes'));
    assert.ok(ownerOnlyOk.pages[1].text.includes('QUASARLIGHT'));

    // 2b. Owner-password-only PDF with copy disabled still opens in PDF.js without asking for a password
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const noCopyTask = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(files.ownerOnlyNoCopy)), isEvalSupported: false, enableXfa: false, verbosity: 0 });
    try {
      const noCopyDoc = await noCopyTask.promise;
      assert.equal(noCopyDoc.numPages, 2);
    } finally {
      await noCopyTask.destroy();
    }

    // 3. Both opening + owner passwords (AES-256): rejects missing/wrong, accepts opening and owner
    await assert.rejects(() => inspectPdfFile(files.bothAes256, undefined, () => {}), /encrypted/);
    await assert.rejects(() => inspectPdfFile(files.bothAes256, 'nope-1234', () => {}), /encrypted/);
    const bothUserOk = await inspectPdfFile(files.bothAes256, pw.bothUser, () => {});
    assert.equal(bothUserOk.totalPages, 2);
    assert.ok(bothUserOk.pages[1].text.includes('QUASARLIGHT'));
    const bothOwnerOk = await inspectPdfFile(files.bothAes256, pw.bothOwner, () => {});
    assert.equal(bothOwnerOk.totalPages, 2);

    // 4. Removing the lock with the owner password produces an unlocked PDF that opens without a password
    const unlockedPath = path.join(tmpDir, 'unlocked.pdf');
    execFileSync(
      PYTHON,
      ['-I', '-c', 'import sys, pikepdf\nwith pikepdf.open(sys.argv[1], password=sys.argv[2]) as p: p.save(sys.argv[3])', files.bothAes256, pw.bothOwner, unlockedPath],
      { stdio: 'pipe', timeout: 15_000 },
    );
    const unlockedOk = await inspectPdfFile(unlockedPath, undefined, () => {});
    assert.equal(unlockedOk.totalPages, 2);
    assert.ok(unlockedOk.pages[1].text.includes('QUASARLIGHT'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
