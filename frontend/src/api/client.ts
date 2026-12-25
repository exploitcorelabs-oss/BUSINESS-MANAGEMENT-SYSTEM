import { getLang, tr } from '../i18n/core';
import type { ApiErrorBody } from './types';

const TOKEN_KEY = 'bms.token';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body?: ApiErrorBody;

  constructor(status: number, code: string, message: string, body?: ApiErrorBody) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }

  fieldError(field: string): string | undefined {
    return this.body?.fieldErrors?.find((f) => f.field === field)?.message;
  }
}

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
}

/** remember keeps the sign-in after the browser is closed; without it the sign-in ends with the browser session. */
export function setToken(token: string | null, remember = localStorage.getItem(TOKEN_KEY) !== null) {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
}

let branchId: number | null = null;

/** The branch the user is working in; null shows every branch they may see. */
export function setRequestBranch(id: number | null) {
  branchId = id;
}

function authHeaders(): Record<string, string> {
  // The server translates error messages into the language sent here.
  const headers: Record<string, string> = { 'Accept-Language': getLang() };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (branchId !== null) headers['X-Branch-Id'] = String(branchId);
  return headers;
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { Accept: 'application/json', ...authHeaders() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(withQuery(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', tr('Cannot reach the server. Check the connection and try again.'));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiErrorBody>;
    if (res.status === 401 && token && onUnauthorized) onUnauthorized();
    throw new ApiError(
      res.status,
      err.code ?? 'HTTP_' + res.status,
      err.message ?? tr('Request failed ({status})', { status: res.status }),
      data as ApiErrorBody,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

/** Downloads a CSV (or other file) from an authenticated endpoint. */
export async function download(path: string, query: Query, fallbackName: string) {
  const res = await fetch(withQuery(path, query), { headers: authHeaders() });
  if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', tr('The export could not be downloaded'));
  const disposition = res.headers.get('Content-Disposition') ?? '';
  saveFile(await res.blob(), /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName);
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return tr('Something went wrong');
}
