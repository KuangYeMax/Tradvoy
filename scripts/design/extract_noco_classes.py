# 从设计师的原版 DOM 快照里按选择器抽出类名，生成 web/src/ui/noco.gen.ts。
# 原版页面要 1:1，类名一个字都不手抄。快照在设计目录（仓库外）：
#   python3 scripts/design/extract_noco_classes.py "/workspace/设计/00 NocoCRM 复刻/方案-1比1/_src" [原版登录页快照.html]
# 登录页设计师没有快照，第二个参数是开发从演示站 /crm/login 抓的 #root（只读，未登录未录入）。
import json, pathlib, sys
from bs4 import BeautifulSoup

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parents[2] / "web/src/ui/noco.gen.ts"

def load(name):
    t = (SRC / "snap" / f"{name}.html").read_text()
    return BeautifulSoup(t[t.index("-->") + 3 :], "html.parser")

SNAPS = {k: load(k) for k in ["24-设置-用户", "12-商机-看板", "23-设置-通用"]}
PICK = {
    # 外壳（设置页快照）
    "wrapper": ("24-设置-用户", "[data-slot=sidebar-wrapper]"),
    "sidebar": ("24-设置-用户", "[data-slot=sidebar]"),
    "sidebarGap": ("24-设置-用户", "[data-slot=sidebar-gap]"),
    "sidebarContainer": ("24-设置-用户", "[data-slot=sidebar-container]"),
    "sidebarInner": ("24-设置-用户", "[data-slot=sidebar-inner]"),
    "sidebarHeader": ("24-设置-用户", "[data-slot=sidebar-header]"),
    "logoLink": ("24-设置-用户", "[data-slot=sidebar-header] > a"),
    "sidebarContent": ("24-设置-用户", "[data-slot=sidebar-content]"),
    "sidebarGroup": ("24-设置-用户", "[data-slot=sidebar-group]"),
    "sidebarGroupLabel": ("24-设置-用户", "[data-slot=sidebar-group-label]"),
    "sidebarGroupContent": ("24-设置-用户", "[data-slot=sidebar-group-content]"),
    "sidebarMenuLoose": ("24-设置-用户", "[data-slot=sidebar-content] > [data-slot=sidebar-group] ul"),
    "sidebarMenu": ("24-设置-用户", "nav [data-slot=sidebar-menu]"),
    "sidebarMenuItem": ("24-设置-用户", "[data-slot=sidebar-menu-item]"),
    "menuButtonBack": ("24-设置-用户", "[data-slot=sidebar-content] > [data-slot=sidebar-group] a"),
    "menuButtonSettings": ("24-设置-用户", "nav [data-slot=sidebar-menu-button]"),
    "menuButtonApp": ("12-商机-看板", "[data-slot=sidebar-content] [data-slot=sidebar-group] [data-slot=sidebar-menu-button]"),
    "sidebarMenuApp": ("12-商机-看板", "[data-slot=sidebar-content] [data-slot=sidebar-menu]"),
    "sidebarGroupApp": ("12-商机-看板", "[data-slot=sidebar-content] [data-slot=sidebar-group]"),
    "sidebarFooter": ("24-设置-用户", "[data-slot=sidebar-footer]"),
    "footerRow": ("24-设置-用户", "[data-slot=sidebar-footer] > div"),
    "footerIcon": ("24-设置-用户", "[data-slot=sidebar-footer] [data-slot=tooltip-trigger]"),
    "footerText": ("24-设置-用户", "[data-slot=sidebar-footer] div.flex-1"),
    "footerTitle": ("24-设置-用户", "[data-slot=sidebar-footer] p:nth-of-type(1)"),
    "footerLink": ("24-设置-用户", "[data-slot=sidebar-footer] a"),
    "footerSub": ("24-设置-用户", "[data-slot=sidebar-footer] p:nth-of-type(2)"),
    "footerVersion": ("24-设置-用户", "[data-slot=sidebar-footer] p:nth-of-type(3)"),
    "sidebarRail": ("24-设置-用户", "[data-slot=sidebar-rail]"),
    "column": ("24-设置-用户", "div.crm-page-main"),
    "header": ("24-设置-用户", "div.crm-page-main > header"),
    "headerLeft": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(1)"),
    "collapseButton": ("24-设置-用户", "button[aria-label=收起导航]"),
    "mobileLogo": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(1) > div:nth-of-type(1)"),
    "headerSpacer": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(1) > div:nth-of-type(2)"),
    "breadcrumb": ("24-设置-用户", "nav[data-slot=breadcrumb]"),
    "breadcrumbList": ("24-设置-用户", "[data-slot=breadcrumb-list]"),
    "breadcrumbBack": ("24-设置-用户", "[data-slot=breadcrumb-item]:nth-of-type(1)"),
    "breadcrumbBackLink": ("24-设置-用户", "[data-slot=breadcrumb-item]:nth-of-type(1) a"),
    "breadcrumbItem": ("24-设置-用户", "[data-slot=breadcrumb-item]:nth-of-type(2)"),
    "breadcrumbLink": ("24-设置-用户", "[data-slot=breadcrumb-item]:nth-of-type(2) a"),
    "breadcrumbSeparator": ("24-设置-用户", "[data-slot=breadcrumb-separator]"),
    "breadcrumbPage": ("24-设置-用户", "[data-slot=breadcrumb-page]"),
    "headerRight": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(2)"),
    "askAiOuter": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(2) > div:nth-of-type(2)"),
    "askAiMid": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(2) > div:nth-of-type(2) > div"),
    "askAiInner": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(2) > div:nth-of-type(2) > div > div"),
    "askAiButton": ("24-设置-用户", "button[aria-label=问\\ AI]"),
    "accountButton": ("24-设置-用户", "button[aria-label=打开账户菜单]"),
    "accountAvatar": ("24-设置-用户", "button[aria-label=打开账户菜单] > span"),
    "demoSwitch": ("24-设置-用户", "div.crm-page-main > header > div:nth-of-type(2) > div:nth-of-type(1) button"),
    "underHeader": ("24-设置-用户", "div.crm-page-main > span"),
    "scroll": ("24-设置-用户", "div.crm-page-main > div"),
    "main": ("24-设置-用户", "div.crm-page-main main"),
    "mainInner": ("24-设置-用户", "div.crm-page-main main > div"),
    # 页面骨架
    "page": ("24-设置-用户", "main section"),
    "pageHeader": ("24-设置-用户", "main section > header"),
    "pageHeading": ("24-设置-用户", "main section > header > div:nth-of-type(1)"),
    "pageTitle": ("24-设置-用户", "main section h1"),
    "pageDesc": ("24-设置-用户", "main section > header p"),
    "pageActions": ("24-设置-用户", "main section > header > div:nth-of-type(2)"),
    "pageNote": ("24-设置-用户", "main section > p"),
    # 表格
    "tableFrame": ("24-设置-用户", "main section div.rounded-lg.border"),
    "tableSortButton": ("24-设置-用户", "th [data-slot=dropdown-menu-trigger]"),
    "tableFooter": ("24-设置-用户", "[data-slot=data-table-footer] > div"),
    "rowMenuButton": ("24-设置-用户", "tbody td:last-child button"),
    "filterButton": ("24-设置-用户", "main section > header > div:nth-of-type(2) button:nth-of-type(1)"),
    "pageButtonDisabled": ("24-设置-用户", "[data-slot=data-table-footer] button[disabled]"),
    "footerSizes": ("24-设置-用户", "[data-slot=data-table-footer] > div > div:nth-of-type(2)"),
    "footerSizeGroup": ("24-设置-用户", "[data-slot=data-table-footer] > div > div:nth-of-type(2) > div:first-child"),
    "pageSizeTrigger": ("24-设置-用户", "[data-slot=data-table-footer] [data-slot=select-trigger]"),
    "sortHeaderButton": ("24-设置-用户", "thead th:first-child button"),
}

