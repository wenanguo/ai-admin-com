import type {
  MilestoneFilterValues,
  UseMilestoneFiltersOptions,
} from './useMilestoneFilters';

/**
 * **里程碑筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * ## 为什么要落 URL
 *
 * 筛选条件要**刷新后还在**、链接**可分享** ⇒ 得有个能持久化的地方
 * ⇒ 页面本来就在 URL 上 ⇒ 顺带白拿这两件事。
 *
 * ## 参数名
 *
 * 与 `useMilestoneFilters` 的键名**一一对应**（`name` / `status_code`）
 * ⇒ URL 上的参数名 = 筛选字段名 ⇒ 读写不用翻译表。
 *
 * ⚠️ **里程碑的筛选是后端筛**（`MilestoneListParams`）⇒ URL 上的参数名对应的是
 *    「**筛选项**」（`name` = 关键词 · `status_code` = 状态）⇒ **不是**筛选结果。
 *
 * ⚠️ **只写已生效的条件**：草稿（面板里改了还没点「确定」）**不写**
 *    ⇒ URL 上永远只有「真的在筛」的东西。
 */
export type MilestoneFilterInitial = NonNullable<
  UseMilestoneFiltersOptions['initial']
>;

/** URL 参数名 ⇒ 筛选字段名（一一对应 ⇒ 没有翻译表） */
export const MILESTONE_FILTER_QUERY_KEYS = {
  name: 'name',
  status_code: 'status_code',
} as const;

/**
 * 读：URL ⇒ 初始条件。
 *
 * ⚠️ URL 上没有 ⇒ **不出现这个键**（不是 `undefined` 值）
 *    ⇒ 与「空值 ⇒ 不参与筛选」的语义一致。
 */
export function parseMilestoneFilterParams(
  params: URLSearchParams,
): MilestoneFilterInitial {
  const keyword = params.get(MILESTONE_FILTER_QUERY_KEYS.name) ?? '';
  const applied: MilestoneFilterValues = {};

  const status = params.get(MILESTONE_FILTER_QUERY_KEYS.status_code);
  if (status) applied.status_code = status;

  return { keyword, applied };
}

/** 写：已生效条件 ⇒ URL 参数（**就地改**传进来的那份） */
export function writeMilestoneFilterParams(
  params: URLSearchParams,
  next: { keyword: string; applied: MilestoneFilterValues },
): URLSearchParams {
  const setOrDelete = (key: string, value: string | undefined) => {
    if (value === undefined || value === null || value === '') {
      params.delete(key);
      return;
    }
    params.set(key, String(value));
  };

  setOrDelete(MILESTONE_FILTER_QUERY_KEYS.name, next.keyword);
  setOrDelete(MILESTONE_FILTER_QUERY_KEYS.status_code, next.applied.status_code);

  return params;
}
