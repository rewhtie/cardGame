"""把 tools/_gen/<kind>/*.png 转成 320x320 透明 webp，落到 src/assets/<kind>/。

像素风：NEAREST 缩放到 320，lossless webp 保持边缘锐利。
"""
import os

from PIL import Image

BASE = os.path.dirname(__file__)
GEN = os.path.join(BASE, "_gen")
ASSETS = os.path.join(os.path.dirname(BASE), "src", "assets")
SIZE = 320


def convert(kind: str) -> int:
    src_dir = os.path.join(GEN, kind)
    dst_dir = os.path.join(ASSETS, kind)
    os.makedirs(dst_dir, exist_ok=True)
    n = 0
    for name in sorted(os.listdir(src_dir)):
        if not name.endswith(".png"):
            continue
        src = os.path.join(src_dir, name)
        dst = os.path.join(dst_dir, name[:-4] + ".webp")
        im = Image.open(src).convert("RGBA")
        im = im.resize((SIZE, SIZE), Image.Resampling.NEAREST)
        im.save(dst, "WEBP", lossless=True, method=6)
        n += 1
        print(f"{kind}/{name[:-4]}: {im.size} -> {os.path.getsize(dst)} bytes")
    return n


if __name__ == "__main__":
    total = convert("characters") + convert("enemies")
    print(f"完成 {total} 张")
