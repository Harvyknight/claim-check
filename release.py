"""Prepare a release: python release.py 1.4.1
Sets the version, rebuilds files.json (what installed copies check) and claim-check.zip (what new people download).
Then commit and push everything together."""
import hashlib, json, pathlib, re, shutil, sys, zipfile

root = pathlib.Path(__file__).parent
app = root / "claim-check"
manifest = app / "manifest.json"
text = manifest.read_text(encoding="utf-8")
if len(sys.argv) > 1:
    if not re.fullmatch(r"\d+\.\d+\.\d+", sys.argv[1]):
        sys.exit("The version must look like 1.4.1")
    text = re.sub(r'("version":\s*")[^"]+', r"\g<1>" + sys.argv[1], text)
    manifest.write_bytes(text.encode())
version = json.loads(text)["version"]

files = sorted(p for p in app.rglob("*") if p.is_file())
sums = {p.relative_to(app).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
(root / "files.json").write_bytes((json.dumps({"version": version, "files": sums}, indent=2) + "\n").encode())
with zipfile.ZipFile(root / "claim-check.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for p in files:
        z.write(p, p.relative_to(root).as_posix())
# Installed copies download from releases/<version>. Never change a published one. Keep the newest three.
releases = root / "releases"
target = releases / version
if target.exists():
    sys.exit(f"Release {version} already exists. Use a higher version number.")
shutil.copytree(app, target)
for old in sorted(releases.iterdir(), key=lambda p: [int(n) for n in p.name.split(".")])[:-3]:
    shutil.rmtree(old)
print(f"Release {version} ready: {len(files)} files. Commit and push everything together.")
