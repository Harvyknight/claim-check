import { parseSteamSearch, steamOffer, parseEpic, decide } from './core.js';
import { steamClaim, epicStep } from './pages.js';
import { versionOnDisk, latest, folderReady, install } from './updater.js';

const STEAM = 'https://store.steampowered.com';
const EPIC_FEED = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions';
const HOUR = 3600e3;
const POLL = 1500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- storage ----------
function guessCountry() {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Bangkok') return 'TH';
  return /-([A-Z]{2})$/.exec(navigator.language)?.[1] ?? 'US';
}
const DEFAULTS = { epicAuto: false, steamAuto: false, dlc: true, onOpen: true, hours: 6, country: guessCountry() };

async function load() {
  const s = await chrome.storage.local.get(['settings', 'items', 'meta']);
  return { settings: { ...DEFAULTS, ...s.settings }, items: s.items ?? {}, meta: s.meta ?? {} };
}
// Every write goes through one queue so a check and a click can't overwrite each other.
let queue = Promise.resolve();
function update(fn) {
  const run = queue.then(async () => {
    const s = await load();
    fn(s);
    await chrome.storage.local.set(s);
    await badge(s);
    return s;
  });
  queue = run.catch(() => {});
  return run;
}
const setItem = (key, patch) => update((s) => { if (s.items[key]) Object.assign(s.items[key], patch); });

function badge({ items }) {
  const n = Object.values(items).filter((i) => ['action', 'signin', 'manual'].includes(i.status)).length;
  chrome.action.setBadgeBackgroundColor({ color: '#b42318' });
  return chrome.action.setBadgeText({ text: n ? String(n) : '' });
}
function notify(id, title, message) {
  return chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/128.png', title, message });
}

// ---------- finding offers ----------
async function getJson(url) {
  const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
  if (!r.ok) throw new Error(`The store answered with error ${r.status}`);
  return r.json();
}
async function steamOwned() {
  const u = await getJson(`${STEAM}/dynamicstore/userdata/?t=${Date.now()}`);
  const apps = new Set(u.rgOwnedApps), subs = new Set(u.rgOwnedPackages);
  return { apps, signedIn: apps.size + subs.size > 0, has: (i) => apps.has(i.appid) || subs.has(i.subid) };
}
async function findSteam() {
  const r = await getJson(`${STEAM}/search/results/?query&maxprice=free&specials=1&infinite=1&count=50`);
  if (typeof r.results_html !== 'string') throw new Error('The Steam search page has changed');
  const offers = [];
  for (const f of parseSteamSearch(r.results_html).slice(0, 25)) {
    const o = steamOffer(f, await getJson(`${STEAM}/api/appdetails?appids=${f.appid}`));
    if (o) offers.push(o);
    await sleep(300);
  }
  return offers;
}
async function findEpic(country) {
  const q = new URLSearchParams({ locale: 'en-US', country, allowCountries: country });
  const json = await getJson(`${EPIC_FEED}?${q}`);
  if (!json?.data?.Catalog) throw new Error("Epic's free games list has changed");
  return parseEpic(json);
}

// ---------- claiming ----------
async function openTab(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    if ((await chrome.tabs.get(tab.id)).status === 'complete') break;
  }
  return tab.id;
}
const closeTab = (id) => chrome.tabs.remove(id).catch(() => {});
const tabAlive = (id) => chrome.tabs.get(id).then(() => true, () => false);

async function claimSteam(item) {
  let owned = await steamOwned();
  if (!owned.signedIn) return { status: 'signin', note: 'Sign in to Steam in this browser, then check again.' };
  if (owned.has(item)) return { status: 'owned' };
  if (item.kind === 'addon') { // look again right before claiming, with the library just read
    const d = decide(item, { ...(await load()).settings, dlc: true }, owned);
    if (d.status === 'skipped') return d;
  }
  const tabId = await openTab(item.url);
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: steamClaim, args: [item.subid] });
  if (result.detail === 24) {
    await closeTab(tabId);
    return { status: 'skipped', note: `You don't own ${item.needs || 'the base game'}.` };
  }
  // Trust the library, not the reply.
  for (let i = 0; i < 4; i++) {
    await sleep(1500);
    owned = await steamOwned();
    if (owned.has(item)) { await closeTab(tabId); return { status: 'claimed' }; }
  }
  return { status: 'action', tabId, note: `Steam didn't add it${result.detail ? ` (code ${result.detail})` : ''}. Finish it in the open tab.` };
}

const EPIC_STOPS = {
  captcha: 'Epic wants a human check. Solve it in the open tab, then finish the order.',
  agreement: 'Epic is asking you to accept terms. Read them in the open tab.',
  agegate: 'Epic is asking for your age. Answer it in the open tab, then try again.',
  needsbase: 'You need to own the base game first.',
  notfree: "The store page isn't offering it for free. Nothing was ordered.",
  costs: 'The checkout price was not zero, so nothing was ordered.',
  unpriced: "Couldn't confirm the price was zero, so nothing was ordered. Check it in the open tab.",
};

