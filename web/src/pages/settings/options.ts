// 设置页下拉选项：语言、时区、币种。
export const localeOptions: [string, string][] = [
  ["zh-CN", "简体中文"],
  ["zh-TW", "繁體中文"],
  ["en-US", "English"],
  ["ja-JP", "日本語"],
  ["ko-KR", "한국어"],
  ["de-DE", "Deutsch"],
  ["fr-FR", "Français"],
  ["es-ES", "Español"],
  ["pt-BR", "Português"],
  ["ru-RU", "Русский"],
  ["id-ID", "Bahasa Indonesia"],
  ["vi-VN", "Tiếng Việt"],
];
export const currencyOptions = ["CNY", "USD", "EUR", "GBP", "JPY", "HKD", "RUB", "BRL", "AED", "INR", "KRW", "AUD", "CAD", "SGD"];
export const timeZoneOptions: string[] = ["UTC", ...Intl.supportedValuesOf("timeZone")];
