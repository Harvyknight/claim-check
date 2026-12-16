import { send, mountSettings } from './settings.js';
import { REPO, savedFolder, saveFolder, folderReady } from './updater.js';
const result = document.getElementById('result');
const button = document.getElementById('check');
await mountSettings(document.getElementById('form'));
button.onclick = async () => {
  button.disabled = true;
  result.textContent = 'Checking both stores. This can take a minute…';
  await send({ type: 'check' });
  const { items = {}, meta = {} } = await chrome.storage.local.get(['items', 'meta']);
  const live = Object.values(items).filter((i) => i.live);
  const failed = Object.keys(meta.errors ?? {}).map((k) => ({ steam: 'Steam', epic: 'Epic' })[k]);
  result.textContent = [
    failed.length && `Couldn't reach ${failed.join(' or ')}. Try again in a minute.`,
    live.length ? `Found ${live.length}: ${live.map((i) => i.title).join(', ')}. Click the Claim Check icon for details.`
      : !failed.length && 'Nothing is 100% off right now. You will get an alert when something is.',
  ].filter(Boolean).join(' ');
  button.disabled = false;
};

// ---------- updates ----------
if (REPO) {
  const $ = (id) => document.getElementById(id);
  const say = (t) => { $('updateResult').textContent = t; };
  $('updates').hidden = false;
  $('repo').textContent = `github.com/${REPO}`;
  $('repo').href = `https://github.com/${REPO}`;
  let folder = await savedFolder();
  if (await folderReady()) say('Automatic updates are on.');
  else if (folder) $('folder').textContent = 'Allow updates again';
  if (location.hash) $('updates').scrollIntoView();
  // Brave ships with folder access switched off behind a flag.
  const blocked = !('showDirectoryPicker' in window);
  if (blocked) {
    $('folder').textContent = 'Open the browser setting';
    say('Your browser (probably Brave) has folder access switched off. Open the setting, change "File System Access API" to Enabled, relaunch the browser, then come back to this page.');
  }
  $('folder').onclick = async () => {
    if (blocked) return chrome.tabs.create({ url: 'chrome://flags/#file-system-access-api' });
    try {
      if (!folder || await folderReady()) folder = await showDirectoryPicker({ id: 'claim-check', mode: 'readwrite' });
      if (await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') return say('The browser needs permission to change that folder.');
      const manifest = await folder.getFileHandle('manifest.json').then((h) => h.getFile()).then((f) => f.text()).then(JSON.parse, () => null);
      if (manifest?.name !== 'Claim Check') { folder = null; return say("That isn't the claim-check folder. Choose the one with manifest.json in it."); }
      await saveFolder(folder);
      say('Automatic updates are on. Looking for a new version…');
      const r = await send({ type: 'update' });
      say(r.error ? `${r.error}.` : 'Automatic updates are on. You have the newest version.');
    } catch (e) {
      if (e.name !== 'AbortError') say(`That didn't work: ${e.message}`);
    }
  };
}
