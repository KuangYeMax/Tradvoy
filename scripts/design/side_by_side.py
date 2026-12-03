#!/usr/bin/env python3
"""并排对照图：左原版（或原型），右 Tradvoy。用法：python3 scripts/design/side_by_side.py <设计目录> [截图目录]"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

design = Path(sys.argv[1])
shots = Path(sys.argv[2] if len(sys.argv) > 2 else "docs/screenshots")
ref, proto = design / "_参考", design / "方案-1比1" / "截图"
pairs = [
    ("对照-登录", Path("/workspace/tradvoy-notes/design/orig-login.png"), "m1-01-登录", "原版（演示站）"),
    ("对照-设置-用户", ref / "24-设置-用户.png", "m1-02-设置-用户", "原版"),
    ("对照-设置-通用", ref / "23-设置-通用.png", "m1-04-设置-通用", "原版（审批开关按原型新增）"),
    ("对照-个人设置", ref / "38-个人设置.png", "m1-08-个人设置", "原版"),
    ("对照-通用-启用审批确认", proto / "21-通用-启用审批确认.png", "m1-05-通用-启用审批确认", "原型"),
    ("对照-平台-公司开通", proto / "30-平台-公司开通.png", "m1-11-平台-公司开通", "原型"),
    ("对照-顶栏-切换公司", proto / "32-顶栏-切换公司.png", "m1-07-顶栏-切换公司", "原型"),
    ("对照-公司信息", proto / "33-公司信息.png", "m1-06-公司信息", "原型"),
    ("对照-用户管理-邀请成员", proto / "34-用户管理-邀请成员.png", "m1-03-用户管理-邀请成员", "原型"),
]
font = None
for f in ["/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc"]:
    if Path(f).exists():
        font = ImageFont.truetype(f, 22)
font = font or ImageFont.load_default()
for name, left, right, label in pairs:
    r = shots / f"{right}.png"
    if not left.exists() or not r.exists():
        print("跳过", name)
        continue
    a, b = Image.open(left).convert("RGB"), Image.open(r).convert("RGB")
    a = a.resize((1440, round(a.height * 1440 / a.width)))
    b = b.resize((1440, round(b.height * 1440 / b.width)))
    h = max(a.height, b.height) + 40
    out = Image.new("RGB", (2900, h), "white")
    out.paste(a, (0, 40))
    out.paste(b, (1460, 40))
    d = ImageDraw.Draw(out)
    d.text((10, 6), label, fill="black", font=font)
    d.text((1470, 6), "Tradvoy", fill="black", font=font)
    out.save(shots / f"{name}.png", optimize=True)
    print(shots / f"{name}.png")
