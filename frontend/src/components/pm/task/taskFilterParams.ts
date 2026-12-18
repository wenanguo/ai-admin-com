import type { TaskFilterInitial, TaskFilterValues } from './useTaskFilters';

/**
 * **筛选条件 ⇄ URL 参数** 的转换（issue #418）。
 *
 * ## 为什么落 URL
 *
 * 筛选条件要**跨视图保留**（列表 → 甘特 → 看板 都在同一份条件上）
 * ⇒ 状态得放在**三个视图之上**的地方。
 *
 * ⚠️ 但「三个视图之上」还只是**运行时**的状态 ⇒ 刷新页面就没了
 * ⇒ 落到 **URL query** 上（视图本来就在 URL 上 ⇒ 顺带白拿「刷新保留」
 * 与「可分享的链接」两件事）。
 *
 * ## 参数名
 *
 * 与 `filterTasks` 的字段名**一一对应**（`title` / `status_code` / …）
 * ⇒ URL 上的参数名 = 筛选字段名 ⇒ 读写不用翻译表。
 *
 * ⚠️ **只写已生效的条件**：草稿（面板里改了还没点「确定」）**不写**
 * ⇒ URL 上永远只有「真的在筛」的东西。
 */

/** URL 参数名 ⇒ 筛选字段名（一一对应 ⇒ 没有翻译表） */
export const TASK_FILTER_QUERY_KEYS = {
  title: 'title',
  status_code: 'status_code',
  priority_code: 'priority_code',
  type_code: 'type_code',
  project_id: 'project_id',
  assignee_id: 'assignee_id',
} as const;

/**
 * 读：URL ⇒ 初始条件。
 *
 * ⚠️ **数字字段转成数字**（`project_id` / `assignee_id`）
 *    ⇒ 面板里的下拉（`Select` 的 value 是数字）才认得。
 *
 * ⚠️ URL 上没有 ⇒ **不出现这个键**（不是 `undefined` 值）
 *    ⇒ 与 `filterTasks` 的「空值 ⇒ 不参与筛选」语义一致。
 */
export function parseTaskFilterParams(
  params: URLSearchParams,
): TaskFilterInitial {
  const keyword = params.get(TASK_FILTER_QUERY_KEYS.title) ?? '';
  const applied: TaskFilterValues = {};

  const status = params.get(TASK_FILTER_QUERY_KEYS.status_code);
  if (status) applied.status_code = status;

  const priority = params.get(TASK_FILTER_QUERY_KEYS.priority_code);
  if (priority) applied.priority_code = priority;

  const type = params.get(TASK_FILTER_QUERY_KEYS.type_code);
  if (type) applied.type_code = type;

  const projectId = params.get(TASK_FILTER_QUERY_KEYS.project_id);
  if (projectId) applied.project_id = Number(projectId);

  const assigneeId = params.get(TASK_FILTER_QUERY_KEYS.assignee_id);
  if (assigneeId) applied.assignee_id = Number(assigneeId);

  return { keyword, applied };
}

/** 写：已生效条件 ⇒ URL 参数（**就地改**传进来的那份） */
export function writeTaskFilterParams(
  params: URLSearchParams,
  next: { keyword: string; applied: TaskFilterValues },
): URLSearchParams {
  const setOrDelete = (key: string, value: string | number | undefined) => {
    if (value === undefined || value === null || value === '') {
      params.delete(key);
      return;
    }
    params.set(key, String(value));
  };

  setOrDelete(TASK_FILTER_QUERY_KEYS.title, next.keyword);
  setOrDelete(
    TASK_FILTER_QUERY_KEYS.status_code,
    next.applied.status_code,
  );
  setOrDelete(
    TASK_FILTER_QUERY_KEYS.priority_code,
    next.applied.priority_code,
  );
  setOrDelete(TASK_FILTER_QUERY_KEYS.type_code, next.applied.type_code);
  setOrDelete(TASK_FILTER_QUERY_KEYS.project_id, next.applied.project_id);
  setOrDelete(TASK_FILTER_QUERY_KEYS.assignee_id, next.applied.assignee_id);

  return params;
}
