import { useEffect, useState } from 'react';

let faces: Promise<string> | null = null;

/**
 * REV-19: a card is drawn in a closed frame that cannot reach the app's fonts, so Amiri is handed to it as data.
 * Only the Arabic part of the regular letter; without it the frame uses the Arabic font of the computer.
 */
async function readAmiri(): Promise<string> {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets ?? [])) {
    let rules: CSSRule[] = [];
    try { rules = Array.from(sheet.cssRules); } catch { continue; }
    for (const rule of rules) {
      const style = (rule as CSSFontFaceRule).style;
      if (rule.constructor?.name !== 'CSSFontFaceRule' || !style) continue;
      const family = style.getPropertyValue('font-family'), range = style.getPropertyValue('unicode-range');
      if (!/amiri/iu.test(family) || /fallback/iu.test(family) || /italic/iu.test(style.getPropertyValue('font-style'))) continue;
      if (!/^(|400|normal)$/u.test(style.getPropertyValue('font-weight')) || !/U\+0?6/iu.test(range)) continue;
      const url = /url\(["']?([^"')]+)["']?\)/u.exec(style.getPropertyValue('src'))?.[1];
      if (!url) continue;
      const blob = await (await fetch(new URL(url, sheet.href ?? document.baseURI).href)).blob();
      if (blob.size > 1_000_000) continue;
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      out.push(`@font-face { font-family: "BagLib Amiri"; src: url("${data.replace(/^data:[^;,]*/u, 'data:font/woff2')}") format("woff2"); unicode-range: ${range}; }`);
    }
  }
  return out.join('\n');
}

/** Null until it is known whether there is one, so that a card is not drawn twice. */
export function useCardFont(): string | null {
  const can = typeof document !== 'undefined' && typeof fetch === 'function' && typeof FileReader !== 'undefined' && Boolean(document.styleSheets?.length);
  const [css, setCss] = useState<string | null>(can ? null : '');
  useEffect(() => {
    if (!can) return;
    let alive = true;
    faces ??= readAmiri().catch(() => '');
    void faces.then(value => { if (alive) setCss(value); });
    return () => { alive = false; };
  }, [can]);
  return css;
}
