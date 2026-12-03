// CRM 展示/保存规则：已确定的格式才折叠，不能识别的备注和短号不猜地区。
const CN_MOBILE = /^1[3-9]\d{9}$/;
const FORMATTED = /^(?:0\d{2,3}-\d{7,8}|\+(?!86)\d{6,15}|\d{5,12})(?:-\d{1,6})?$/;
const EXT = /(?:转|分机|ext\.?|x|#)\s*(\d{1,6})$/i;

function withAreaCode(digits: string): string {
  if (digits[0] !== "0" || digits.length < 10 || digits.length > 12) return digits;
  const width = digits[1] === "1" || digits[1] === "2" ? 3 : 4;
  return [digits.slice(0, width), digits.slice(width)].join("-");
}

export function normalizePhone(input: string): string {
  const original = input.trim();
  if (!original || (FORMATTED.test(original) && !CN_MOBILE.test(original.startsWith("86") ? original.slice(2) : ""))) return original;
  const ext = original.match(EXT);
  const main = (ext ? original.slice(0, ext.index) : original).trim();
  if (/[^0-9\s+().–—/-]/u.test(main)) return original;
  const digits = main.replace(/[^0-9]/g, "");
  if (digits.length < 5) return original;

  const prefix = digits.startsWith("86") && main.startsWith("+") ? 2 : digits.startsWith("0086") ? 4 : 0;
  // 加号后的国际号码不猜国家或移除前导数字。
  if (main.startsWith("+") && !prefix) return "+" + digits + (ext ? "-" + ext[1] : "");
  let national = prefix ? digits.slice(prefix) : digits;
  if (!prefix && digits.startsWith("86") && CN_MOBILE.test(digits.slice(2))) national = digits.slice(2);
  if (!CN_MOBILE.test(national) && prefix && !national.startsWith("0")) national = "0" + national;
  return withAreaCode(national) + (ext ? "-" + ext[1] : "");
}
