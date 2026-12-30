#!/usr/bin/env python3
"""Puts the website together: python3 site/build.py OUT

OUT gets the page, the previews and list.json with every picture of the repository. tags.json says which
pictures belong to a tag, in the order the page shows the tags. A picture
without an entry in index.json or without a preview is read from git and gets both here.
Full-size pictures are not copied, visitors get them from raw.githubusercontent.com.
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageOps

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
REPO = os.environ.get("GITHUB_REPOSITORY", "sa-fw-an/nexusos-wallpapers")
BRANCH = os.environ.get("GITHUB_REF_NAME", "main")
PICTURES = (".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif")


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args], check=True, capture_output=True).stdout


def pictures():
    names = git("ls-tree", "-r", "-z", "--name-only", "HEAD").decode().split("\0")
    return [n for n in names if n.lower().endswith(PICTURES) and not n.startswith(("previews/", "site/"))]


def make_preview(data, target):
    with Image.open(io.BytesIO(data)) as picture:
        picture = ImageOps.exif_transpose(picture)
        size = picture.size
        picture = picture.convert("RGBA" if picture.has_transparency_data else "RGB")
        picture.thumbnail((480, 480), Image.Resampling.LANCZOS)
        target.parent.mkdir(parents=True, exist_ok=True)
        picture.save(target, "WEBP", quality=80, method=6)
    return size


def main(out):
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    listed = {e["file"]: [e["width"], e["height"], e["bytes"]] for e in json.loads((ROOT / "index.json").read_text("utf-8"))}
    tags = json.loads((ROOT / "tags.json").read_text("utf-8"))
    tagged = {}
    for number, files in enumerate(tags.values()):
        for name in files:
            tagged.setdefault(name, []).append(number)
    items = []
    for name in pictures():
        preview = f"previews/{name}.webp"
        facts, ready = listed.get(name), (ROOT / preview).is_file()
        if ready:
            (out / preview).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / preview, out / preview)
        if not facts or not ready:
            data = git("cat-file", "blob", f"HEAD:{name}")
            try:
                size = make_preview(data, out / preview)
                ready = True
            except (OSError, ValueError, Image.DecompressionBombError) as error:
                print(f"no preview for {name}: {error}")  # the page shows the picture itself
                size = (0, 0)
            facts = facts or [*size, len(data)]
        items.append([name, *facts, int(ready), tagged.pop(name, [])])
    for name in tagged:
        print(f"tags.json names a picture that does not exist: {name}")
    if not items:
        sys.exit("no pictures found")
    (out / "list.json").write_text(
        json.dumps({"repo": REPO, "branch": BRANCH, "tags": list(tags), "items": items}, ensure_ascii=False, separators=(",", ":")), "utf-8")

    page = [p for p in sorted(SITE.iterdir()) if p.is_file() and p.suffix != ".py"]
    version = hashlib.sha256(b"".join(p.read_bytes() for p in page)).hexdigest()[:10]
    for p in page:
        body = p.read_bytes()
        if p.suffix in (".html", ".css"):
            body = body.replace(b"{{v}}", version.encode())
        (out / p.name).write_bytes(body)
    print(f"{len(items)} pictures, {sum(p.stat().st_size for p in out.rglob('*') if p.is_file()) / 1e6:.0f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
