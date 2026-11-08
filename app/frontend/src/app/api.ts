
const english = () => (typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en'));
const msg = (zh: string, en: string) => english() ? en : zh;
const CJK = /[\u4e00-\u9fff]/;
function localizeError(detail: string, status: number): string {
  if (!english() || !CJK.test(detail)) return detail;
  const known: [RegExp, string][] = [
    [/存档不存在/, 'Archive not found'],
    [/所选 SteamID 不在这场比赛中/, 'That SteamID is not in this match'],
    [/任务不存在/, 'Job not found'],
    [/结果尚未生成/, 'Result is not ready yet'],
    [/文件为空/, 'The file is empty'],
    [/请求失败/, 'Request failed'],
  ];
  for (const [pattern, text] of known) if (pattern.test(detail)) return text;
  return `Request failed (HTTP ${status}). Details are in the local server log.`;
}

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function readError(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  if (!text) return msg('请求失败（' + response.status + '）', 'Request failed (' + response.status + ')');
  try {
    const body = JSON.parse(text);
    if (typeof body?.detail === 'string') return body.detail;
    if (body?.detail) return JSON.stringify(body.detail);
    return text.slice(0, 600);
  } catch {
    return text.slice(0, 600);
  }
}

export async function api(path: string, options?: RequestInit): Promise<any> {
  const response = await fetch('/api' + path, options);
  if (!response.ok) throw new ApiError(response.status, localizeError(await readError(response), response.status));
  if (response.status === 204) return null;
  return response.json();
}

export type UploadTicket = {duplicate?: boolean; uploaded_bytes?: number; id?: string; [key: string]: any};

export function uploadDemo(file: File, config: {modules: string[]; parameters: object; players: string[]}, onProgress: (fraction: number) => void, options: {signal?: AbortSignal; duplicatePolicy?: 'reuse' | 'reanalyze'} = {}): Promise<UploadTicket> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    if (options.signal?.aborted) { reject(new DOMException(msg('上传已取消','Upload cancelled'), 'AbortError')); return; }
    const abort = () => request.abort();
    options.signal?.addEventListener('abort', abort, {once: true});
    request.onloadend = () => options.signal?.removeEventListener('abort', abort);
    request.timeout = 30 * 60 * 1000;
    request.ontimeout = () => reject(new ApiError(0, msg('上传超时，请重试。','Upload timed out; retry.')));
    request.open('POST', '/api/upload');
    request.responseType = 'text';
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onerror = () => reject(new ApiError(0, msg('上传连接中断，请重试。','Upload connection interrupted; retry.')));
    request.onabort = () => reject(new ApiError(0, msg('上传已取消。','Upload cancelled.')));
    request.onload = () => {
      let body: any = null;
      try {
        body = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        body = null;
      }
      if (request.status >= 200 && request.status < 300) {
        onProgress(1);
        resolve(body || {});
        return;
      }
      const detail = typeof body?.detail === 'string' ? body.detail : body?.detail ? JSON.stringify(body.detail) : (request.responseText || msg('上传失败（' + request.status + '）', 'Upload failed (' + request.status + ')'));
      reject(new ApiError(request.status, localizeError(String(detail).slice(0, 600), request.status)));
    };
    const form = new FormData();
    form.append('file', file);
    form.append('config', JSON.stringify(config));
    form.append('duplicate_policy', options.duplicatePolicy || 'reuse');
    request.send(form);
  });
}

export function abortable(promise: Promise<any>, signal: AbortSignal): Promise<any> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('aborted', 'AbortError'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
    promise.then(value => {
      signal.removeEventListener('abort', abort);
      resolve(value);
    }, error => {
      signal.removeEventListener('abort', abort);
      reject(error);
    });
  });
}
