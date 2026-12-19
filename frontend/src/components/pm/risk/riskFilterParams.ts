import type {
  RiskFilterValues,
  UseRiskFiltersOptions,
} from './useRiskFilters';

/**
 * **风险筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * ## 为什么要落 URL
 *
 * 筛选条件要**刷新后还在**、链接**可分享** ⇒ 得有个能持久化的地方
 * ⇒ 页面本来就在 URL 上 ⇒ 顺带白拿这两件事。
 *
 * ## 参数名
 *
 * 与 `useRiskFilters` 的键名**一一对应**（`title` / `project_id` /
 * `category_code` / `status_code` / `owner_id`）⇒ 没有翻译表。
 *
 * ⚠️ **风险的筛选是后端筛**（`RiskListParams`）⇒ URL 上的参数名对应的是
 *    「**筛选项**」（`title` = 关键词）⇒ **不是**筛选结果。
 *
 * ⚠️ **只写已生效的条件**：草稿**不写**。
 */
export type RiskFilterInitial = NonNullable<UseRiskFiltersOptions['initial']>;

/** URL 参数名 ⇒ 筛选字段名（一一对应 ⇒ 没有翻译表） */
export const RISK_FILTER_QUERY_KEYS = {
  title: 'title',
  project_id: 'project_id',
  category_code: 'category_code',
  status_code: 'status_code',
  owner_id: 'owner_id',
} as const;

/**
 * 读：URL ⇒ 初始条件。
 *
 * ⚠️ **数字字段转成数字**（`project_id` / `owner_id`）
 *    ⇒ 面板里的下拉（`Select` 的 value 是数字）才认得。
 */
export function parseRiskFilterParams(
  params: URLSearchParams,
): RiskFilterInitial {
  const keyword = params.get(RISK_FILTER_QUERY_KEYS.title) ?? '';
  const applied: RiskFilterValues = {};

  const projectId = params.get(RISK_FILTER_QUERY_KEYS.project_id);
  if (projectId) applied.project_id = Number(projectId);

  const category = params.get(RISK_FILTER_QUERY_KEYS.category_code);
  if (category) applied.category_code = category;

  const status = params.get(RISK_FILTER_QUERY_KEYS.status_code);
  if (status) applied.status_code = status;

  const ownerId = params.get(RISK_FILTER_QUERY_KEYS.owner_id);
  if (ownerId) applied.owner_id = Number(ownerId);

  return { keyword, applied };
}

/** 写：已生效条件 ⇒ URL 参数（**就地改**传进来的那份） */
export function writeRiskFilterParams(
  params: URLSearchParams,
  next: { keyword: string; applied: RiskFilterValues },
): URLSearchParams {
  const setOrDelete = (key: string, value: string | number | undefined) => {
    if (value === undefined || value === null || value === '') {
      params.delete(key);
      return;
    }
    params.set(key, String(value));
  };

  setOrDelete(RISK_FILTER_QUERY_KEYS.title, next.keyword);
  setOrDelete(RISK_FILTER_QUERY_KEYS.project_id, next.applied.project_id);
  setOrDelete(RISK_FILTER_QUERY_KEYS.category_code, next.applied.category_code);
  setOrDelete(RISK_FILTER_QUERY_KEYS.status_code, next.applied.status_code);
  setOrDelete(RISK_FILTER_QUERY_KEYS.owner_id, next.applied.owner_id);

  return params;
}
