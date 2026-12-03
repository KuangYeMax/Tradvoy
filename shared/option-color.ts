// 固定主题颜色，不接收自定义 CSS 字符串。
export const optionColors = ["gray", "blue", "green", "orange", "red", "purple"] as const;
export type OptionColor = (typeof optionColors)[number];
