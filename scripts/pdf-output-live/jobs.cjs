// Every PDF tool, as a user would run it from its form, on every real book it applies to.
// A job: { id, group, tool, input: [files], set: {form values} }, or { reader: operation, book, payload } for the reader's own tools.
// "@id" stands for the file an earlier job made. A file name on its own is one of the prepared copies.
const FULL = ['azzam', 'sakran', 'newsci', 'lyrics', 'muaw', 'tahafut', 'muhaddith'];
const TEXT = ['azzam', 'lyrics'];
const slice = book => `${book}-s.pdf`;
const jobs = [];
const add = (group, id, tool, input, set = {}, more = {}) => jobs.push({ id, group, tool, input: [].concat(input), set, ...more });
const reader = (id, operation, book, payload = {}, more = {}) => jobs.push({ id: `r-${id}-${book.replace('.pdf', '')}`, group: more.group || 'reader', reader: operation, input: [book], payload, ...more });
const each = (books, run) => books.forEach(run);

// --- Pages -----------------------------------------------------------------------------------------------------------
each(FULL, b => {
  add('pages1', `extract-${b}`, 'extract-pages', `${b}.pdf`, { pageNumbers: '3,7-9,1' });
  add('pages1', `remove-${b}`, 'remove-pages', `${b}.pdf`, { pageNumbers: '2,5-10' });
  add('pages1', `rotate-${b}`, 'rotate', `${b}.pdf`, { angle: 90 });
  add('pages1', `split-${b}`, 'split', `${b}.pdf`, { pageNumbers: '10,20' });
  add('pages1', `reverse-${b}`, 'reorder', `${b}.pdf`, { customMode: 'REVERSE_ORDER' });
  add('pages2', `scale-half-${b}`, 'scale-pages', slice(b), { scaleFactor: 0.5 });
  add('pages2', `scale-a5-${b}`, 'scale-pages', slice(b), { pageSize: 'A5' });
  add('pages2', `crop-auto-${b}`, 'crop', slice(b));
  add('pages2', `crop-box-${b}`, 'crop', slice(b), { autoCrop: false, x: 50, y: 100, width: 250, height: 300, removeDataOutsideCrop: true });
  add('pages2', `sheet2-${b}`, 'multi-page-layout', slice(b), { orientation: 'LANDSCAPE' });
  add('pages2', `sheet4rtl-${b}`, 'multi-page-layout', slice(b), { pagesPerSheet: 4, readingDirection: 'RTL' });
  add('pages2', `long-${b}`, 'pdf-to-single-page', slice(b));
});
add('pages2', 'crop-pages-lyrics', 'crop', slice('lyrics'), { autoCrop: false, x: 50, y: 100, width: 250, height: 300, pageNumbers: '2-3' });
add('pages2', 'sheet-custom-azzam', 'multi-page-layout', slice('azzam'), { mode: 'CUSTOM', rows: 3, cols: 1, addBorder: true });
each([180, 270], angle => each(TEXT, b => add('pages2', `rotate${angle}-${b}`, 'rotate', slice(b), { angle })));
each(['CUSTOM', 'DUPLEX_SORT', 'BOOKLET_SORT', 'SIDE_STITCH_BOOKLET_SORT', 'ODD_EVEN_SPLIT', 'REMOVE_FIRST', 'REMOVE_LAST', 'REMOVE_FIRST_AND_LAST', 'DUPLICATE'], mode =>
  each(TEXT, b => add('pages2', `order-${mode.toLowerCase()}-${b}`, 'reorder', slice(b), { customMode: mode, ...(mode === 'CUSTOM' ? { pageNumbers: '5,1,10,2-4' } : {}) })));
each([['azzam', 'sakran'], ['lyrics', 'newsci'], ['azzam', 'lyrics'], ['muaw', 'tahafut'], ['muhaddith', 'azzam'], ['lyrics', 'lyrics-copy2']], pair =>
  add('merge', `merge-${pair.join('-')}`, 'merge', `${pair[0]}.pdf`, { additionalFiles: [`${pair[1]}.pdf`] }));