async function claimEpic(item) {
  const tabId = await openTab(item.url);
  const stop = (note, status = 'action') => ({ status, note, tabId });
  let stage = 'get', deadline = Date.now() + 45e3, last = '', repeats = 0;
  while (Date.now() < deadline) {
    if (!(await tabAlive(tabId))) return { status: 'action', note: 'The tab was closed before it finished.' };
    const frames = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, func: epicStep, args: [stage],
    }).then((r) => r.map((f) => f.result).filter(Boolean), () => []); // throws while the page is navigating

    const top = frames.find((f) => f.isTop);
    const checkout = frames.find((f) => f.inCheckout);
    const seen = [frames.find((f) => f.state === 'done'), frames.find((f) => f.state === 'captcha'), checkout, top].find(Boolean);
    const state = seen?.state ?? 'loading';
    repeats = state === last ? repeats + 1 : 0;
    last = state;

    if (state === 'done') { await closeTab(tabId); return { status: 'claimed' }; }
    if (state === 'owned') { await closeTab(tabId); return { status: stage === 'none' ? 'claimed' : 'owned' }; }
    // Pages flash through half-loaded states, so a stop must hold for a few polls.
    if (state === 'signin' && repeats >= 3) {
      await closeTab(tabId);
      return { status: 'signin', note: 'Sign in to Epic in this browser, then check again.' };
    }
    if (EPIC_STOPS[state] && repeats >= 2) return stop(EPIC_STOPS[state]);
    if (seen?.clicked) {
      stage = stage === 'get' ? 'order' : 'none'; // each button is pressed once, ever
      deadline = Date.now() + 60e3;
    }
    await sleep(POLL);
  }
  if (stage === 'none') {
    // Ordered, but no thank-you message seen: look at the product page again.
    await chrome.tabs.update(tabId, { url: item.url });
    for (let i = 0; i < 10; i++) {
      await sleep(2000);
      const r = await chrome.scripting.executeScript({ target: { tabId }, func: epicStep, args: ['none'] }).catch(() => []);
      if (r[0]?.result?.state === 'owned') { await closeTab(tabId); return { status: 'claimed' }; }
    }
  }
  return stop('Epic took too long or the page has changed. Finish it in the open tab.');
}

const working = new Set();
async function claim(key) {
  if (working.has(key)) return;
  await queue;
  const item = (await load()).items[key];
  if (!item) return;
  working.add(key);
  try {
    if (item.tabId) await closeTab(item.tabId);
    await setItem(key, { status: 'claiming', note: '', tabId: null });
    let result;
    try { result = await (item.store === 'steam' ? claimSteam : claimEpic)(item); }
    catch (e) { result = { status: 'action', note: `Something went wrong: ${e.message}` }; }
    await setItem(key, { tabId: null, note: '', ...result, at: Date.now() });
    if (result.status === 'claimed') notify(key, 'Added to your library', item.title);
    else if (result.status === 'action') notify(key, `Needs you: ${item.title}`, result.note);
    else if (result.status === 'signin' && item.status !== 'signin') notify(key, `Sign in to claim ${item.title}`, result.note);
  } finally { working.delete(key); }
}

// ---------- updates ----------
async function selfUpdate() {
  let error = null;
  if (working.size) return { error: 'Claim Check is busy claiming. Try again in a minute' };
  try {
    const release = await latest();
    const folder = release && await folderReady();
    if (folder) await install(folder, release);
    // Without folder permission the popup offers the update instead.
    await update((s) => { s.meta.update = release && !folder ? release.version : null; });
    if (release && !folder) error = `Version ${release.version} is ready, but Claim Check can't change its folder yet`;
  } catch (e) { error = e.message; }
  // New files in the folder, whoever put them there: give a manual copy time to finish, then load them.
  if (await versionOnDisk().catch(() => null).then((v) => v && v !== chrome.runtime.getManifest().version)) {
    await sleep(4000);
    if (!working.size) { chrome.runtime.reload(); return { reloading: true }; }
  }
  return { error };
}

// ---------- the check ----------
let checking = null;
const check = (manual = false) => (checking ??= doCheck(manual).finally(() => { checking = null; }));

