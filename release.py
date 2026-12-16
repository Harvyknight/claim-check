"""Prepare a release: python release.py 1.4.1
Sets the version, rebuilds files.json (what installed copies check) and claim-check.zip (what new people download).
Then run the commands it prints. The tag must go up first, because installed copies download from it."""
import hashlib, json, pathlib, re, sys, zipfile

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
print(f"Release {version} ready: {len(files)} files. Now run:")
print(f'  git add -A && git commit -m "{version}" && git tag v{version} && git push origin v{version} && git push origin main')
