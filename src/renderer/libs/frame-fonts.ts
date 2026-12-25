/**
 * KEY-819: notes are written in the app's own type, Tajawal, with Amiri for Arabic quotations. The block editor is a page of
 * its own and has its own fonts, so the app's font rules are put in there; the files are the ones the app has loaded.
 */
export function lendFonts(frame: Window & typeof globalThis): void {
  try {
    const rules: string[] = [];
    for (const sheet of document.styleSheets) {
      let list: CSSRuleList;
      try { list = sheet.cssRules; } catch { continue; }
      const base = sheet.href ?? document.baseURI;
      for (const rule of list) {
        if (!(rule instanceof CSSFontFaceRule) || !/tajawal|amiri|reem/iu.test(rule.style.getPropertyValue('font-family'))) continue;
        rules.push(rule.cssText.replace(/url\((["']?)(?!data:)([^"')]+)\1\)/gu, (_, _quote, url: string) => `url("${new URL(url, base).href}")`));
      }
    }
    const root = getComputedStyle(document.documentElement), named = (name: string) => root.getPropertyValue(name).trim() || getComputedStyle(document.body).getPropertyValue(name).trim();
    const sans = named('--font-tajawal'), quote = named('--font-amiri');
    if (!rules.length || !sans) return;
    const sheet = new frame.CSSStyleSheet();
    sheet.replaceSync(`${rules.join('\n')}
      :root { --affine-font-family: ${sans}, 'Inter', 'Noto Naskh Arabic', 'Segoe UI', sans-serif; --affine-font-sans-family: var(--affine-font-family); ${quote ? `--baglib-quote-font: ${quote}, 'Noto Naskh Arabic', serif;` : ''} }`);
    frame.document.adoptedStyleSheets = [...frame.document.adoptedStyleSheets, sheet];
  } catch (error) { console.warn('[baglib/frame-fonts]', error); }
}
