import { send, defaults, mountSettings } from './settings.js';
import { REPO, folderReady } from './updater.js';
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const when = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const STATUS = {
  found: ['Waiting to be claimed', ''], claiming: ['Claiming now…', ''],
  claimed: ['Added to your library', 'ok'], owned: ['Already in your library', 'ok'],
  action: ['Needs you', 'warn'], signin: ['Sign in needed', 'warn'],
  manual: ['Ready for you to claim', 'warn'], skipped: ['Skipped', ''],
};
const ORDER = ['claiming', 'action', 'signin', 'manual', 'found', 'skipped', 'claimed', 'owned'];

function offer(it, settings) {
  const t = el('article', 'offer');
  const art = el('div', 'art');
  if (/^https:/.test(it.image)) art.style.backgroundImage = `url(${JSON.stringify(it.image)})`;
  const body = el('div', 'body');
  const store = it.store === 'steam' ? 'Steam' : 'Epic';
  const facts = [store, it.kind === 'addon' && 'DLC', it.worth && `was ${it.worth}`, it.ends && `until ${when(it.ends)}`].filter(Boolean);
  const [label, tone] = STATUS[it.status];
  body.append(el('h2', '', it.title), el('p', 'facts', facts.join(', ')), el('p', `status ${tone}`, label));
  if (it.note) body.append(el('p', 'note', it.note));

  const actions = el('div', 'actions');
  const add = (text, msg, main) => { const b = el('button', main ? 'main' : '', text); b.onclick = () => { b.disabled = true; send(msg); if (msg.type !== 'show') return; }; actions.append(b); };
  const canClaim = settings[`${it.store}Auto`];
  if (!['claimed', 'owned', 'claiming'].includes(it.status)) {
    add(it.tabId ? 'Go to tab' : `Open on ${store}`, { type: 'show', key: it.key }, it.status === 'action' || (!canClaim && it.status !== 'skipped'));
    if (canClaim && it.status !== 'skipped') add(it.status === 'action' ? 'Try again' : 'Claim', { type: 'claim', key: it.key }, it.status !== 'action');
    if (it.status === 'action' || (it.status === 'manual' && it.store === 'epic')) add("I've got it", { type: 'done', key: it.key });
    body.append(actions);
  }
  t.append(art, body);
  return t;
}

async function render() {
  const { settings: saved, items = {}, meta = {} } = await chrome.storage.local.get(['settings', 'items', 'meta']);
  const settings = { ...defaults, ...saved };
  $('when').textContent = meta.checking ? 'Checking both stores…'
    : !meta.checkedAt ? 'Not checked yet'
    : meta.nextEpic > Date.now() ? `Next Epic game ${when(meta.nextEpic)}` : `Checked ${when(meta.checkedAt)}`;
  $('check').disabled = !!meta.checking;
  const names = { steam: 'Steam', epic: 'Epic' };
  const errs = Object.entries(meta.errors ?? {}).map(([k, v]) => `Couldn't check ${names[k]}. ${v}.`);
  $('errors').hidden = !errs.length;
  $('errors').textContent = errs.join('\n');

  const all = Object.values(items);
  const live = all.filter((i) => i.live !== false).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const past = all.filter((i) => i.live === false && i.status === 'claimed').sort((a, b) => b.at - a.at);
  const out = live.map((i) => offer(i, settings));
  $('version').textContent = `Version ${chrome.runtime.getManifest().version}`;
  const updatesOn = !REPO || await folderReady().catch(() => null);
  if (REPO && updatesOn) $('version').textContent += ', auto-update on';
  $('update').hidden = !meta.update && !!updatesOn;
  $('update').textContent = meta.update ? `Update to ${meta.update}` : 'Turn on auto-update';
  if (!live.length && meta.checkedAt) out.push(el('p', 'empty', 'Nothing is 100% off right now. You will get an alert when something is.'));
  if (past.length) {
    const ul = el('ul', 'past');
    for (const p of past) { const li = el('li'); li.append(el('span', '', p.title), el('span', '', new Date(p.at).toLocaleDateString())); ul.append(li); }
    out.push(el('h3', '', `Claimed earlier (${past.length})`), ul);
  }
  $('list').replaceChildren(...out);
}

$('update').onclick = () => chrome.tabs.create({ url: 'welcome.html#updates' });
$('check').onclick = () => send({ type: 'check' });
chrome.storage.onChanged.addListener(render);
render();
mountSettings($('form'));
