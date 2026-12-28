// A short mark of a page and everything it shows. A picture is out of date when the mark of its page has changed.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
exports.stamp = (dir, file) => {
  const text = fs.readFileSync(path.join(dir, file), 'utf8'), h = crypto.createHash('sha1').update(text.replace(/\r\n/g, '\n'));
  for (const s of new Set(text.match(/shots\/[\w.-]+/g) ?? [])) if (fs.existsSync(path.join(dir, s))) h.update(fs.readFileSync(path.join(dir, s)));
  for (const m of text.matchAll(/<dc-import name="([\w-]+)"/g)) h.update(fs.readFileSync(path.join(dir, m[1] + '.dc.html'), 'utf8').replace(/\r\n/g, '\n'));
  return h.digest('hex').slice(0, 12);
};
/** A page that holds only the note of a "now" page: its words are in the outline, so it gets no picture. */
exports.isNote = (name, boards) => /-note$/.test(name) && !!boards[name.replace(/-note$/, '-now') + '.dc.html'];
