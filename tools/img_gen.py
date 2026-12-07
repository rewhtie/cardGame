"""调用自定义 OpenAI 兼容端点生成图片（gpt-image-2），输出 PNG。

用法:
  python tools/img_gen.py --prompt "..." --out assets/characters/warrior.png [--size 1024x1024] [--background transparent]

key 从项目根目录 .llm-key.local 读取（已 gitignore）。
"""
import argparse
import base64
import sys

import requests

API = "https://llm-mian.cheng.poker/v1/images/generations"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", default="1024x1024")
    ap.add_argument("--background", default=None)
    args = ap.parse_args()

    with open(".llm-key.local", encoding="utf-8") as f:
        key = f.read().strip()

    payload = {"model": "gpt-image-2", "prompt": args.prompt, "size": args.size, "n": 1}
    if args.background:
        payload["background"] = args.background

    r = requests.post(API, headers={"Authorization": f"Bearer {key}"}, json=payload, timeout=180)
    if r.status_code != 200:
        print(f"ERROR {r.status_code}: {r.text[:600]}", file=sys.stderr)
        sys.exit(1)

    data = r.json()
    item = (data.get("data") or [{}])[0]
    if "b64_json" in item:
        raw = base64.b64decode(item["b64_json"])
        with open(args.out, "wb") as f:
            f.write(raw)
        print(f"OK {args.out} ({len(raw)} bytes) background={data.get('background')}")
    elif "url" in item:
        img = requests.get(item["url"], timeout=180)
        img.raise_for_status()
        with open(args.out, "wb") as f:
            f.write(img.content)
        print(f"OK {args.out} via url ({len(img.content)} bytes)")
    else:
        print(f"ERROR: unexpected response {data if len(str(data)) < 500 else str(data)[:500]}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
