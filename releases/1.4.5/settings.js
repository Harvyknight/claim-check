// The settings form, shared by the popup and the welcome page.
const ROWS = [
  ['epicAuto', 'Auto-claim on Epic', "Epic's claim button certifies that you are over 18 and agree to the game's license. Turn this on only if that's true for every game it claims."],
  ['steamAuto', 'Auto-claim on Steam', "Steam's agreement bans scripts and can close accounts over it."],
  ['dlc', 'Include Steam DLC for games I own', "Checks your Steam library first. DLC for games you don't own is never claimed."],
  ['onOpen', 'Claim as soon as the browser opens', ''],
  ['hours', 'Check every', '', [[3, '3 hours'], [6, '6 hours'], [12, '12 hours'], [24, '24 hours']]],
  ['country', 'Epic account country', 'Two letters, such as TH or US.'],
];
export const send = (m) => chrome.runtime.sendMessage(m);
export const defaults = await send({ type: 'defaults' });
export const current = async () => ({ ...defaults, ...(await chrome.storage.local.get('settings')).settings });

export async function mountSettings(root) {
  const fields = {};
  for (const [key, name, help, options] of ROWS) {
    const row = document.createElement('label');
    row.className = 'row';
    const text = document.createElement('span');
    text.textContent = name;
    if (help) { const s = document.createElement('small'); s.textContent = help; text.append(s); }
    const f = document.createElement(options ? 'select' : 'input');
    for (const [v, t] of options ?? []) f.add(new Option(t, v));
    if (key === 'country') { f.maxLength = 2; f.size = 3; f.spellcheck = false; }
    else if (!options) f.type = 'checkbox';
    f.addEventListener('change', () => {
      let v = f.type === 'checkbox' ? f.checked : f.value;
      if (key === 'hours') v = Number(v);
      if (key === 'country') { v = v.trim().toUpperCase(); if (!/^[A-Z]{2}$/.test(v)) { f.blur(); return fill(); } }
      send({ type: 'settings', patch: { [key]: v } });
    });
    fields[key] = f;
    row.append(text, f);
    root.append(row);
  }
  async function fill() {
    const s = await current();
    for (const [key, f] of Object.entries(fields)) {
      if (f.type === 'checkbox') f.checked = s[key];
      else if (f !== document.activeElement) f.value = s[key];
    }
  }
  chrome.storage.onChanged.addListener(fill);
  await fill();
}
