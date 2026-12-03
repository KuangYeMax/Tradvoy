// 请求 schema 的错误详情：路径保持 API 字段名，中文提示说清如何改，不回显输入。
import type { z } from "./openapi.ts";

export function validationMessage(issue: z.ZodIssue, locale: string): string {
  if (!locale.toLowerCase().startsWith("zh")) return issue.message;
  const field = issue.path.at(-1);
  if (field === "amount" && issue.code === "invalid_union") return "金额必须是大于或等于 0 的数字。";
  switch (issue.code) {
    case "invalid_type":
      return "请填写此字段，并检查数据类型是否正确。";
    case "invalid_value":
      return "请选择一个有效选项。";
    case "too_big":
    case "too_small": {
      const tooBig = issue.code === "too_big";
      const unit = issue.origin === "string" ? "个字符" : issue.origin === "array" ? "项" : "";
      const value = tooBig ? issue.maximum : issue.minimum;
      return `请填写${tooBig ? "不超过" : "不少于"} ${String(value)} ${unit}的值。`;
    }
    case "invalid_format":
      if (issue.format === "email") return "请填写有效的邮箱地址，例如 name@example.com。";
      if (issue.format === "url") return "请填写以 https:// 或 http:// 开头的完整网址。";
      if (issue.format === "uuid") return "请重新选择有效的关联记录或选项。";
      if (issue.format === "date") return "请按 年-月-日 填写有效日期。";
      if (issue.format === "datetime") return "请填写包含时区的有效日期和时间。";
      if (field === "country") return "请填写两位大写国家代码，例如 CN。";
      return "格式不正确，请按字段提示填写。";
    case "unrecognized_keys":
      return "请求中有不支持的字段，请删除后重试。";
    default:
      return "填写内容不符合要求，请检查后重试。";
  }
}
