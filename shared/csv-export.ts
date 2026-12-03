// 只为已接通、已验证的对象开放 CSV。
export const csvObjects = ["leads", "companies", "contacts", "opportunities"] as const;
export type CsvObject = (typeof csvObjects)[number];
export const csvMaxBytes = 32 * 1024 * 1024;
export const csvName = (object: CsvObject): `${CsvObject}.csv` => `${object}.csv`;
export const canExportCsv = (object: string): object is CsvObject => (csvObjects as readonly string[]).includes(object);
