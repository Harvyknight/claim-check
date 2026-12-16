// Updates from a public GitHub repo. The repo holds files.json ({ version, files: { path: sha256 } })
// and a releases/<version> folder with the files. Empty REPO = updates off and hidden.
export const REPO = 'Harvyknight/claim-check';
const BASE = `https://raw.githubusercontent.com/${REPO}`;
const running = () => chrome.runtime.getManifest().version;

export function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The version in the folder Chrome loaded us from. It differs from the running one after files are replaced. */
export async function versionOnDisk() {
  return (await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json()).version;
}

// The folder permission is a browser object, so it has to live in IndexedDB.
function store(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('updater', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const r = run(open.result.transaction('kv', mode).objectStore('kv'));
      r.onsuccess = () => { open.result.close(); resolve(r.result); };
      r.onerror = () => { open.result.close(); reject(r.error); };
    };
  });
}
export const savedFolder = () => store('readonly', (s) => s.get('folder'));
export const saveFolder = (f) => store('readwrite', (s) => s.put(f, 'folder'));
export async function folderReady() {
  const f = await savedFolder();
  return f && (await f.queryPermission({ mode: 'readwrite' })) === 'granted' ? f : null;
}

/** A newer release, or null. */
export async function latest() {
  if (!REPO) return null;
  const r = await fetch(`${BASE}/main/files.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`GitHub answered with error ${r.status}`);
  const release = await r.json();
  if (!/^\d+\.\d+\.\d+$/.test(release.version)) throw new Error('The update list is not valid');
  return newer(release.version, running()) ? release : null;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Download everything, check it, and only then write. manifest.json goes last, so a half-written update is never loaded. */
export async function install(folder, release) {
  const mine = await folder.getFileHandle('manifest.json').then((h) => h.getFile()).then((f) => f.text()).then(JSON.parse, () => null);
  if (mine?.name !== 'Claim Check') throw new Error("That isn't the claim-check folder");
  const files = [];
  for (const [path, sha] of Object.entries(release.files)) {
    if (!/^([\w-]+\/)*[\w-]+\.[\w.]+$/.test(path)) throw new Error('The update lists an unexpected file');
    // Each release has its own folder: GitHub caches addresses for minutes, so reusing one can mix old and new files.
    const r = await fetch(`${BASE}/main/releases/${release.version}/${path}`, { cache: 'no-store' });
    const data = r.ok ? await r.arrayBuffer() : null;
    if (!data || hex(await crypto.subtle.digest('SHA-256', data)) !== sha) throw new Error('The update is incomplete. Try again in a few minutes');
    files.push([path, data]);
  }
  files.sort((a, b) => (a[0] === 'manifest.json') - (b[0] === 'manifest.json'));
  for (const [path, data] of files) {
    const parts = path.split('/'), name = parts.pop();
    let dir = folder;
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(data);
    await w.close();
  }
  if ((await versionOnDisk()) !== release.version) throw new Error('Chrome loaded Claim Check from a different folder. Choose that one');
}
