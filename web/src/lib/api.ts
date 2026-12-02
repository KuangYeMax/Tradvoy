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

// 本标签页界面所示的公司。业务请求都带 X-Tenant-Id，服务端核对它等于会话当前公司（别的标签页切了公司，这里的读写会被拒绝而不是落错公司）。
// /v1/auth/* 不带：取身份、切公司、退出要在任何状态下都能用。
let boundTenant: string | null = null;
export const bindTenant = (id: string | null) => void (boundTenant = id);
export const boundTenantId = () => boundTenant;
export const TENANT_MISMATCH_EVENT = "tv:tenant-mismatch";

function tenantHeader(path: string): Record<string, string> {
  return boundTenant && !path.startsWith("/v1/auth/") ? { "x-tenant-id": boundTenant } : {};
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      "accept-language": navigator.language || "zh-CN",
      ...tenantHeader(path),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; details?: { path: string; message: string }[] } } | undefined)?.error;
    if (e?.code === "TENANT_MISMATCH") window.dispatchEvent(new Event(TENANT_MISMATCH_EVENT));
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
  fd.append("object", object); // 字段要排在文件前面（服务端流式接收，收到文件时先核对目标）
  fd.append("file", file);
  const res = await fetch("/v1/attachments", { method: "POST", body: fd, credentials: "same-origin", headers: tenantHeader("/v1/attachments") });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    if (data?.error?.code === "TENANT_MISMATCH") window.dispatchEvent(new Event(TENANT_MISMATCH_EVENT));
    throw new ApiError(res.status, data?.error?.code ?? "INTERNAL", data?.error?.message ?? "上传失败");
  }
  return data.data;
}
