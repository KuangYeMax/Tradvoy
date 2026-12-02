// 多语言（I18N）：i18next。简体中文和英文随包；其余 10 种语言文件到了再按需加载，缺的键回落到英文、再回落到中文。
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en-US.json";
import zh from "./locales/zh-CN.json";

const lazy = import.meta.glob<{ default: Record<string, unknown> }>(["./locales/*.json", "!./locales/zh-CN.json", "!./locales/en-US.json"]);

void i18n.use(initReactI18next).init({
  resources: { "zh-CN": { translation: zh }, "en-US": { translation: en } },
  lng: "zh-CN",
  fallbackLng: ["en-US", "zh-CN"],
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** 切换界面语言；没随包的语言先加载文件（没有文件就只用回落语言）。 */
export async function setLocale(lng: string): Promise<void> {
  if (!i18n.hasResourceBundle(lng, "translation")) {
    const load = lazy[`./locales/${lng}.json`];
    if (load) i18n.addResourceBundle(lng, "translation", (await load()).default);
  }
  if (i18n.language !== lng) await i18n.changeLanguage(lng);
}

export default i18n;
