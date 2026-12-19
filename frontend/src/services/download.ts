import { request } from '@umijs/max';

/**
 * **下载文件的公共实现**（issue #434 · 任务/里程碑/项目/风险四个模块共用）。
 *
 * ## 为什么要有这一份
 *
 * 四个模块都要「导出 Excel」「下载导入模板」⇒ 都是「后端给一个 xlsx 流 ⇒
 * 浏览器把它存成文件」。
 *
 * ⚠️ **仓里原来没有这一份**（grep `responseType: 'blob'` / `content-disposition`
 *    = 0 命中）⇒ 四处各写一遍 blob → `<a download>` 的逻辑必然写歪
 *    （文件名取不到、URL 不 revoke、跨域时 Content-Disposition 读不到 …）
 *    ⇒ 抽在这里 ⇒ **四个模块复用同一份**。
 *
 * ## 两个关键事实
 *
 * 1. **后端给的是 xlsx，不是 CSV** ⇒ 文件名一律 `.xlsx`，UI 文案写「导出 Excel」。
 * 2. **文件名优先从 `Content-Disposition` 取**，取不到就用**兜底名** ——
 *    跨域时后端没 expose 这个响应头（只有「下载模板」那个端点 expose 了）
 *    ⇒ JS 读不到 `content-disposition` ⇒ 兜底名必须存在。
 */

/** 下载下来的文件：内容 + 文件名。 */
export interface DownloadedFile {
  /** 文件内容（后端给的 xlsx 流） */
  blob: Blob;
  /** 文件名（来自 `Content-Disposition`；取不到时是兜底名） */
  filename: string;
}

/** 发「取文件」请求时的选项（目前只有 POST + query 参数两种用法）。 */
export interface FileRequestOptions {
  method: 'GET' | 'POST';
  /** query 参数（导出的筛选条件走这里） */
  params?: Record<string, unknown>;
}

/**
 * 从 `Content-Disposition` 里取文件名。
 *
 * ⚠️ **两种写法都要认**：
 * - `attachment; filename=module_pm_task.xlsx`（普通）
 * - `attachment; filename*=UTF-8''%E4%BB%BB%E5%8A%A1...xlsx`（RFC 5987，
 *   后端「下载模板」端点就是 `urllib.parse.quote` 出来的中文名 ⇒ 要 decode）
 *
 * @param header `Content-Disposition` 响应头（没有就 undefined）
 * @param fallback 取不到名字时的兜底名
 */
export function filenameFromContentDisposition(
  header: string | undefined | null,
  fallback: string,
): string {
  if (!header) return fallback;

  // `filename*=UTF-8''xxx` ⇒ 前面那段字符集声明不算文件名
  const star = /filename\*\s*=\s*(?:[^']*'[^']*')?([^;]+)/i.exec(header);
  // `filename=xxx`（可带引号）
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);

  const raw = (star?.[1] ?? plain?.[1] ?? '').trim();
  if (!raw) return fallback;

  const name = raw.replace(/^["']|["']$/g, '');
  try {
    return decodeURIComponent(name);
  } catch {
    // 不是合法的百分号编码 ⇒ 原样用（总比抛异常好）
    return name;
  }
}

/**
 * 发一个「取文件」的请求 ⇒ 拿到 blob + 文件名。
 *
 * ⚠️ **`getResponse: true`**：要读响应头（`Content-Disposition`）⇒ 不能只要 body。
 * ⚠️ **`responseType: 'blob'`**：后端给的是二进制流，不是 JSON 信封。
 *
 * @param url 接口地址（用 `services/api/pm/paths.ts` 的前缀常量拼）
 * @param options 方法与 query 参数
 * @param fallbackFilename 取不到 `Content-Disposition` 时的兜底文件名
 */
export async function requestFile(
  url: string,
  options: FileRequestOptions,
  fallbackFilename: string,
): Promise<DownloadedFile> {
  const response = await request<Blob>(url, {
    ...options,
    responseType: 'blob',
    getResponse: true,
  } as const);

  const headers = response.headers as Record<string, unknown> | undefined;
  const disposition = headers?.['content-disposition'];

  return {
    blob: response.data,
    filename: filenameFromContentDisposition(
      typeof disposition === 'string' ? disposition : undefined,
      fallbackFilename,
    ),
  };
}

/**
 * 把 blob 交给浏览器下载。
 *
 * ⚠️ **URL 要 revoke**：不 revoke ⇒ blob 一直占着内存（导出大表时更明显）。
 */
export function triggerDownload(file: DownloadedFile): void {
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
