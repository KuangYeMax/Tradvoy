// 调接口的唯一入口：带 Cookie、JSON、语言；失败统一抛 ApiError（code 与服务端错误码表一致，message 已按语言给出）。
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), "accept-language": navigator.language || "zh-CN" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; details?: { path: string; message: string }[] } } | undefined)?.error;
    throw new ApiError(res.status, e?.code ?? "INTERNAL", e?.message ?? "服务暂时不可用，请稍后再试", e?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};

/** 上传文件（multipart），返回附件 id。 */
export async function upload(file: File, object: string): Promise<{ id: string }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("object", object);
  const res = await fetch("/v1/attachments", { method: "POST", body: fd, credentials: "same-origin" });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "INTERNAL", data?.error?.message ?? "上传失败");
  return data.data;
}
