#!/usr/bin/env python3
"""列出 web/src 里手写的类名中，原版样式表（noco.css + extra.css）没有定义的。
原版样式是编译产物，只含原版用到的类；手写新类必须在这里查一遍，缺的补到 web/src/styles/tv.css。"""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[2]
css = "".join((root / "web/src/styles" / f).read_text() for f in ["noco.css", "extra.css", "tv.css"] if (root / "web/src/styles" / f).exists())

def esc(c):
    return re.sub(r"([^a-zA-Z0-9_-])", r"\\\1", c)

seen = {}
for f in (root / "web/src").rglob("*.tsx"):
    s = f.read_text()
    for m in re.finditer(r'className=(?:"([^"]*)"|\{`([^`]*)`\})|cx\(([^)]*)\)', s):
        text = m.group(1) or re.sub(r"\$\{[^}]*\}", " ", m.group(2) or "") or " ".join(re.findall(r'"([^"]*)"', m.group(3) or ""))
        for c in text.split():
            if c.startswith("tv-") and False:
                continue
            if "." + esc(c) not in css:
                seen.setdefault(c, set()).add(f.relative_to(root).as_posix())
import sys
for c, fs in sorted(seen.items()):
    print(f"{c:40} {', '.join(sorted(fs))}")
if seen:
    sys.exit(f"✗ {len(seen)} 个类名原版样式里没有，补到 web/src/styles/tv.css")
print("✓ 手写类名都在样式表里")
