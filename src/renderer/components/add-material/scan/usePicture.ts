import { useEffect, useState } from 'react';

/** A picture of a page as an address for <img>, read again when the page was made again and let go when it leaves the screen. */
export function usePicture(scan: string, page: string | null, which: 'photo' | 'thumb', version: number | string): string | null {
  const [picture, setPicture] = useState<{ key: string; url: string } | null>(null);
  const key = `${scan} ${page} ${which} ${version}`;
  useEffect(() => {
    if (!page) return;
    let alive = true, url = '';
    window.electronAPI.documentScan.picture(scan, page, which).then(bytes => { if (!alive) return; url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })); setPicture({ key, url }); }, () => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [key, page, scan, which]);
  return page && picture?.key === key ? picture.url : null;
}
