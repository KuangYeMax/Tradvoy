const wordBreak = /[\s,，、;；/|()（）[\]【】%_\\]+/u;
const MAX_WORDS = 8;

/** 复用已有检索规则；严格复刻的列表先按原始词数截断，再去重执行。 */
export function searchWords(query: string, countRepeatedWords = false): string[] {
  const words = query
    .split(wordBreak)
    .map((word) => word.trim())
    .filter(Boolean);
  return countRepeatedWords ? [...new Set(words.slice(0, MAX_WORDS))] : [...new Set(words)].slice(0, MAX_WORDS);
}
