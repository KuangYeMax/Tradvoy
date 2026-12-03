export const savedViewIcons = ["bookmark", "star", "tag", "calendar", "users", "funnel", "list", "briefcase"] as const;
export type SavedViewIcon = (typeof savedViewIcons)[number];

export const savedViewIcon = (value: string): SavedViewIcon => savedViewIcons.find((icon) => icon === value) ?? "bookmark";
