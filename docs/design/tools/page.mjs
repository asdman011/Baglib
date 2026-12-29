// Interactive pages for screens that no design shows yet. Used by design.mjs page; the words and links are in docs/design/pages/<key>.json.
import fs from 'node:fs'; import path from 'node:path';
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\{\{/g, '{ {'), FONT = "'Segoe UI', Tahoma, system-ui, sans-serif";
const shell = ({ title, lang, w, h, css = '', body, vals = '{}' }) => `<!doctype html>
<html lang="${lang}"${lang === 'ar' ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
a{color:#1d5c43}a:hover{color:#123c2c}
${css}
</style>
</helmet>
<div${lang === 'ar' ? ' dir="rtl"' : ''} style="position: relative; width: ${w}px; height: ${h}px; box-sizing: border-box; overflow: hidden; font-family: ${FONT}">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
state = { open: '' };
renderVals() {
const at = this.state.open;
return ${vals};
}
}
</script>
</body>
</html>
`;
const CSS = `.h{position:absolute;display:block;box-sizing:border-box;border:0;padding:0;margin:0;border-radius:8px;background:transparent;cursor:pointer}
.h:hover,.h:focus-visible{outline:3px solid #e07a1f;outline-offset:1px;background:rgba(224,122,31,.18)}`;
function pictureBoard({ title, src, w, h, lang, links, scale }) {
  const shut = lang === 'ar' ? 'إغلاق' : 'Close', words = []; let out = '';
  [...links].sort((a, b) => b.at[2] * b.at[3] - a.at[2] * a.at[3]).forEach((k, i) => {
    const [x, y, kw, kh] = k.at.map(v => Math.round(v * scale)), pos = `left: ${x}px; top: ${y}px; width: ${kw}px; height: ${kh}px`, label = esc(k.name);
    if (k.href) { out += `<a class="h" href="${esc(k.href)}" aria-label="${label}" title="${label}" style="${pos}"></a>\n`; return; }
    out += `<button type="button" class="h" onClick="{{ o${i} }}" aria-label="${label}" title="${label}" style="${pos}"></button>\n`;
    const left = Math.max(12, Math.min(w - 372, x + kw / 2 - 180)), top = y + kh + 170 < h ? y + kh + 10 : Math.max(12, y - 160);
    words.push([i, `<sc-if value="{{ s${i} }}" hint-placeholder-val="{{ false }}"><div style="position: absolute; left: ${Math.round(left)}px; top: ${Math.round(top)}px; width: ${Math.min(360, w - 24)}px; box-sizing: border-box; padding: 14px 16px; border-radius: 12px; background: #1b1b1a; color: #ffffff; font-size: 15px; line-height: 1.45; z-index: 5"><div style="font-weight: 700; margin-bottom: 4px">${label}</div><div>${esc(k.say)}</div><button type="button" onClick="{{ shut }}" style="margin-top: 10px; border: 1px solid #6b6b67; border-radius: 8px; background: transparent; color: #ffffff; font: inherit; padding: 4px 12px; cursor: pointer">${shut}</button></div></sc-if>\n`]);
  });
  const vals = '{ shut: () => this.setState({ open: "" })' + words.map(([i]) => `, o${i}: () => this.setState({ open: "${i}" }), s${i}: at === "${i}"`).join('') + ' }';
  return shell({ title, lang, w, h, css: CSS, vals, body: `<img src="${esc(src)}" alt="${esc(title)}, a real picture of the app" style="display: block; width: ${w}px; height: ${h}px">\n${out}${words.map(x => x[1]).join('')}` });
}
const PART = 'new-screens', PART_NAME = 'New screens';

/** Writes the pages of docs/design/pages/<key>.json into the design. Gives back what is wrong; when anything is, nothing is written. */
export async function writePages({ key, dir, spec, designs, base, sharp }) {
  const wrong = [], c = JSON.parse(fs.readFileSync(path.join(dir, 'canvas.json'), 'utf8')), mine = new Set(spec.map(s => s.id)), boardOf = id => [`${id}-now`, id].find(n => mine.has(id) || c.boards[n + '.dc.html']);
  const linkTo = (to, lang) => {
    if (/^https:\/\//.test(to)) return to; const d = designs.find(d => d.key === to); if (d) return d.url;
    const own = boardOf(to.replace(/^ar-/, '').replace(/-now$/, '')); if (own) { const ar = `ar-${own}`; return `${lang === 'ar' && (mine.has(to) || c.boards[ar + '.dc.html']) ? ar : own}.dc.html`; }
    for (const d of designs) { const f = path.join(dir, '..', d.key, 'canvas.json'); if (d.key === key || !fs.existsSync(f)) continue; const b = JSON.parse(fs.readFileSync(f, 'utf8')).boards; const n = [`${to}-now`, to].find(n => b[n + '.dc.html']); if (n) return `${d.url}#artboard-${n}`; }
    return null;
  };
  const jobs = [];
  for (const s of spec) {
    const like = Object.keys(c.boards).find(n => /-now\.dc\.html$/.test(n) && !n.startsWith('ar-'))?.split('-')[0] ?? key;
    if (!new RegExp(`^${like}-[a-z0-9-]+$`).test(s.id ?? '')) wrong.push(`"${s.id}": the identifier begins with ${like}- like the others of this design, and has small letters, digits and - only`);
    else if (c.boards[`${s.id}-now.dc.html`] && c.boards[`${s.id}-now.dc.html`].page !== PART) wrong.push(`${s.id}: this identifier belongs to another screen already; to show a change there, use "picture"`);
    for (const f of ['name', 'does', 'task']) if (!s[f]) wrong.push(`${s.id}: "${f}" is missing`);
    for (const lang of ['en', 'ar']) {
      const v = s[lang]; if (!v?.picture) { wrong.push(`${s.id}: no ${lang === 'ar' ? 'Arabic' : 'English'} picture`); continue; }
      const kept = path.join(dir, 'shots', `${s.id}-${lang}.webp`), from = path.resolve(base, v.picture), file = fs.existsSync(from) ? from : fs.existsSync(kept) ? kept : null; if (!file) { wrong.push(`${s.id}: the ${lang} picture is not there: ${v.picture}`); continue; }
      if (!v.links?.length) wrong.push(`${s.id}: the ${lang} picture has no links; docs/design/tools/controls.js gives them`);
      const links = (v.links ?? []).map(k => { if (!k.to && !k.say) wrong.push(`${s.id} (${lang}): "${k.name}" says neither where it goes ("to") nor what it does ("say")`); const href = k.to ? linkTo(k.to, lang) : undefined; if (k.to && !href) wrong.push(`${s.id} (${lang}): "${k.name}" goes to "${k.to}", and no design has that page`); return { ...k, href }; });
      if (links.length && !links.some(k => k.href)) wrong.push(`${s.id} (${lang}): no control leads to another screen; at least the way back does`);
      jobs.push({ s, lang, file, kept, links, size: v.window });
    }
  }
  if (wrong.length) return wrong;
  fs.mkdirSync(path.join(dir, 'shots'), { recursive: true }); const at = {};
  for (const j of jobs) {
    const data = fs.readFileSync(j.file), m = await sharp(data).metadata(); if (j.file !== j.kept) fs.writeFileSync(j.kept, await sharp(data).webp({ quality: 82 }).toBuffer());
    const w = j.size?.[0] ?? m.width, h = Math.round(m.height * w / m.width), name = `${j.lang === 'ar' ? 'ar-' : ''}${j.s.id}-now`;
    fs.writeFileSync(path.join(dir, name + '.dc.html'), pictureBoard({ title: `Now: ${j.s.name}`, src: `shots/${j.s.id}-${j.lang}.webp`, w, h, lang: j.lang, links: j.links, scale: 1 })); at[name] = { w, h, s: j.s };
  }
  // Its place on the canvas: a page of its own, one row for each screen, English and then Arabic.
  for (const [n, b] of Object.entries(c.boards)) if (b.page === PART) delete c.boards[n]; for (const [n, b] of Object.entries(c.notes)) if (b.page === PART) delete c.notes[n]; c.order = c.order.filter(n => c.boards[n]);
  if (!c.pages.some(p => p.id === PART)) c.pages.push({ id: PART, name: PART_NAME }); let y = 0;
  for (const s of spec) { let x = 0, tall = 0; c.notes[`new-${s.id}`] = { x: 0, y, w: 240, text: `${s.name}: ${s.does}`, kind: 'title1', maxW: 2900, page: PART };
    for (const n of [`${s.id}-now`, `ar-${s.id}-now`]) { const b = at[n]; c.boards[n + '.dc.html'] = { x, y: y + 250, w: b.w, h: b.h, title: `Now: ${s.name}`, page: PART, is_interactive: true }; c.order.push(n + '.dc.html'); x += b.w + 80; tall = Math.max(tall, b.h); } y += 250 + tall + 170; }
  fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(c)); return [];
}
