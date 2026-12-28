"""Build three independent, same-origin assets. No accounts, private data or keys."""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SITES = {
    "chatbi": ("ChatBI", "BI", "ChatBI · 智能问数"),
    "report": ("报告中心", "报", "清扬报告中心"),
    "slides": ("PPT Studio", "P", "清扬 PPT · AI 演示工作台"),
}
SHARED = ("library.js", "shell.css", "native.js", "native.css", "index.html",
          "gateway.html", "gateway.js", "materials.css", "materials.js", "materials.html")
FILES = SHARED + ("view.js", "view.css", "material.js", "material.css")
TAG = '<link rel="stylesheet" href="/s/dataops/native.css"><script defer src="/s/dataops/native.js"></script>'


def build(output, local=False):
    for product, (title, mark, _) in SITES.items():
        destination = output / product / "s/dataops"
        destination.mkdir(parents=True, exist_ok=True)
        origin = "http://127.0.0.1:19671" if local else "https://data.qingyang.ai"
        for name in FILES:
            file = ROOT / name if name in SHARED else ROOT / product / name
            text = file.read_text(encoding="utf-8")
            for key, value in dict(TITLE=title, MARK=mark, PRODUCT=product, DATAOPS=origin).items():
                text = text.replace(f"__{key}__", value)
            (destination / name).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--local", action="store_true")
    args = parser.parse_args()
    build(args.output, args.local)