async function doCheck(manual) {
  await queue;
  if (await selfUpdate().then((r) => r.reloading)) return;
  const { settings } = await update((s) => { s.meta.checking = true; });
  const errors = {};
  const guard = (store, p) => p.catch((e) => { errors[store] = e.message; return null; });
  const [steam, epic, owned] = await Promise.all([
    guard('steam', findSteam()), guard('epic', findEpic(settings.country)), steamOwned().catch(() => null),
  ]);

  const alerts = new Set();
  const state = await update((s) => {
    const live = new Set();
    for (const o of [...(steam ?? []), ...(epic?.offers ?? [])]) {
      live.add(o.key);
      const old = s.items[o.key];
      s.items[o.key] = { status: 'found', note: '', at: Date.now(), ...old, ...o };
      const it = s.items[o.key];
      if (o.store === 'steam' && owned?.has(o) && !working.has(o.key)) {
        if (!['claimed', 'owned'].includes(it.status)) { it.status = old ? 'claimed' : 'owned'; it.note = ''; it.at = Date.now(); }
      }
      // Decided afresh each time, so DLC becomes claimable once its game is in the library.
      if (['found', 'manual', 'skipped'].includes(it.status)) {
        const was = it.status;
        Object.assign(it, decide(o, settings, owned));
        if (it.status === 'manual' && (!old || was === 'skipped')) alerts.add(o.key);
      }
    }
    // Forget offers that have ended, but keep what was claimed as history.
    for (const [k, it] of Object.entries(s.items)) {
      const answered = it.store === 'steam' ? steam : epic;
      if (answered && !live.has(k) && it.status !== 'claimed' && !working.has(k)) delete s.items[k];
      else it.live = answered ? live.has(k) : it.live;
    }
    s.meta = { ...s.meta, checkedAt: Date.now(), errors, nextEpic: epic ? epic.nextStart : s.meta.nextEpic ?? null, checking: false,
      retries: steam && epic ? 0 : (s.meta.retries ?? 0) + 1 };
  });
  await schedule(state);

  for (const it of Object.values(state.items)) {
    if (!it.live) continue;
    if (alerts.has(it.key)) notify(it.key, `Free right now: ${it.title}`, 'Click to open the store page and claim it.');
    const retrySignin = it.status === 'signin' && (manual || Date.now() - it.at > 6 * HOUR);
    if (it.status === 'found' || (retrySignin && decide(it, settings, owned).status === 'found')) await claim(it.key); // one at a time
  }
}

async function schedule({ settings, meta }) {
  // The internet is often not up yet when the browser opens with Windows, so try again shortly.
  if (meta.retries > 0 && meta.retries <= 3) await chrome.alarms.create('retry', { delayInMinutes: 1 });
  await chrome.alarms.create('regular', { periodInMinutes: settings.hours * 60 });
  await chrome.alarms.clear('epic-drop');
  // Check a few minutes after Epic's next free game unlocks.
  if (meta.nextEpic > Date.now()) await chrome.alarms.create('epic-drop', { when: meta.nextEpic + 3 * 60e3 });
}

// ---------- events ----------
async function show(key) {
  await queue;
  const it = (await load()).items[key];
  if (!it) return;
  if (it.tabId && await tabAlive(it.tabId)) {
    const t = await chrome.tabs.update(it.tabId, { active: true });
    await chrome.windows.update(t.windowId, { focused: true });
  } else await chrome.tabs.create({ url: it.url });
}
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: 'welcome.html' });
  if (reason !== 'chrome_update') check();
});
async function browserOpened() {
  if ((await load()).settings.onOpen) await check(true);
}
chrome.runtime.onStartup.addListener(browserOpened);
// Chrome can stay alive with no windows, and then opening one is not a "startup".
chrome.windows.onCreated.addListener(async (w) => {
  if (w.incognito || w.type !== 'normal') return;
  if ((await chrome.windows.getAll({ windowTypes: ['normal'] })).length > 1) return;
  if (Date.now() - ((await load()).meta.checkedAt ?? 0) > 2 * 60e3) await browserOpened();
});
chrome.alarms.onAlarm.addListener(() => check());
chrome.notifications.onClicked.addListener((id) => { chrome.notifications.clear(id); show(id); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  (async () => {
    if (m.type === 'check') await check(true);
    if (m.type === 'claim') await claim(m.key);
    if (m.type === 'show') await show(m.key);
    if (m.type === 'done') await setItem(m.key, { status: 'claimed', note: '', at: Date.now(), tabId: null });
    if (m.type === 'update') return reply(await selfUpdate());
    if (m.type === 'defaults') return reply(DEFAULTS);
    if (m.type === 'settings') {
      await update((s) => { s.settings = { ...s.settings, ...m.patch }; });
      if (checking) await checking.catch(() => {}); // it started with the old settings
      await check();
    }
    reply(true);
  })();
  return true;
});
// Runs whenever this worker wakes. If the browser closed mid-claim, put those items back in line;
// Epic shows "In Library" if it went through. Session storage is empty only after a browser restart,
// when old tab ids mean nothing, or worse, belong to another tab.
queue = chrome.storage.session.get('running').then(async ({ running }) => {
  const s = await load();
  s.meta.checking = false;
  for (const it of Object.values(s.items)) {
    if (it.status === 'claiming') it.status = 'found';
    if (!running) it.tabId = null;
  }
  await chrome.storage.local.set(s);
  await chrome.storage.session.set({ running: true });
}).catch(() => {});
