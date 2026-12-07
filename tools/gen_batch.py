"""批量生成像素风立绘（gpt-image-2），输出到 tools/_gen/<kind>/<id>.png，可断点续传。

依赖 tools/img_gen.py 的端点逻辑；key 读 .llm-key.local。
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from img_gen import API  # noqa: E402

import requests  # noqa: E402

BASE = os.path.dirname(__file__)
GEN = os.path.join(BASE, "_gen")

STYLE_MONSTER = (
    "16-bit pixel art game sprite, dark fantasy RPG monster, full body, centered, side view, "
    "crisp hard pixel edges, flat cel shading, limited color palette, no gradients, no anti-aliasing, "
    "no text, no watermark, isolated on transparent background"
)
STYLE_HERO = (
    "16-bit pixel art game sprite, dark fantasy RPG hero character, full body, centered, side view, "
    "crisp hard pixel edges, flat cel shading, limited color palette, no gradients, no anti-aliasing, "
    "no text, no watermark, isolated on transparent background"
)

CHARACTERS = [
    ("warrior", "a brave medieval warrior knight in full plate armor, holding a broadsword and a round shield, heroic stance"),
    ("plagueDoctor", "a plague doctor in a long dark robe and beaked bird mask, holding a wooden staff and a glass medicine vial"),
    ("swordSaint", "a wandering swordmaster samurai in light robes, holding a katana, calm focused stance"),
    ("ancientTree", "an ancient towering tree ent creature with gnarled bark, glowing amber eyes, root legs and a leafy canopy"),
]

ENEMIES = [
    ("he-green", "a small green blob spirit creature with a single large eye, slime-like"),
    ("he-black", "a small black blob spirit creature with a single large eye, slime-like"),
    ("he-purple", "a small purple blob spirit creature with a single large eye, slime-like"),
    ("statue", "an ancient weathered stone statue warrior, mossy and cracked, glowing eyes"),
    ("goblin", "a green goblin with pointy ears and a rusty dagger"),
    ("cockroach", "a giant brown cockroach insect with shiny carapace"),
    ("hive", "a living beehive creature dripping honey with a few bees swarming around"),
    ("split-slime", "a translucent teal slime monster about to split into two halves"),
    ("beetle", "a giant armored beetle with a hard horned shell"),
    ("summoner", "a hooded summoner mage channeling dark magic, glowing runes around hands"),
    ("treant", "a small forest treant tree creature with angry glowing eyes and branch arms"),
    ("eggshell", "a large cracked egg creature with glowing eyes peeking through the crack"),
    ("eggshell-hatched", "a hatched broken eggshell with a small monster chick emerging"),
    ("holy-pillar", "a radiant holy pillar totem glowing with golden light and sacred runes"),
    ("dark-pillar", "a shadowy dark pillar totem wreathed in purple void energy"),
    ("drainer", "a vampire-like dark creature draining life energy with a red glow"),
    ("golem-mender", "a stone golem holding a glowing repair hammer, mossy body"),
    ("golem-guard", "a stone golem with a massive stone shield, defensive stance"),
    ("golem-striker", "a stone golem with massive stone fists, attacking stance"),
    ("slime-boss", "a huge king slime boss monster wearing a small crown, boss battle"),
    ("large-spike-slime", "a large slime monster covered in sharp spikes"),
    ("large-acid-slime", "a large acidic green slime monster bubbling with corrosive ooze"),
    ("slime", "a classic green slime blob monster"),
    ("spore-slime", "a slime monster with mushrooms growing on top, releasing spores"),
    ("ghost", "a floating ghost with a tattered sheet and glowing eyes"),
    ("bull-head", "a minotaur-like bull-headed demon warrior holding an axe"),
    ("horse-face", "a horse-headed demon spirit with a long face"),
    ("seal", "a mystical floating sealing talisman, glowing sigil with paper strips"),
    ("lock", "a magical locked padlock creature wrapped in chains"),
    ("glyph-wrong", "a glowing cursed rune glyph radiating corrupt twisted energy"),
    ("glyph-burn", "a burning rune glyph engulfed in flames"),
    ("elite-etch", "a corrupted elite monster radiating decay with a dark erosion aura"),
]


def load_key() -> str:
    with open(os.path.join(os.path.dirname(BASE), ".llm-key.local"), encoding="utf-8") as f:
        return f.read().strip()


def gen(key: str, prompt: str, out: str) -> None:
    payload = {"model": "gpt-image-2", "prompt": prompt, "size": "1024x1024", "n": 1, "background": "transparent"}
    last = None
    for attempt in range(3):
        try:
            r = requests.post(API, headers={"Authorization": f"Bearer {key}"}, json=payload, timeout=300)
            if r.status_code == 200:
                data = r.json()
                item = (data.get("data") or [{}])[0]
                if "b64_json" in item:
                    import base64
                    with open(out, "wb") as f:
                        f.write(base64.b64decode(item["b64_json"]))
                    return
                if "url" in item:
                    img = requests.get(item["url"], timeout=300)
                    img.raise_for_status()
                    with open(out, "wb") as f:
                        f.write(img.content)
                    return
                last = f"unexpected body: {str(data)[:200]}"
            else:
                last = f"HTTP {r.status_code}: {r.text[:200]}"
        except Exception as e:  # noqa: BLE001
            last = str(e)
        time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"生成失败: {last}")


def run() -> None:
    key = load_key()
    todo = [(CHARACTERS, "characters", STYLE_HERO), (ENEMIES, "enemies", STYLE_MONSTER)]
    total = sum(len(lst) for lst, _, _ in todo)
    done = 0
    for lst, kind, style in todo:
        os.makedirs(os.path.join(GEN, kind), exist_ok=True)
        for cid, subject in lst:
            out = os.path.join(GEN, kind, f"{cid}.png")
            if os.path.exists(out) and os.path.getsize(out) > 0:
                done += 1
                print(f"[skip] {kind}/{cid} 已存在", flush=True)
                continue
            prompt = f"{subject}, {style}"
            print(f"[{done+1}/{total}] 生成 {kind}/{cid} ...", flush=True)
            gen(key, prompt, out)
            done += 1
            print(f"  ok {kind}/{cid} ({os.path.getsize(out)} bytes)", flush=True)
            time.sleep(0.5)
    print(f"完成 {done}/{total}", flush=True)


if __name__ == "__main__":
    run()
