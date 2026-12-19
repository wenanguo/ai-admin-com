import type {
  ProjectFilterValues,
  UseProjectFiltersOptions,
} from './useProjectFilters';

/**
 * **项目筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * ## 为什么要落 URL
 *
 * 筛选条件要**跨视图保留**（列表 ↔ 卡片）、**刷新后还在**、链接**可分享**
 * ⇒ 得有个能持久化的地方 ⇒ 页面本来就在 URL 上 ⇒ 顺带白拿后两件事。
 *
 * ## 参数名
 *
 * 与 `useProjectFilters` 的键名**一一对应**
 * （`keyword` / `status_code` / `priority_code` / `owner_id` / `code`）
 * ⇒ URL 上的参数名 = 筛选字段名 ⇒ 读写不用翻译表。
 *
 * ⚠️ 项目的关键词走**自己的参数 key**（`keyword`）—— 不与面板里的 `code` 打架
 *    （见 `./useProjectFilters.ts` 的说明）。
 *
 * ⚠️ **只写已生效的条件**：草稿**不写**。
 */
export type ProjectFilterInitial = NonNullable<
  UseProjectFiltersOptions['initial']
>;

/** URL 参数名 ⇒ 筛选字段名（一一对应 ⇒ 没有翻译表） */
export const PROJECT_FILTER_QUERY_KEYS = {
  keyword: 'keyword',
  status_code: 'status_code',
  priority_code: 'priority_code',
  owner_id: 'owner_id',
  code: 'code',
} as const;

/**
 * 读：URL ⇒ 初始条件。
 *
 * ⚠️ **数字字段转成数字**（`owner_id`）⇒ 面板里的下拉才认得。
 */
export function parseProjectFilterParams(
  params: URLSearchParams,
): ProjectFilterInitial {
  const keyword = params.get(PROJECT_FILTER_QUERY_KEYS.keyword) ?? '';
  const applied: ProjectFilterValues = {};

  const status = params.get(PROJECT_FILTER_QUERY_KEYS.status_code);
  if (status) applied.status_code = status;

  const priority = params.get(PROJECT_FILTER_QUERY_KEYS.priority_code);
  if (priority) applied.priority_code = priority;

  const ownerId = params.get(PROJECT_FILTER_QUERY_KEYS.owner_id);
  if (ownerId) applied.owner_id = Number(ownerId);

  const code = params.get(PROJECT_FILTER_QUERY_KEYS.code);
  if (code) applied.code = code;

  return { keyword, applied };
}

/** 写：已生效条件 ⇒ URL 参数（**就地改**传进来的那份） */
export function writeProjectFilterParams(
  params: URLSearchParams,
  next: { keyword: string; applied: ProjectFilterValues },
): URLSearchParams {
  const setOrDelete = (key: string, value: string | number | undefined) => {
    if (value === undefined || value === null || value === '') {
      params.delete(key);
      return;
    }
    params.set(key, String(value));
  };

  setOrDelete(PROJECT_FILTER_QUERY_KEYS.keyword, next.keyword);
  setOrDelete(PROJECT_FILTER_QUERY_KEYS.status_code, next.applied.status_code);
  setOrDelete(
    PROJECT_FILTER_QUERY_KEYS.priority_code,
    next.applied.priority_code,
  );
  setOrDelete(PROJECT_FILTER_QUERY_KEYS.owner_id, next.applied.owner_id);
  setOrDelete(PROJECT_FILTER_QUERY_KEYS.code, next.applied.code);

  return params;
}