add('merge', 'merge-all-seven', 'merge', 'azzam.pdf', { additionalFiles: FULL.slice(1).map(b => `${b}.pdf`) });
add('merge', 'merge-by-name', 'merge', 'sakran-s.pdf', { additionalFiles: ['lyrics-s.pdf', 'azzam-s.pdf'], sortType: 'byFileName', generateToc: false });
// --- Splitting -------------------------------------------------------------------------------------------------------
each(FULL, b => add('split', `size-${b}`, 'split-by-size', `${b}.pdf`, { splitType: 0, splitValue: b === 'azzam' || b === 'muaw' ? '100KB' : b === 'lyrics' ? '300KB' : '3MB' }));
each(TEXT, b => {
  add('split', `every20-${b}`, 'split-by-size', `${b}.pdf`, { splitType: 1, splitValue: '20' });
  add('split', `into3-${b}`, 'split-by-size', `${b}.pdf`, { splitType: 2, splitValue: '3' });
  add('split', `divider-${b}`, 'auto-split', `${b}-divider.pdf`);
  add('split', `blanks-${b}`, 'remove-blanks', `${b}-blank.pdf`);
});
each(['sakran', 'lyrics', 'muaw', 'muhaddith'], b => add('split', `chapters-${b}`, 'split-by-chapters', `${b}.pdf`));
add('split', 'chapters-none-azzam', 'split-by-chapters', 'azzam.pdf', {}, { refuse: true });
// --- To PDF ----------------------------------------------------------------------------------------------------------
each(['ar', 'en'], l => {
  each(['docx', 'xlsx', 'pptx', 'txt', 'csv'], ext => add('topdf', `file-${ext}-${l}`, 'convert-file-to-pdf', `${l}.${ext}`));
  add('topdf', `html-${l}`, 'html-to-pdf', `${l}.html`); add('topdf', `md-${l}`, 'markdown-to-pdf', `${l}.md`); add('topdf', `eml-${l}`, 'eml-to-pdf', `${l}.eml`);
  add('topdf', `img-${l}`, 'img-to-pdf', `photo-${l}-0.jpg`, { additionalFiles: [`photo-${l}-1.jpg`, `photo-${l}-2.jpg`] });
  each(['fitDocumentToImage', 'maintainAspectRatio'], fitOption => add('topdf', `img-${fitOption}-${l}`, 'img-to-pdf', `photo-${l}-1.jpg`, { fitOption }));
});
add('topdf', 'url', 'url-to-pdf', [], { urlInput: 'https://example.com' });
// --- From PDF --------------------------------------------------------------------------------------------------------
each(FULL, b => {
  const scan = ['muaw', 'tahafut', 'muhaddith'].includes(b);
  add('frompdf1', `png-${b}`, 'pdf-to-img', slice(b)); add('frompdf1', `jpeg-${b}`, 'pdf-to-img', slice(b), { imageFormat: 'jpeg', dpi: 72, pageNumbers: '2-4' });
  add('frompdf1', `txt-${b}`, 'pdf-to-rtf', slice(b), { outputFormat: 'txt' }, { scan }); add('frompdf1', `rtf-${b}`, 'pdf-to-rtf', slice(b), {}, { scan });
  add('frompdf1', `markdown-${b}`, 'pdf-to-markdown', slice(b), {}, { scan }); add('frompdf1', `htmlout-${b}`, 'pdf-to-html', slice(b), {}, { scan });
  add('frompdf2', `docx-${b}`, 'pdf-to-word', slice(b), {}, { scan }); add('frompdf2', `odt-${b}`, 'pdf-to-word', slice(b), { outputFormat: 'odt' }, { scan });
  each(['pptx', 'odp', 'ppt'], outputFormat => add('frompdf2', `${outputFormat}-${b}`, 'pdf-to-presentation', slice(b), { outputFormat }, { scan }));
  add('frompdf1', `csv-${b}`, 'pdf-to-csv', slice(b), {}, { scan });
});
add('frompdf1', 'csv-table', 'pdf-to-csv', 'table.pdf');
each(TEXT, b => { add('frompdf1', `gif-${b}`, 'pdf-to-img', slice(b), { imageFormat: 'gif', pageNumbers: '1-2' }); add('frompdf1', `onepic-${b}`, 'pdf-to-img', slice(b), { singleOrMultiple: 'single', dpi: 72 }); });
// --- Locks and protection --------------------------------------------------------------------------------------------
const NO = { preventPrinting: true, preventPrintingFaithful: true, preventModify: true, preventAssembly: true, preventExtractContent: true, preventExtractForAccessibility: true, preventFillInForm: true, preventModifyAnnotations: true };
each(FULL, b => {
  add('lock', `lock-${b}`, 'add-password', `${b}.pdf`, { password: 'open-1234', ownerPassword: 'owner-5678' });
  add('lock', `unlock-${b}`, 'remove-password', `@lock-${b}`, { password: 'owner-5678' }, { original: `${b}.pdf` });
});
each(TEXT, b => {
  add('lock', `lock128-${b}`, 'add-password', slice(b), { password: 'open-1234', ownerPassword: 'owner-5678', keyLength: 128, ...NO });
  add('lock', `lock-openonly-${b}`, 'add-password', slice(b), { password: 'open-1234' });
  add('lock', `lock-arabic-${b}`, 'add-password', slice(b), { password: 'كلمة-السر', ownerPassword: 'owner-5678' });
  add('lock', `limit-${b}`, 'change-permissions', slice(b), { ownerPassword: 'owner-5678', ...NO });
  add('lock', `limit-print-${b}`, 'change-permissions', slice(b), { ownerPassword: 'owner-5678', preventPrinting: true, preventPrintingFaithful: true });
  add('lock', `limit-keep-${b}`, 'change-permissions', `${b}-locked.pdf`, { preserveExisting: true, sourcePassword: 'owner-5678', password: 'open-1234', preventExtractContent: true });
  add('lock', `unlock-open-${b}`, 'remove-password', `${b}-locked.pdf`, { removeMode: 'open', password: 'open-1234' }, { original: slice(b) });
  add('lock', `unlock-limits-${b}`, 'remove-password', `${b}-locked.pdf`, { removeMode: 'permissions', ownerPassword: 'owner-5678', retainedOpeningPassword: 'open-1234' }, { original: slice(b) });
  add('lock', `unlock-opensame-${b}`, 'remove-password', `@lock-openonly-${b}`, { password: 'open-1234' }, { original: slice(b) });
  add('lock', `unlock-noright-${b}`, 'remove-password', `${b}-locked.pdf`, { password: 'open-1234' }, { refuse: 'owner-password-required' });
  add('lock', `unlock-wrong-${b}`, 'remove-password', `${b}-locked.pdf`, { password: 'not-this' }, { refuse: true });
  add('lock', `relock-wrong-${b}`, 'rotate', `${b}-locked.pdf`, { angle: 90 }, { refuse: true });
  add('protect', `clean-${b}`, 'sanitize-pdf', `${b}-active.pdf`);
  add('protect', `clean-all-${b}`, 'sanitize-pdf', `${b}-active.pdf`, { removeXMPMetadata: true, removeMetadata: true, removeLinks: true });
  add('protect', `sign-p12-${b}`, 'cert-sign', slice(b), { p12File: 'signer.p12', password: 'testpass', showSignature: true, reason: 'Checked', location: 'Cairo', name: 'Baglib' });
  add('protect', `sign-jks-${b}`, 'cert-sign', slice(b), { certType: 'JKS', jksFile: 'signer.jks', password: 'testpass' });
  add('protect', `sign-pem-${b}`, 'cert-sign', slice(b), { certType: 'PEM', certFile: 'signer.crt', privateKeyFile: 'signer.key' });
  add('protect', `checksign-${b}`, 'validate-signature', `@sign-p12-${b}`, { certFile: 'signer.crt' });
  add('protect', `checksign-none-${b}`, 'validate-signature', slice(b));
  add('protect', `unsign-${b}`, 'remove-cert-sign', `@sign-p12-${b}`, {}, { original: slice(b) });
  add('protect', `sign-wrongpass-${b}`, 'cert-sign', slice(b), { p12File: 'signer.p12', password: 'nope' }, { refuse: true });
});
each(FULL, b => {
  add('protect', `stamp-text-${b}`, 'add-stamp', slice(b), { stampText: b === 'azzam' ? 'نسخة مراجعة' : 'REVIEW COPY', position: 5, pageNumbers: '2-3' });
  add('protect', `stamp-qr-${b}`, 'add-stamp', slice(b), { stampType: 'qr', stampText: 'https://example.com/baglib', position: 1, pageNumbers: '1', opacity: 1 });
  add('protect', `stamp-image-${b}`, 'add-stamp', slice(b), { stampType: 'image', stampImage: 'red.png', position: 9, pageNumbers: '1', opacity: 1 });
  add('protect', `water-text-${b}`, 'watermark', slice(b), { watermarkText: b === 'azzam' ? 'سري للغاية' : 'CONFIDENTIAL' });
  add('protect', `water-image-${b}`, 'watermark', slice(b), { watermarkType: 'image', watermarkImage: 'red.png' });
});
add('protect', 'redact-lyrics', 'auto-redact', slice('lyrics'), { listOfText: 'the\npattern' });
add('protect', 'redact-nopic-lyrics', 'auto-redact', slice('lyrics'), { listOfText: 'pattern', convertPDFToImage: false });
add('protect', 'redact-newsci', 'auto-redact', slice('newsci'), { listOfText: 'people' });
add('protect', 'redact-azzam', 'auto-redact', slice('azzam'), { listOfText: 'الجهاد' }, { mayRefuse: 'redaction-unverified' });
add('protect', 'redact-email-notes', 'auto-redact', 'table.pdf', { listOfText: 'Lyrics' });
// --- Looking and editing ---------------------------------------------------------------------------------------------
each(FULL, b => {
  add('edit', `picture-${b}`, 'add-image', slice(b), { imageFile: 'red.png', x: 40, y: 60 });
  add('edit', `numbers-${b}`, 'add-page-numbers', slice(b), { customText: 'p-{n}/{total}', startingNumber: 1, position: 2, fontColor: '#ff0000' });
  add('edit', `invert-${b}`, 'adjust-colors', slice(b), { replaceAndInvertOption: 'FULL_INVERSION' });
  add('edit', `meta-${b}`, 'edit-metadata', `${b}.pdf`, { title: b === 'azzam' ? 'عنوان جديد' : 'A New Title', author: 'Someone Else', subject: 'S1', keywords: 'k1, k2' });
  add('edit', `pictures-${b}`, 'extract-images', slice(b));
  add('edit', `properties-${b}`, 'doc-properties', `${b}.pdf`);
  add('edit', `nopictures-${b}`, 'remove-images', slice(b));
});
each([1, 6, 8], position => add('edit', `numbers-cut-${position}-newsci`, 'add-page-numbers', 'newsci-cut.pdf', { startingNumber: 1, position }));
add('edit', 'numbers-turned-newsci', 'add-page-numbers', 'newsci-turned.pdf', { startingNumber: 1 });
each(TEXT, b => {
  add('edit', `picture-all-${b}`, 'add-image', slice(b), { imageFile: 'red.png', x: 40, y: 60, everyPage: true });
  add('edit', `numbers-some-${b}`, 'add-page-numbers', slice(b), { pagesToNumber: '3-5', startingNumber: 21, fontColor: '#ff0000' });
  add('edit', `contrast-${b}`, 'adjust-contrast', slice(b)); add('edit', `yellow-${b}`, 'adjust-contrast', slice(b), { highContrastColorCombination: 'YELLOW_TEXT_ON_BLACK' });
  add('edit', `colors-${b}`, 'adjust-colors', slice(b), { replaceAndInvertOption: 'CUSTOM_COLOR', backGroundColor: '#ffeecc', textColor: '#0000ff' });
  add('edit', `meta-clear-${b}`, 'edit-metadata', `${b}-active.pdf`, { deleteAll: true });
  add('edit', `flatten-${b}`, 'flatten-forms', `${b}-form.pdf`); add('edit', `flatten-all-${b}`, 'flatten-forms', `${b}-form.pdf`, { flattenOnlyForms: false, renderDpi: 100 });
  add('edit', `nonotes-${b}`, 'remove-annotations', `${b}-notes.pdf`); add('edit', `nonotes-nolinks-${b}`, 'remove-annotations', `${b}-notes.pdf`, { keepLinks: false });
  add('edit', `overlay-${b}`, 'overlay-pdfs', slice(b), { overlayFiles: ['overlay.pdf'], overlayMode: 'FixedRepeatOverlay', counts: '10' });
  add('edit', `scripts-${b}`, 'show-javascript', `${b}-active.pdf`); add('edit', `scripts-none-${b}`, 'show-javascript', slice(b));
  add('edit', `repair-${b}`, 'repair-pdf', `${b}-damaged.pdf`, {}, { original: slice(b) });
  add('edit', `rename-${b}`, 'auto-rename', slice(b)); add('edit', `rename-any-${b}`, 'auto-rename', slice(b), { useFirstTextAsFallback: true });
});
// --- Size ------------------------------------------------------------------------------------------------------------
each(FULL, b => add('size', `compress-${b}`, 'compress-pdf', `${b}.pdf`));
each(['newsci', 'lyrics', 'muhaddith'], b => each([1, 2, 6, 9], level => add('size', `compress${level}-${b}`, 'compress-pdf', slice(b), { optimizeLevel: level })));
add('size', 'compress-to-newsci', 'compress-pdf', slice('newsci'), { compressGoal: 'size', expectedOutputSize: '900KB' });
add('size', 'compress-grey-newsci', 'compress-pdf', slice('newsci'), { grayscale: true });
add('size', 'compress-web-lyrics', 'compress-pdf', slice('lyrics'), { linearize: true });
// --- Reading scans: scans only, always into a new file ------------------------------------------------------------------
each(['muaw', 'tahafut', 'muhaddith'], b => add('ocr', `ocr-${b}`, 'ocr-pdf', slice(b)));
add('ocr', 'ocr-ara-muaw', 'ocr-pdf', slice('muaw'), { languages: 'ara', deskew: true, ocrRenderType: 'sandwich' });
// --- Questions about a file --------------------------------------------------------------------------------------------
each(FULL, b => {
  add('ask', `has-pages-yes-${b}`, 'filter-page-count', `${b}.pdf`, { pageCount: 10 }, { answer: true });
  add('ask', `has-pages-no-${b}`, 'filter-page-count', `${b}.pdf`, { pageCount: 5000 }, { answer: false });
  add('ask', `big-${b}`, 'filter-file-size', `${b}.pdf`, { fileSize: 1000 }, { answer: true });
  add('ask', `small-${b}`, 'filter-file-size', `${b}.pdf`, { comparator: 'Less', fileSize: 1000 }, { answer: false });
  add('ask', `a4-${b}`, 'filter-page-size', `${b}.pdf`, {}, { answer: b === 'azzam' });
  add('ask', `upright-${b}`, 'filter-page-rotation', `${b}.pdf`, {}, { answer: 'rotation' });
  add('ask', `picture-inside-${b}`, 'filter-contains-image', slice(b), {}, { answer: 'images' });
});
add('ask', 'word-yes-lyrics', 'filter-contains-text', slice('lyrics'), { text: 'pattern' }, { answer: true });
add('ask', 'word-no-lyrics', 'filter-contains-text', slice('lyrics'), { text: 'zebra-quantum' }, { answer: false });
add('ask', 'word-yes-azzam', 'filter-contains-text', slice('azzam'), { text: 'الجهاد' }, { answer: true });
add('ask', 'word-no-azzam', 'filter-contains-text', slice('azzam'), { text: 'الكمبيوتر' }, { answer: false });
add('ask', 'turned-lyrics', 'filter-page-rotation', 'lyrics-turned.pdf', { rotation: 90 }, { answer: true });
// --- Ready-made pipelines and comparison -------------------------------------------------------------------------------
each(['pipe-sanitize-compress', 'pipe-legal-redact', 'pipe-prepublish-sanitization', 'pipe-confidential-document-release'], pipeline => each(TEXT, b => jobs.push({ id: `${pipeline}-${b}`, group: 'pipes', pipeline, input: [`${b}-active.pdf`] })));
each(['pipe-ocr-archive', 'pipe-scholarly-scan-ingestion'], pipeline => jobs.push({ id: `${pipeline}-muaw`, group: 'pipes', pipeline, input: ['muaw-s.pdf'] }));
each([['azzam.pdf', 'azzam-copy2.pdf'], ['lyrics.pdf', 'lyrics-copy2.pdf'], ['azzam.pdf', 'sakran.pdf'], ['lyrics.pdf', 'newsci.pdf']], ([a, b]) => {
  jobs.push({ id: `compare-${a}-${b}`.replaceAll('.pdf', ''), group: 'pipes', compare: true, input: [a, b] });
});
// --- The reader's own tools --------------------------------------------------------------------------------------------
each(FULL, b => {
  reader('organize', 'organize', slice(b), { pages: [{ page: 4, rotation: 90 }, { page: 2, rotation: 0 }, { page: 1, rotation: 0 }] });
  reader('split', 'split', slice(b), { pages: Array.from({ length: 10 }, (_, i) => ({ page: i + 1 })), pagesPerFile: 4 });
  reader('scale', 'scale-pages', slice(b), { scaleFactor: 0.5 });
  reader('sheet', 'multi-page-layout', slice(b), { pagesPerSheet: 4 });
  reader('long', 'pdf-to-single-page', slice(b));
  reader('lock', 'encrypt', slice(b), { bits: 256, ownerPassword: 'owner-5678', userPassword: 'open-1234', permissions: { copy: false, print: false, modify: false, annotate: false, forms: false } });
  reader('water', 'watermark', slice(b), { watermarkText: b === 'azzam' ? 'سري للغاية' : 'CONFIDENTIAL', fontSize: 36, rotation: 45, opacity: 0.25 });
  reader('compress', 'compress', slice(b), { optimizeLevel: 2 });
  reader('numbers', 'page-numbers', slice(b), { style: 'PAGE_NUMBER_ONLY', position: 'BOTTOM_CENTER', startNumber: 5 });
  reader('numbers-total', 'page-numbers', slice(b), { style: 'PAGE_NUMBER_WITH_TOTAL', position: 'BOTTOM_CENTER', startNumber: 1 });
  reader('picture', 'add-image', slice(b), { image: '$red.png', page: 2, x: 40, y: 60 });
  reader('pictures', 'extract-images', slice(b));
  reader('contents', 'edit-toc', slice(b), { toc: [{ title: 'الباب الأول', pageNumber: 1, children: [{ title: 'Section A', pageNumber: 3 }] }, { title: 'Second', pageNumber: 7 }], replaceExisting: true });
  reader('ink', 'edit-content', slice(b), { edits: [{ kind: 'ink-signature', page: 1, rect: [40, 40, 180, 90], strokes: [[[0, 0], [0.5, 0.5], [1, 1]], [[0, 1], [1, 0]]], color: '#ff0000' }] });
  reader('redact-box', 'redact', slice(b), { regions: [{ page: 2, rect: [40, 40, 260, 220] }], convertPdfToImage: true, scrubHidden: true });
  reader('sign', 'sign', slice(b), { certificate: '$signer.p12', certificatePassword: 'testpass', page: 1, rect: [100, 100, 300, 160], fieldName: 'BaglibSignature' });
});
each([...TEXT, 'newsci', 'sakran'], b => each(['docx', 'xlsx', 'pptx', 'html', 'markdown', 'text', 'csv'], f => reader(`export-${f}`, `export-${f}`, slice(b), {}, { group: 'reader2' })));
each(TEXT, b => {
  reader('clean', 'sanitize', `${b}-active.pdf`); reader('repair', 'repair-metadata', slice(b)); reader('unlock-form', 'unlock-forms', `${b}-formlocked.pdf`);
  reader('checksign', 'verify-signatures', `@r-sign-${b}-s`); reader('checksign-none', 'verify-signatures', slice(b));
  reader('open-lock', 'encrypt', `${b}-locked.pdf`, { mode: 'decrypt' }, { password: 'open-1234', original: slice(b) });
  reader('open-lock-wrong', 'encrypt', `${b}-locked.pdf`, { mode: 'decrypt' }, { password: 'not-this', refuse: true });
  each(['2b', 'ua1'], profile => reader(`validate-${profile}`, 'validate', slice(b), { profile }));
  reader('swap-words', 'edit-content', slice(b), { textReplacements: [b === 'azzam' ? { find: 'الجهاد', replace: 'العلم' } : { find: 'pattern', replace: 'design' }], wholeWordSearch: false }, { mayRefuse: 'unsupported' });
});
reader('merge', 'organize', 'azzam-s.pdf', { pages: [{ page: 1 }, { page: 2 }, { page: 1, sessionId: '$session:lyrics-s.pdf' }, { page: 3, sessionId: '$session:lyrics-s.pdf' }] });
reader('find', 'find-text', 'lyrics-s.pdf', { words: ['pattern'], useRegex: false, wholeWordSearch: true, customPadding: 2 });
reader('redact-words', 'redact', 'lyrics-s.pdf', { words: ['pattern'], convertPdfToImage: true, scrubHidden: true });
each(['delete', 'rotate-right', 'flip-horizontal', 'replace', 'link'], action => reader(`photo-${action}`, 'edit-image', 'newsci-s.pdf', { page: 1, rect: '$firstImage', action, ...(action === 'replace' ? { image: '$red.png' } : action === 'link' ? { url: 'https://example.com/baglib' } : {}) }));
each(['muaw', 'muhaddith'], b => reader('ocr', 'ocr', slice(b), { languages: 'ara+eng' }, { group: 'ocr' }));

if (new Set(jobs.map(job => job.id)).size !== jobs.length) throw new Error('two jobs share an id');
module.exports = { jobs };
if (require.main === module) { const n = {}; for (const j of jobs) n[j.group] = (n[j.group] || 0) + 1; console.log(jobs.length, n); }
