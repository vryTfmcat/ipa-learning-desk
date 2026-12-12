"""Build the GitHub Pages edition using only public runtime files."""
from pathlib import Path
import argparse
import json
import shutil

ROOT = Path(__file__).resolve().parents[1]


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    shutil.copytree(ROOT / "static", output, dirs_exist_ok=True)
    (output / "data").mkdir(exist_ok=True)
    for name in ("catalog.json", "english-phonemes.json"):
        shutil.copyfile(ROOT / "data" / name, output / "data" / name)

    catalog = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
    (output / "media").mkdir(exist_ok=True)
    for sample in catalog["samples"]:
        media = Path(sample["file"])
        if media.parent != Path("media") or not (ROOT / media).is_file():
            raise ValueError(f"Invalid public audio path: {media}")
        shutil.copyfile(ROOT / media, output / media)

    index = output / "index.html"
    contents = index.read_text(encoding="utf-8")
    contents = contents.replace("<head>", '<head><meta name="ipa-web-edition" content="true">', 1)
    contents = contents.replace("<body>", '<body class="web-edition">', 1)
    contents = contents.replace("本地原型 · v0.5", "网页版")
    contents = contents.replace("本机保存", "此浏览器保存")
    index.write_text(contents, encoding="utf-8")
    (output / ".nojekyll").touch()
    shutil.copyfile(ROOT / "ATTRIBUTION.md", output / "ATTRIBUTION.md")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
