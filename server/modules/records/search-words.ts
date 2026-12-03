const wordBreak = /[\s,，、;；/|()（）[\]【】%_\\]+/u;

/** 对标的关键词分隔规则；只取首八个词，去重避免重复建候选。 */
export const searchWords = (query: string): string[] =>
  [
    ...new Set(
      query
        .split(wordBreak)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 8);
