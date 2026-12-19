import { request } from '@umijs/max';
import type { ApiResponse } from '@/services/types';
import { type DownloadedFile, requestFile } from '@/services/download';

/**
 * **PM 四模块（任务 / 里程碑 / 项目 / 风险）的导入导出共用实现**（issue #434）。
 *
 * 四个模块的三个端点**完全同构**（只有前缀与文件名不同）⇒ 公共逻辑放这里，
 * 各模块的 service 文件只留**三个具名函数**（`exportTasks` / `importTasks` /
 * `downloadTaskTemplate` …）⇒ 行为一致，改一处四个模块一起改。
 *
 * ## 三个端点的关键事实（后端 `app/plugin/module_pm_project` 与 `module_pm_risk` 下的 controller 实查）
 *
 * | 动作 | 端点 | 方法 | 参数怎么走 | 返回 |
 * | ---- | ---- | ---- | ---------- | ---- |
 * | 导出 | `<prefix>/export` | **POST** | **query 参数**（不是 body！） | xlsx 流 |
 * | 导入 | `<prefix>/import` | POST | **multipart/form-data**（字段名 `file`） | `ResponseSchema[str]` |
 * | 模板 | `<prefix>/download/template` | POST | 无 | xlsx 流 |
 *
 * ⚠️ **导出是 POST** ⇒ 筛选条件只能走 **query 参数**（axios 的 `params`）
 *    ⇒ 前端把**当前的筛选条件**原样带上去 ⇒ 导出的行 = 当前筛选条件下的**全部**行
 *    （后端 export 走的是 `list_service` 而不是分页的 `page_service` ⇒ 不受前端分页影响）。
 */

/**
 * 去掉空值（`undefined` / `null` / 空串）。
 *
 * ⚠️ **为什么必须去**：前端的筛选条件里，空关键词是**空串**（不是 undefined）
 *    ⇒ 直接发过去会变成 `?title=` ⇒ 后端拿到的是「有这个条件但值是空」
 *    ⇒ 语义不对（后端虽然会跳过空串，但请求体/URL 里带着它就是误导）。
 */
export function pruneEmptyParams<T extends Record<string, unknown>>(
  params: T,
): T {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    next[key] = value;
  }
  return next as T;
}

/**
 * 导出：POST + **query 参数** ⇒ 拿到 xlsx。
 *
 * @param prefix 模块前缀（`services/api/pm/paths.ts` 里的常量）
 * @param params 当前的筛选条件（后端 query 参数，字段名一一对应）
 * @param fallbackFilename 读不到 `Content-Disposition` 时的兜底文件名
 */
export async function exportModule(
  prefix: string,
  params: Record<string, unknown>,
  fallbackFilename: string,
): Promise<DownloadedFile> {
  return requestFile(
    `${prefix}/export`,
    { method: 'POST', params: pruneEmptyParams(params) },
    fallbackFilename,
  );
}

/**
 * 导入：POST **multipart/form-data** ⇒ 后端返回导入结果（一个字符串）。
 *
 * ⚠️ **不手设 `Content-Type`** —— 浏览器要自己带 boundary
 *    （手设成 `multipart/form-data`（不带 boundary）⇒ 后端解析不出文件）。
 *
 * @param prefix 模块前缀
 * @param file 用户选的 `.xlsx` 文件
 */
export async function importModule(
  prefix: string,
  file: File,
): Promise<ApiResponse<string>> {
  const form = new FormData();
  form.append('file', file);
  return request<ApiResponse<string>>(`${prefix}/import`, {
    method: 'POST',
    data: form,
  });
}

/**
 * 下载导入模板：POST ⇒ 拿到后端给的**模板文件**（前端不拼模板）。
 *
 * @param prefix 模块前缀
 * @param fallbackFilename 读不到 `Content-Disposition` 时的兜底文件名
 */
export async function downloadTemplateModule(
  prefix: string,
  fallbackFilename: string,
): Promise<DownloadedFile> {
  return requestFile(
    `${prefix}/download/template`,
    { method: 'POST' },
    fallbackFilename,
  );
}
