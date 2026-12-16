// Pure functions: turn store responses into a common list of offers. No browser APIs here.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
}

/** Steam search results HTML -> apps that are exactly 100% off with a final price of 0. */
export function parseSteamSearch(html) {
  const out = [];
  for (const [row] of html.matchAll(/<a\b[^>]*search_result_row[\s\S]*?<\/a>/g)) {
    const appid = row.match(/data-ds-appid="(\d+)"/)?.[1]; // bundles list several ids and are skipped
    const discount = row.match(/data-discount="(\d+)"/)?.[1];
    const final = row.match(/data-price-final="(\d+)"/)?.[1];
    if (!appid || discount !== '100' || final !== '0') continue;
    out.push({
      appid,
      title: decode(row.match(/<span class="title">([\s\S]*?)<\/span>/)?.[1] ?? `App ${appid}`).trim(),
      image: decode(row.match(/<img[^>]*src="(https:[^"]+)"/)?.[1] ?? ''),
      worth: decode(row.match(/discount_original_price">([^<]+)</)?.[1] ?? '').trim(),
    });
  }
  return out;
}

/** Steam appdetails -> the free licence for this promotion, or null if it is not really free. */
export function steamOffer(found, details) {
  const d = details?.[found.appid]?.data;
  if (!d || d.price_overview?.discount_percent !== 100) return null;
  const sub = (d.package_groups ?? []).flatMap((g) => g.subs ?? [])
    .find((s) => s.is_free_license === true && s.price_in_cents_with_discount === 0);
  if (!sub) return null;
  return {
    key: `steam:${found.appid}:${sub.packageid}`,
    store: 'steam', appid: Number(found.appid), subid: Number(sub.packageid),
    title: found.title, image: found.image, worth: found.worth,
    url: `https://store.steampowered.com/app/${found.appid}/`,
    kind: d.type === 'game' ? 'game' : 'addon',
    needs: d.fullgame?.name ?? '', baseId: Number(d.fullgame?.appid) || null,
    ends: null,
  };
}

const flat = (groups) => (groups ?? []).flatMap((g) => g.promotionalOffers ?? []);
const isFree = (o) => o.discountSetting?.discountPercentage === 0; // Epic stores the % you still pay

function epicSlug(e) {
  const options = [
    e.offerMappings?.find((m) => m.pageType === 'productHome')?.pageSlug,
    e.offerMappings?.[0]?.pageSlug,
    e.productSlug,
    e.catalogNs?.mappings?.[0]?.pageSlug,
    e.urlSlug,
  ];
  for (const raw of options) {
    const s = raw?.replace(/\/home$/, '');
    if (s && /^[\w-]+(\/[\w-]+)*$/.test(s)) return s; // also rejects the literal "[]" Epic uses for "none"
  }
  return null;
}

/**
 * What to do with an offer: 'found' (auto-claim it), 'manual' (alert only) or 'skipped' (leave it alone).
 * `owned` is the Steam library, or null if it could not be read. DLC needs proof that the base game is owned.
 */
export function decide(o, settings, owned) {
  if (o.kind === 'addon') {
    const skip = (note) => ({ status: 'skipped', note });
    if (!settings.dlc) return skip('DLC is turned off in Settings.');
    if (o.store !== 'steam') return skip("Claim Check can't see your Epic library. Claim this yourself if you own the game.");
    if (!owned?.signedIn) return skip("Couldn't read your Steam library. Sign in to Steam, then check again.");
    if (!o.baseId) return skip("Steam doesn't say which game this is for.");
    if (!owned.apps.has(o.baseId)) return skip(`You don't own ${o.needs || 'the base game'}.`);
  }
  return { status: settings[`${o.store}Auto`] ? 'found' : 'manual', note: '' };
}

/** Epic freeGamesPromotions -> { offers, nextStart (ms or null) } */
export function parseEpic(json, now = Date.now()) {
  const offers = [];
  let nextStart = null;
  for (const e of json?.data?.Catalog?.searchStore?.elements ?? []) {
    const promos = [...flat(e.promotions?.promotionalOffers), ...flat(e.promotions?.upcomingPromotionalOffers)].filter(isFree);
    for (const p of promos) {
      const t = Date.parse(p.startDate);
      if (t > now && (nextStart === null || t < nextStart)) nextStart = t;
    }
    const live = promos.find((p) => Date.parse(p.startDate) <= now && Date.parse(p.endDate) > now);
    const slug = epicSlug(e);
    if (!live || !slug) continue;
    const price = e.price?.totalPrice;
    const bundle = e.offerType === 'BUNDLE' || (e.categories ?? []).some((c) => c.path === 'bundles');
    const pick = (t) => e.keyImages?.find((i) => i.type === t)?.url;
    offers.push({
      key: `epic:${e.namespace}:${e.id}`,
      store: 'epic', title: e.title,
      image: pick('OfferImageWide') ?? pick('DieselStoreFrontWide') ?? pick('Thumbnail') ?? '',
      worth: price?.originalPrice > 0 ? price.fmtPrice?.originalPrice ?? '' : '',
      url: `https://store.epicgames.com/en-US/${bundle ? 'bundles' : 'p'}/${slug}`,
      kind: ['DLC', 'ADD_ON'].includes(e.offerType) ? 'addon' : 'game',
      needs: '', ends: Date.parse(live.endDate),
    });
  }
  return { offers, nextStart };
}
