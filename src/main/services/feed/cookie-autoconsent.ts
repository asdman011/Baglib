/**
 * Lightweight zero-dependency cookie consent auto-rejector for Feed WebContentsView & hidden fetches.
 * Priority: actively click "Reject All / Decline / Essential Only" on common CMPs, then dismiss overlays
 * and restore page scrolling so cookie modals never block reading.
 */
export const COOKIE_AUTOCONSENT_SCRIPT = `(() => {
  if (window.__baglibAutoconsentInstalled) return;
  window.__baglibAutoconsentInstalled = true;

  const REJECT_SELECTORS = [
    '#onetrust-reject-all-handler',
    '.onetrust-close-btn-handler',
    '#CybotCookiebotDialogBodyButtonDecline',
    '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
    '#didomi-notice-disagree-button',
    '.qc-cmp2-summary-buttons button[mode="secondary"]',
    'button[data-tracking="reject"]',
    '#truste-consent-required',
    '.cky-btn-reject',
    '.cmplz-deny',
    '.iubenda-cs-reject-btn',
    '[data-testid="reject-all-button"]',
    '[data-testid="cookie-policy-dialog-reject-button"]',
    'button[id*="reject" i]',
    'button[class*="reject" i]',
    'button[aria-label*="Reject all" i]',
    'button[aria-label*="Decline" i]',
    'button[title*="Reject" i]',
    'form[action*="consent.youtube.com"] button',
    'form[action*="consent.google.com"] button[jsname]',
  ];

  const HIDE_SELECTORS = [
    '#onetrust-consent-sdk',
    '#CybotCookiebotDialog',
    '#didomi-host',
    '.qc-cmp2-container',
    '.fc-consent-root',
    '#truste-consent-track',
    '.cky-consent-container',
    '.cmplz-cookiebanner',
    '.iubenda-cs-container',
    '[id*="sp_message_container"]',
  ];

  const REJECT_TEXT = /^(reject all|reject|decline all|decline|deny all|deny|necessary only|essential only|only essential cookies|only necessary|use necessary cookies only|refuse|refuse all|continue without accepting|save & exit|رفض الكل|رفض|الضرورية فقط|الأساسية فقط)$/iu;

  const CONTAINER_HINT = /(cookie|consent|gdpr|privacy|cmp|onetrust|didomi|cookiebot|qc-cmp|sp_message)/iu;

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 4 && rect.height > 4;
  }

  let observer = null;

  function runPass() {
    let clicked = false;

    for (const sel of REJECT_SELECTORS) {
      const btn = document.querySelector(sel);
      if (btn && isVisible(btn)) {
        try { btn.click(); clicked = true; break; } catch {}
      }
    }

    if (!clicked) {
      const buttons = document.querySelectorAll('button, [role="button"], a[role="button"]');
      for (const btn of buttons) {
        if (!isVisible(btn)) continue;
        const text = (btn.textContent || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (!REJECT_TEXT.test(text)) continue;
        const container = btn.closest('div, section, aside, dialog, [role="dialog"]');
        const hint = container ? (container.id + ' ' + (container.className || '') + ' ' + (container.getAttribute('aria-label') || '')) : '';
        if (CONTAINER_HINT.test(hint) || btn.closest('[role="dialog"]')) {
          try { btn.click(); clicked = true; break; } catch {}
        }
      }
    }

    // Also probe same-origin iframes (Sourcepoint/CMP frames)
    for (const frame of document.querySelectorAll('iframe')) {
      try {
        const fdoc = frame.contentDocument;
        if (!fdoc) continue;
        for (const btn of fdoc.querySelectorAll('button, [role="button"]')) {
          const text = (btn.textContent || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
          if (REJECT_TEXT.test(text) && isVisible(btn)) {
            btn.click();
            clicked = true;
            break;
          }
        }
      } catch {}
    }

    // Dismiss leftover stubborn overlay wrappers, unlock scroll, and stop observing once handled
    if (clicked) {
      try { observer?.disconnect(); } catch {}
      setTimeout(() => {
        for (const sel of HIDE_SELECTORS) {
          for (const node of document.querySelectorAll(sel)) {
            if (isVisible(node)) node.style.setProperty('display', 'none', 'important');
          }
        }
        if (document.documentElement) document.documentElement.style.setProperty('overflow', 'auto', 'important');
        if (document.body) document.body.style.setProperty('overflow', 'auto', 'important');
      }, 250);
    }
  }

  runPass();
  setTimeout(runPass, 600);
  setTimeout(runPass, 1800);

  let timer = 0;
  observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      runPass();
    }, 350);
  });
  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => observer?.disconnect(), 6000);
  }
})();`;
