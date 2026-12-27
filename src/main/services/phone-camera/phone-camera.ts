import type { PhoneCameraStart } from '../../../shared/document-scan';
import { encodeQr, qrSvgPath } from '../../../shared/qr-code';
import { lanAddresses } from './home-network';
import { CameraLink, type CameraLinkDeps } from './camera-link';
import { cameraPage } from './camera-page';
import { homeCertificate } from './certificate';
import type { PhoneLanguage } from './phone-language';

/** The one phone camera of the app: opening it for something else closes the last one (KEY-787, KEY-854). */
let open: { link: CameraLink; owner: string; answer: Extract<PhoneCameraStart, { ok: true }>; lang: PhoneLanguage } | null = null;

export async function startPhoneCamera(owner: string, mode: 'pages' | 'covers', certificates: string, deps: Omit<CameraLinkDeps, 'page'>, wanted: string | undefined, lang: PhoneLanguage): Promise<PhoneCameraStart> {
  const addresses = lanAddresses();
  // Only a live check may keep it on this computer (no question from the firewall, nothing on the network).
  const alone = process.env.BAGLIB_PHONE_LINK_HOST === '127.0.0.1';
  const host = alone ? '127.0.0.1' : wanted && addresses.some(item => item.address === wanted) ? wanted : addresses[0]?.address;
  if (!host) return { ok: false, reason: 'no-network', addresses };
  // The code is shown again: the phone that is connected stays connected.
  if (open?.owner === owner && open.link.url && open.answer.address === host) {
    if (open.lang !== lang) { open.lang = lang; open.link.push(); }
    return { ...open.answer, addresses };
  }
  await stopPhoneCamera();
  const speaks = (): PhoneLanguage => open?.link === link ? open.lang : lang;
  const link: CameraLink = new CameraLink({
    ...deps,
    // The phone speaks BagLib's language, also when that is changed while its page is open.
    state: () => ({ ...deps.state(), lang: speaks() }),
    page: (which, nonce, _phone, urls) => cameraPage(which, { nonce, lang: speaks(), mode, ...urls }),
    onStopped: () => { if (open?.link === link) open = null; deps.onStopped?.(); },
  }, alone ? { doors: { plain: 0, secure: 0 } } : {});
  try {
    const url = await link.start(host, homeCertificate(certificates, host)), code = encodeQr(url);
    const answer = { ok: true as const, url, address: host, addresses, qr: { path: qrSvgPath(code), size: code.size + 8 } };
    open = { link, owner, answer, lang };
    if (alone) console.log('[phone-camera]', url, link.cameraUrl);
    return answer;
  } catch (error) {
    console.warn('[phone-camera] not started:', error);
    return { ok: false, reason: 'start-failed', addresses };
  }
}

/** Without an owner, whoever opened it. */
export async function stopPhoneCamera(owner?: string): Promise<void> {
  if (!open || owner && open.owner !== owner) return;
  const { link } = open;
  open = null;
  await link.stop();
}
