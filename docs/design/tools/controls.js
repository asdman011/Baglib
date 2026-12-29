// Run this in the window whose picture you take (webContents.executeJavaScript of this file). It gives every control that can be
// seen, with its place, in the form that docs/design/pages/<key>.json needs. Then fill in "to" or "say" for each one.
(() => {
  const name = e => (e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.getAttribute('placeholder') || e.innerText || e.title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const list = [...document.querySelectorAll('button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=switch],[role=slider],[contenteditable=true]')].map(e => {
    const r = e.getBoundingClientRect(), x = Math.max(0, r.x), y = Math.max(0, r.y), w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
    if (w < 4 || h < 4 || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null;
    const top = document.elementFromPoint(x + w / 2, y + h / 2); if (!top || !(e.contains(top) || top.contains(e))) return null; // covered by something else
    return { at: [x, y, w, h].map(Math.round), name: name(e) };
  }).filter(Boolean);
  return JSON.stringify({ window: [innerWidth, innerHeight], links: list });
})();
