// These functions are injected into store tabs that Claim Check opened itself.
// Each must be self-contained: Chrome copies its source into the page.

/** Steam: ask for the free licence, the same request the "Add to Account" button makes. */
export async function steamClaim(subid) {
  const sessionid = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/)?.[1];
  if (!sessionid) return { ok: false, reason: 'signin' };
  const r = await fetch(`/freelicense/addfreelicense/${subid}`, {
    method: 'POST', credentials: 'include',
    body: new URLSearchParams({ ajax: 'true', sessionid: decodeURIComponent(sessionid) }),
  });
  let detail = null;
  try { detail = (await r.json())?.purchaseresultdetail ?? null; } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, detail };
}

/**
 * Epic: look at one frame, report what it shows, and click at most one button.
 * `allow` is 'get', 'order' or 'none'. The final button ("Add to library" on free games,
 * "Place Order" on the older checkout) is only clicked when the price shown is zero.
 */
export function epicStep(allow) {
  const isTop = window === window.top;
  const inCheckout = /\/(purchase|checkout)/.test(location.pathname);
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    el.getBoundingClientRect().width > 20 && el.getBoundingClientRect().height > 10;
  const label = (el) => (el.innerText ?? '').replace(/\s+/g, ' ').trim();
  const text = document.body?.innerText ?? '';
  const out = { isTop, inCheckout, state: 'loading', clicked: false };
  const done = (state) => ({ ...out, state });

  const challenge = [...document.querySelectorAll('iframe')].some((f) =>
    /hcaptcha|arkoselabs|funcaptcha|challenges\.cloudflare|recaptcha/.test(f.src) && shown(f) &&
    f.getBoundingClientRect().height > 100);
  if (challenge || /^just a moment/i.test(document.title)) return done('captcha');
  if (/thanks for your order|thank you for your order|added to your library|now in your library/i.test(text)) return done('done');

  const buttons = [...document.querySelectorAll('button')].filter(shown);

  if (inCheckout) {
    if (/already own|already in your library/i.test(text)) return done('owned');
    const order = buttons.find((b) => /^(place order|add to library)$/i.test(label(b)));
    if (buttons.some((b) => /^i (accept|agree)$/i.test(label(b)))) return done('agreement');
    if (!order) return done('loading');
    const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
    const costs = (l) => /[1-9]/.test(l);
    if (/^add to library$/i.test(label(order))) {
      // Free checkout: says "This is free" and shows one price line, such as "THB 0.00". Every price must be zero.
      const prices = lines.filter((l) => /^(\p{Lu}{2,3}|\p{Sc})?\s?[\d.,\s]*\d\s?(\p{Lu}{2,3}|\p{Sc})?$/u.test(l) && /\p{Lu}{2}|\p{Sc}/u.test(l));
      if (prices.some(costs)) return done('costs');
      if (!prices.length || !/this is free/i.test(text)) return done('unpriced');
    } else {
      // Older checkout: the amount is on the "Total" line or one of the next two.
      const at = lines.findLastIndex((l) => /^(order )?total\b/i.test(l));
      const amount = at < 0 ? null : lines.slice(at, at + 3).find((l) => /\d/.test(l) || /\bfree\b/i.test(l));
      if (!amount) return done('unpriced');
      if (costs(amount)) return done('costs');
    }
    if (order.disabled || order.getAttribute('aria-disabled') === 'true') return done('waiting');
    if (allow === 'order') { order.click(); out.clicked = true; }
    return done('ready');
  }

  if (!isTop) return done('other');
  const nav = document.querySelector('egs-navigation');
  if (!nav) return done('loading');
  if (nav.getAttribute('isloggedin') !== 'true') return done('signin');
  // Epic sometimes shows a game's license before checkout. Reading and accepting it is the person's job,
  // but if it merely failed to load, pressing "Try again" is safe.
  const license = [...document.querySelectorAll('[role=dialog]')].find((d) => shown(d) && /license agreement/i.test(d.innerText));
  if (license) {
    const retry = [...license.querySelectorAll('button')].find((b) => /^try again$/i.test(label(b)));
    if (!retry) return done('agreement');
    if (allow !== 'none') retry.click();
    return done('loading');
  }
  const main = buttons.filter((b) => !b.closest('egs-navigation, nav, header'));
  const cta = main.find((b) => /^(get|in library|owned|buy now|requires base game|pre-purchase|unavailable)$/i.test(label(b)));
  if (!cta) return done(/mature content|date of birth|provide your age/i.test(text) ? 'agegate' : 'loading');
  const l = label(cta).toLowerCase();
  if (l === 'in library' || l === 'owned') return done('owned');
  if (l === 'requires base game') return done('needsbase');
  if (l !== 'get') return done('notfree');
  if (cta.disabled) return done('loading');
  if (allow === 'get') { cta.click(); out.clicked = true; }
  return done('get');
}
