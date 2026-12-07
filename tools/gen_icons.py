"""生成 204 个像素风图标，命名与 Emoji.vue 解析规则一致，落到 assets/emoji/。

依赖 tools/_icons.json（由 extract_icons.mjs 生成）；key 读 .llm-key.local。
--dry-run 只打印 prompt 不生成；--only <key> 只生成某个。
"""
import argparse
import base64
import json
import os
import sys
import time
import unicodedata

import requests
from PIL import Image

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:  # noqa: BLE001
    pass

BASE = os.path.dirname(__file__)
ROOT = os.path.dirname(BASE)
API = "https://llm-mian.cheng.poker/v1/images/generations"
ICONS_JSON = os.path.join(BASE, "_icons.json")
EMOJI_DIR = os.path.join(ROOT, "src", "assets", "emoji")
SIZE = 128

# ZWJ / 特殊表情的英文概念覆盖（unicodedata 取不到全名的）
OVERRIDES = {
    "1f426-200d-2b1b": "black bird",
    "2764-fe0f-200d-1f525": "heart on fire",
    "2694": "crossed swords",
    "2694-fe0f": "crossed swords",
}

STYLE = (
    "pixel art game icon, simple flat design, single centered symbol, crisp hard pixel edges, "
    "limited color palette, no gradients, no anti-aliasing, no text, no watermark, "
    "isolated on transparent background"
)


def concept(icon: dict) -> str:
    if icon["type"] == "emoji":
        ch = icon["value"].rstrip("\ufe0f")
        if icon["key"] in OVERRIDES:
            return OVERRIDES[icon["key"]]
        try:
            return unicodedata.name(ch).lower()
        except (ValueError, TypeError):
            return icon.get("name") or ch
    # named：用中文名（gpt-image-2 支持）
    return icon.get("name") or icon["key"]


def load_key() -> str:
    with open(os.path.join(ROOT, ".llm-key.local"), encoding="utf-8") as f:
        return f.read().strip()


def gen_one(key: str, prompt: str, out: str) -> None:
    payload = {"model": "gpt-image-2", "prompt": prompt, "size": "1024x1024", "n": 1, "background": "transparent"}
    backoff = [10, 20, 30, 45, 60, 60, 60]
    last = None
    for attempt in range(len(backoff) + 1):
        try:
            r = requests.post(API, headers={"Authorization": f"Bearer {key}"}, json=payload, timeout=300)
            if r.status_code == 200:
                data = r.json()
                item = (data.get("data") or [{}])[0]
                if "b64_json" in item:
                    with open(out, "wb") as f:
                        f.write(base64.b64decode(item["b64_json"]))
                    return
                if "url" in item:
                    img = requests.get(item["url"], timeout=300)
                    img.raise_for_status()
                    with open(out, "wb") as f:
                        f.write(img.content)
                    return
                last = f"unexpected body {str(data)[:200]}"
            else:
                last = f"HTTP {r.status_code}: {r.text[:200]}"
        except Exception as e:  # noqa: BLE001
            last = str(e)
        if attempt < len(backoff):
            print(f"    retry {attempt + 1}/{len(backoff)} in {backoff[attempt]}s ({last[:80]})", flush=True)
            time.sleep(backoff[attempt])
    raise RuntimeError(f"{key}: {last}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", default=None)
    args = ap.parse_args()

    icons = json.load(open(ICONS_JSON, encoding="utf-8"))
    if args.only:
        icons = [i for i in icons if i["key"] == args.only]

    os.makedirs(EMOJI_DIR, exist_ok=True)
    key = load_key() if not args.dry_run else ""
    done = 0
    for icon in icons:
        k = icon["key"]
        out = os.path.join(EMOJI_DIR, f"{k}.webp")
        prompt = f"{concept(icon)}, {STYLE}"
        if args.dry_run:
            print(f"{k}\t{icon['type']}\t{icon['value']}\t{prompt}")
            continue
        if os.path.exists(out) and os.path.getsize(out) > 0:
            done += 1
            print(f"[skip] {k} 已存在", flush=True)
            continue
        print(f"[{done+1}/{len(icons)}] {k} ({concept(icon)}) ...", flush=True)
        tmp = out + ".png"
        gen_one(key, prompt, tmp)
        im = Image.open(tmp).convert("RGBA")
        im = im.resize((SIZE, SIZE), Image.Resampling.NEAREST)
        im.save(out, "WEBP", lossless=True, method=6)
        os.remove(tmp)
        done += 1
        print(f"  ok {k} ({os.path.getsize(out)} bytes)", flush=True)
        time.sleep(0.3)
    print(f"完成 {done}/{len(icons)}")


if __name__ == "__main__":
    main()
