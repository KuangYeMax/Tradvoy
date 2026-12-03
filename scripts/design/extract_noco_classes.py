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

SNAPS = {k: load(k) for k in ["24-设置-用户", "12-商机-看板", "23-设置-通用", "05-线索-列表", "04-线索-看板", "07-线索-详情", "09-公司-详情"]}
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
    # 记录列表（线索列表快照）
    "r_main": ("05-线索-列表", "main main"),
    "r_header": ("05-线索-列表", "main main > header"),
    "r_headerLeft": ("05-线索-列表", "main main > header > div:nth-of-type(1)"),
    "r_headerLeftRow": ("05-线索-列表", "main main > header > div:nth-of-type(1) > div"),
    "r_title": ("05-线索-列表", "main main > header [role=heading]"),
    "r_count": ("05-线索-列表", "main main > header [role=heading] > span"),
    "r_actions": ("05-线索-列表", "main main > header > div:nth-of-type(2)"),
    "r_tabs": ("05-线索-列表", "main main > header [data-slot=tabs]"),
    "r_tabsList": ("05-线索-列表", "main main > header [data-slot=tabs-list]"),
    "r_tabsTrigger": ("05-线索-列表", "main main > header [data-slot=tabs-list] button"),
    "r_iconGroup": ("05-线索-列表", "main main > header div:has(> [aria-label='导入 CSV'])"),
    "r_iconButton": ("05-线索-列表", "main main > header [aria-label='导入 CSV']"),
    "r_filterWrap": ("05-线索-列表", "main main > header div:has(> [aria-label=筛选])"),
    "r_filterButton": ("05-线索-列表", "main main > header [aria-label=筛选]"),
    "r_newButton": ("05-线索-列表", "main main > header > div:nth-of-type(2) > button"),
    "r_tableFrame": ("05-线索-列表", "main main > div.overflow-hidden"),
    "r_th": ("05-线索-列表", "thead th"),
    "r_thSort": ("05-线索-列表", "thead th button"),
    "r_thSortIcon": ("05-线索-列表", "thead th button svg"),
    "r_trHead": ("05-线索-列表", "thead tr"),
    "r_tr": ("05-线索-列表", "tbody tr"),
    "r_td": ("05-线索-列表", "tbody td"),
    "r_cellStack": ("05-线索-列表", "tbody td span.flex"),
    "r_cellLink": ("05-线索-列表", "tbody td a"),
    "r_cellWrap": ("05-线索-列表", "tbody td:nth-of-type(2) > span"),
    "r_badge": ("05-线索-列表", "tbody td [data-slot=badge][data-variant=info]"),
    "r_pager": ("05-线索-列表", "main main > div.flex.items-center.justify-between"),
    "r_pagerButton": ("05-线索-列表", "main main > div.flex.items-center.justify-between button"),
    # 看板
    "k_board": ("04-线索-看板", "div.scroll-shown"),
    "k_column": ("04-线索-看板", "div.scroll-shown > section"),
    "k_columnHead": ("04-线索-看板", "div.scroll-shown > section > div:nth-of-type(1)"),
    "k_columnCount": ("04-线索-看板", "div.scroll-shown > section > div:nth-of-type(1) > span:nth-of-type(2)"),
    "k_columnBody": ("04-线索-看板", "div.scroll-shown > section > div:nth-of-type(2)"),
    "k_card": ("04-线索-看板", "div.scroll-shown [data-slot=card]"),
    "k_cardContent": ("04-线索-看板", "div.scroll-shown [data-slot=card-content]"),
    "k_cardLink": ("04-线索-看板", "div.scroll-shown [data-slot=card-content] > a"),
    "k_cardMeta": ("04-线索-看板", "div.scroll-shown [data-slot=card-content] > div"),
    "k_cardMetaRow": ("04-线索-看板", "div.scroll-shown [data-slot=card-content] > div > p"),
    "k_cardMetaNum": ("04-线索-看板", "div.scroll-shown [data-slot=card-content] > div > p:nth-of-type(2)"),
    "k_mainFull": ("04-线索-看板", "main main"),
    # 详情
    "d_main": ("07-线索-详情", "main main"),
    "d_container": ("07-线索-详情", "main main > div"),
    "d_frame": ("07-线索-详情", "main main > div > div"),
    "d_scroll": ("07-线索-详情", "main main > div > div > div"),
    "d_grid": ("07-线索-详情", "main main > div > div > div > div"),
    "d_header": ("07-线索-详情", "main main header"),
    "d_headerKicker": ("07-线索-详情", "main main header > p"),
    "d_headerInner": ("07-线索-详情", "main main header > div"),
    "d_titleRow": ("07-线索-详情", "main main header > div > div"),
    "d_backButton": ("07-线索-详情", "main main header [aria-label=返回]"),
    "d_titleWrap": ("07-线索-详情", "main main header > div > div > div.min-w-0"),
    "d_title": ("07-线索-详情", "main main header [role=heading]"),
    "d_titleEdit": ("07-线索-详情", "main main header [role=heading] [data-edit-trigger]"),
    "d_titleSep": ("07-线索-详情", "main main header [role=heading] > span[aria-hidden]"),
    "d_moreButton": ("07-线索-详情", "main main header [aria-haspopup=menu]"),
    "d_chips": ("07-线索-详情", "main main header > div > div:nth-of-type(2)"),
    "d_convertButton": ("07-线索-详情", "main main header > div > div:nth-of-type(2) > button"),
    "d_aside": ("07-线索-详情", "main main section.flex.min-w-0"),
    "d_asideStack": ("07-线索-详情", "main main section.flex.min-w-0 > div"),
    "d_card": ("07-线索-详情", "main main section.flex.min-w-0 > div > section"),
    "d_cardH": ("07-线索-详情", "main main section.flex.min-w-0 > div > section > h3"),
    "d_cardFold": ("07-线索-详情", "main main section.flex.min-w-0 > div > section > h3 > button"),
    "d_row": ("07-线索-详情", "main main section.flex.min-w-0 dl > div"),
    "d_dt": ("07-线索-详情", "main main section.flex.min-w-0 dl dt"),
    "d_dtText": ("07-线索-详情", "main main section.flex.min-w-0 dl dt > span"),
    "d_dd": ("07-线索-详情", "main main section.flex.min-w-0 dl dd"),
    "d_ddRow": ("07-线索-详情", "main main section.flex.min-w-0 dl dd > div"),
    "d_editTrigger": ("07-线索-详情", "main main section.flex.min-w-0 dl dd [data-edit-trigger]"),
    "d_readonly": ("07-线索-详情", "main main section.flex.min-w-0 dl dd div.tabular-nums"),
    "d_tabsBar": ("07-线索-详情", "div.sticky.top-0"),
    "d_tabsLine": ("07-线索-详情", "div.sticky.top-0 > div"),
    "d_tabList": ("07-线索-详情", "div.sticky.top-0 [role=tablist]"),
    "d_tabOn": ("07-线索-详情", "div.sticky.top-0 [role=tab][aria-selected=true]"),
    "d_tabOff": ("07-线索-详情", "div.sticky.top-0 [role=tab][aria-selected=false]"),
    "d_tabCount": ("07-线索-详情", "div.sticky.top-0 [role=tab] span"),
    "d_feed": ("07-线索-详情", "div.sticky.top-0 + div"),
    "d_composer": ("07-线索-详情", "div.sticky.top-0 + div > div > div"),
    "d_composerRow": ("07-线索-详情", "div.sticky.top-0 + div > div > div > div"),
    "d_avatar": ("07-线索-详情", "div.sticky.top-0 + div > div > div > div > span"),
    "d_composerInput": ("07-线索-详情", "div.sticky.top-0 + div textarea"),
    "t_list": ("09-公司-详情", "ol.relative"),
    "t_item": ("09-公司-详情", "ol.relative > li"),
    "t_rail": ("09-公司-详情", "ol.relative > li > div:nth-of-type(1)"),
    "t_railIcon": ("09-公司-详情", "ol.relative > li > div:nth-of-type(1) > span:nth-of-type(1)"),
    "t_railLine": ("09-公司-详情", "ol.relative > li > div:nth-of-type(1) > span:nth-of-type(2)"),
    "t_body": ("09-公司-详情", "ol.relative > li > div.pb-3"),
    "t_commentCard": ("09-公司-详情", "ol.relative > li > div.rounded-xl"),
    "t_line": ("09-公司-详情", "ol.relative > li div.group\\/comment"),
    "t_lineText": ("09-公司-详情", "ol.relative > li div.group\\/comment > span"),
    "t_actor": ("09-公司-详情", "ol.relative > li div.group\\/comment > span > span.font-semibold"),
    "t_time": ("09-公司-详情", "ol.relative > li time"),
    "t_avatarSm": ("09-公司-详情", "ol.relative > li div.rounded-xl span.rounded-full"),
    "t_replyButton": ("09-公司-详情", "ol.relative > li div.rounded-xl button[data-slot=button]"),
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
