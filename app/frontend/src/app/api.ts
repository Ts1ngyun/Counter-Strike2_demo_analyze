
const english = () => (typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en'));
const msg = (zh: string, en: string) => english() ? en : zh;
const CJK = /[\u4e00-\u9fff]/;
const serverErrors: Record<string, string> = {
  "SteamID 必须为非零十进制字符串": "Enter a nonzero SteamID as decimal digits.",
  "Z 下限必须小于上限": "The lower Z bound must be below the upper bound.",
  "书签 tick 不在所选回合": "Choose a bookmark tick inside the selected round.",
  "书签不存在": "This bookmark no longer exists.",
  "事实路径不在应用事实目录": "The fact cache is outside the application’s fact directory.",
  "任务不存在": "Job not found.",
  "任务尚未产生结果": "This job has no results yet.",
  "任务结果文件已不存在": "The saved result file is missing. Reanalyze the original recording.",
  "保存日期必须为有限 Unix 时间戳": "The saved date must be a finite Unix timestamp.",
  "保存日期起点不能晚于终点": "The start date must be on or before the end date.",
  "保留任务与存档 demo 不匹配": "The stored job belongs to a different recording.",
  "单场最多 2000 个书签": "This match already has 2,000 bookmarks. Remove one before adding another.",
  "单文件上限 8 GiB": "Choose a recording no larger than 8 GiB.",
  "单次回放范围过长，请指定较短 tick 区间": "Select a shorter tick range for replay.",
  "只支持 json/csv/html": "Choose JSON, CSV or HTML.",
  "回合不存在": "The selected round does not exist.",
  "回收记录中没有此书签": "This bookmark is no longer in the local trash.",
  "回放缓存不完整，请在回放页从原录像恢复": "The replay cache is incomplete. Open Replay to rebuild it from the original recording.",
  "图层或阵营无效": "Choose a valid map layer and side.",
  "地图/版本分组不属于此玩家": "This map and version group is unavailable for the selected player.",
  "坐标必须为有限数值": "Enter finite coordinates.",
  "存档不存在": "Archive not found.",
  "存档条目不存在": "Archive entry not found.",
  "存档条目已更改，请重试": "The archive entry changed. Reload the entry and try again.",
  "当前结果没有首枪交火统计，请重新分析并启用交战复盘": "Reanalyze with Combat review enabled to see first-shot encounters.",
  "必须提供有效的四边坐标": "Enter valid coordinates for all four edges.",
  "所选 SteamID 不在这场比赛中": "That SteamID is not in this match.",
  "所选文件与原录像的 SHA-256 不同，请选择同一份录像": "The SHA-256 differs. Choose the same original recording.",
  "所选玩家不在此存档中": "The selected player is not in this archive.",
  "数据超出回放上限，请缩短 tick 范围": "This replay contains too much data for one request. Select a shorter tick range.",
  "整场纯近战对局不能收录到档案；请分析正式比赛": "Melee-only matches are excluded from archives. Choose a competitive match.",
  "文件为空或已截断": "The recording is empty or incomplete. Check that the .dem has finished downloading or recording.",
  "无该模块结果": "This result has no data for the selected module.",
  "时间范围无效": "Choose a valid time range.",
  "未知数据表": "Unknown data table.",
  "正式回合号与内部编号不能同时筛选": "Filter by either the official round number or the recording index.",
  "没有对应复盘证据": "No matching review evidence was found.",
  "片段结束 tick 无效": "Choose a valid end tick for this clip.",
  "玩家不在此 Demo 中": "The selected player is not in this recording.",
  "玩家不在此 demo 中": "The selected player is not in this recording.",
  "玩家不在这场比赛中": "The selected player is not in this match.",
  "目录选择器已打开": "The folder picker is already open. Choose a folder in that window.",
  "结果尚未就绪": "The result is not ready yet.",
  "结果路径不在应用数据目录": "The result is outside the application data directory.",
  "绘图最多 4000 个点": "The drawing can contain up to 4,000 points.",
  "证据不存在或已被移除": "This evidence is missing or has been removed.",
  "该历史版本不存在": "This saved revision does not exist.",
  "该文件仍有运行任务": "Wait for the running job for this file to finish.",
  "该玩家没有可保存的分析数据；请先为这个 ID 完成分析": "Analyze this SteamID before saving the selected player.",
  "该结果尚无交战复盘，请重新分析": "Reanalyze the recording to generate combat review.",
  "该结果未包含单回合统计，请启用基础统计后重新分析": "Reanalyze with Basic match stats enabled to see per-round statistics.",
  "该结果未包含此玩家的分侧指标，请重新分析": "Reanalyze the recording to obtain side-specific metrics for this player.",
  "该结果未包含能力指标，请重新分析": "Reanalyze with Player abilities enabled.",
  "请输入存档名称": "Enter an archive name.",
  "请选择 .dem 原始文件": "Choose an original .dem recording.",
  "请重新选择同一份原始录像": "Choose the same original recording again.",
  "重复文件处理方式无效": "Choose a valid duplicate recording policy.",
  "非法哈希": "The recording fingerprint is invalid.",
  "非法文件哈希": "The file fingerprint is invalid.",
  "非法阵营；仅支持 both/T/CT": "Choose Both, T or CT.",
  "魔数不是 PBDEMS2": "Invalid CS2 demo header. Choose an original, extracted .dem recording.",
  "请选择应用数据目录以外的文件夹": "Choose a folder outside the application data directory.",
  "正在扫描目录": "A folder scan is running. Wait for it to finish and try again.",
  "此平台没有系统目录选择器": "Use Add multiple folder paths on this platform.",
  "索引中找不到该录像，请更新目录": "This recording is missing from the index. Refresh the folders.",
  "录像已移动或改变，请更新目录后重新选择": "The recording moved or changed. Refresh the folders and select it again.",
  "结果尚未生成": "The result is not ready yet.",
  "文件为空": "The file is empty.",
  "请求失败": "Request failed."
};

export function localizeError(detail: string, status: number): string {
  if (!english()) {
    if (detail === '魔数不是 PBDEMS2') return '文件头不是 CS2 录像格式。请选取解压后的 .dem 原片。';
    if (detail === '文件为空或已截断') return '录像为空或不完整。请确认录制或下载已完成。';
    return detail;
  }
  const invalidFolder = '请选择存在的绝对目录：';
  if (detail.startsWith(invalidFolder)) return 'Enter an absolute path to an existing folder. Check this path: ' + detail.slice(invalidFolder.length);
  if (!CJK.test(detail)) return detail;
  return serverErrors[detail] || `Request failed (HTTP ${status}).`;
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
