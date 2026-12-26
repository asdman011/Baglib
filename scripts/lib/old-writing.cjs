// Puts a document of the removed Notes Editor (KEY-837) into the profile of a live check, as an older BagLib left it: nothing in
// the app writes one any more. Call it in the main process once the app has made its database.
const path = require('node:path'), Database = require('better-sqlite3');
const words = text => ({ '$blocksuite:internal:text$': true, delta: text ? [{ insert: text }] : [] });
const paragraph = (id, text) => ({ type: 'block', id, flavour: 'affine:paragraph', version: 1, props: { type: 'text', text: words(text) }, children: [] });
const snapshot = ({ id, title, blocks = [], elements = {} }) => JSON.stringify({ type: 'page', meta: { id, title, createDate: 1, tags: [] }, blocks: { type: 'block', id: `${id}-page`, flavour: 'affine:page', version: 2, props: { title: words(title) }, children: [
  { type: 'block', id: `${id}-surface`, flavour: 'affine:surface', version: 5, props: { elements }, children: [] },
  { type: 'block', id: `${id}-note`, flavour: 'affine:note', version: 1, props: { xywh: '[0,0,800,95]', background: '--affine-note-background-white', index: 'a0', lockedBySelf: false, hidden: false, displayMode: 'both' }, children: blocks.length ? blocks : [paragraph(`${id}-empty`, '')] },
] } });
/** `documents`: [{ id, title, blocks, elements }], one for each chapter. */
exports.seedManuscript = (userData, { id, title, kind = 'research', documents, deleted = false }) => {
  const db = new Database(path.join(userData, 'data', 'baglib.db'));
  try {
    db.pragma('busy_timeout = 5000');
    const now = new Date().toISOString(), gone = deleted ? now : null;
    db.transaction(() => {
      db.prepare('INSERT INTO manuscript(id,title,kind,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?)').run(id, title, kind, now, now, gone);
      documents.forEach((document, at) => {
        const text = (document.blocks ?? []).flatMap(block => block.props.text?.delta?.map(part => part.insert) ?? []).join('\n');
        db.prepare('INSERT INTO manuscript_document(id,manuscript_id,title,position,snapshot,plain_text,updated_at,deleted_at) VALUES(?,?,?,?,?,?,?,?)').run(document.id, id, document.title, at, snapshot(document), text, now, gone);
      });
    })();
  } finally { db.close(); }
};
exports.paragraph = paragraph;
