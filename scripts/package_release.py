"""Package a verified build and user documentation for GitHub Releases."""
import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "manifest.json").read_text())["version"]
BUILD = ROOT / "dist" / "carddesk"
OUT = ROOT / "dist" / f"release-{VERSION}"
OUT.mkdir(parents=True, exist_ok=True)
assets = []
for name in (f"carddesk-plugin-{VERSION}.zip", f"carddesk-example-vault-{VERSION}.zip"):
    target = OUT / name
    shutil.copyfile(ROOT / "dist" / name, target)
    assets.append(target)
for name in ("main.js", "manifest.json", "styles.css"):
    target = OUT / name
    shutil.copyfile(BUILD / name, target)
    assets.append(target)
for name in (f"INSTALL_{VERSION}.md", f"RELEASE_NOTES_{VERSION}.md"):
    target = OUT / name
    shutil.copyfile(ROOT / "docs" / name, target)
    assets.append(target)
guides = OUT / f"carddesk-guides-{VERSION}.zip"
with ZipFile(guides, "w", ZIP_DEFLATED) as archive:
    for path in sorted((ROOT / "docs").glob("*.md")):
        archive.write(path, path.relative_to(ROOT))
    for name in ("README.md", "THIRD_PARTY_NOTICES.md"):
        archive.write(ROOT / name, name)
    archive.write(ROOT / "docs" / f"INSTALL_{VERSION}.md", f"INSTALL_{VERSION}.md")
    archive.writestr("阅读指南.txt", "从 INSTALL_" + VERSION + ".md 开始。docs 中保留历次开发验收记录；本次发布状态、功能和限制以 RELEASE_NOTES_" + VERSION + ".md 与安装说明为准。")
assets.append(guides)
with ZipFile(OUT / f"carddesk-plugin-{VERSION}.zip") as archive:
    assert set(archive.namelist()) == {"carddesk/" + n for n in ("main.js", "manifest.json", "styles.css")}
    assert json.loads(archive.read("carddesk/manifest.json"))["version"] == VERSION
    for name in ("main.js", "manifest.json", "styles.css"):
        assert archive.read("carddesk/" + name) == (OUT / name).read_bytes()
for path in assets:
    if path.suffix == ".zip":
        with ZipFile(path) as archive:
            assert archive.testzip() is None
(OUT / "SHA256SUMS.txt").write_text("".join(hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n" for p in sorted(assets)))
print("Verified release assets:")
for path in sorted(OUT.iterdir()):
    print(path.name, path.stat().st_size)