def cls(el):
    c = el.get("class")
    return " ".join(c) if isinstance(c, list) else (c or "")

LOGIN = {
    "loginRoot": "div.relative.min-h-svh",
    "loginGrid": "div.relative.min-h-svh > div",
    "loginLeft": "div.relative.min-h-svh > div > div:nth-of-type(1)",
    "loginBrand": "div.relative.min-h-svh > div > div:nth-of-type(1) > div:nth-of-type(1)",
    "loginBrandInner": "div.relative.min-h-svh > div > div:nth-of-type(1) > div:nth-of-type(1) > span",
    "loginMain": "div.relative.min-h-svh main",
    "loginBox": "div.relative.min-h-svh main > div",
    "loginHeader": "main > div > header",
    "loginTitle": "main h1",
    "loginSub": "main header p",
    "loginBody": "main > div > div",
    "fieldGroup": "[data-slot=field-group]",
    "field": "[data-slot=field]",
    "fieldLabelRow": "[data-slot=field] > div",
    "fieldLabel": "[data-slot=field-label]",
    "loginInput": "input[name=identifier]",
    "inputGroup": "[data-slot=input-group]",
    "inputGroupControl": "[data-slot=input-group-control]",
    "inputGroupAddon": "[data-slot=input-group-addon]",
    "eyeButton": "[data-slot=input-group-addon] button",
    "loginSubmit": "button[type=submit]",
}
out = {}
missing = []
if len(sys.argv) > 2:
    login = BeautifulSoup(pathlib.Path(sys.argv[2]).read_text(), "html.parser")
    for name, sel in LOGIN.items():
        el = login.select_one(sel)
        if el is None:
            missing.append(f"{name}: {sel}")
        else:
            out[name] = cls(el)
for name, (snap, sel) in PICK.items():
    el = SNAPS[snap].select_one(sel)
    if el is None:
        missing.append(f"{name}: {sel}")
        continue
    out[name] = cls(el)
comp = json.loads((SRC / "comp.json").read_text())
for k, v in comp["C"].items():
    out["c_" + k.replace("-", "_")] = v
# 组件模板（开关、下拉、复选框等）：按 data-slot 取每个部件的类名
for tname in ["switchOn", "selectTrigger", "checkbox", "rowActions"]:
    frag = BeautifulSoup(comp["T"][tname], "html.parser")
    for el in frag.find_all(True):
        slot = el.get("data-slot")
        if slot and el.get("class"):
            key = "t_" + tname + "_" + slot.replace("-", "_")
            out.setdefault(key, cls(el))
if missing:
    sys.exit("找不到：\n" + "\n".join(missing))
body = "\n".join(f"  {k}: {json.dumps(v, ensure_ascii=False)}," for k, v in out.items())
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(
    "// 生成文件，不要手改：python3 scripts/design/extract_noco_classes.py <设计目录/_src>\n"
    "// 原版 NocoCRM 页面的类名，从设计师的 DOM 快照按选择器抽取，保证 1:1。\n"
    f"export const N = {{\n{body}\n}} as const;\n"
)
print(f"✓ {len(out)} 个类名 → {OUT}")
