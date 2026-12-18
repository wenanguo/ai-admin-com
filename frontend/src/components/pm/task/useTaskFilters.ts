import { useCallback, useMemo, useRef, useState } from 'react';

/**
 * 任务列表的筛选状态。
 *
 * ⚠️ **语义照抄后端**（见 `filterTasks.ts`）：
 * - 白名单字段：`title` / `project_id` / `status_code` / `priority_code` / `type_code` / `assignee_id`；
 * - `title` 等 LIKE 字段是「大小写不敏感的包含」，其余是严格相等。
 * 本 hook **不发任何请求**，筛选在浏览器端做 ⇒ 语义与现有实现一致。
 *
 * ⚠️ **两段状态**：
 * - 关键词有「草稿 / 已生效」两段 ⇒ 点「查询」或回车才生效；
 * - 筛选条件有「草稿 / 已生效」两段 ⇒ 点「确定」才生效，点「重置」立即生效。
 *
 * ## 三个视图共用一份（issue #418）
 *
 * 这个 hook **只管状态**，不关心状态放在哪 ⇒ 上层（`TaskWorkspace`）把它
 * 提到三个视图之上 ⇒ 列表 / 看板 / 甘特共用同一份条件。
 *
 * - `initial`：从 URL 解析出来的初始条件（刷新后条件还在 ⇒ 靠它）；
 * - `onAppliedChange`：**已生效**条件变化时回调 ⇒ 上层据此写回 URL。
 */
export interface TaskFilterValues {
  project_id?: number;
  status_code?: string;
  priority_code?: string;
  type_code?: string;
  assignee_id?: number;
}

/** 初始条件（从 URL 解析出来的） */
export interface TaskFilterInitial {
  /** 已生效的标题关键词 */
  keyword?: string;
  /** 已生效的筛选条件 */
  applied?: TaskFilterValues;
}

/** `useTaskFilters` 的可选参数 */
export interface UseTaskFiltersOptions {
  /**
   * 初始条件（**只在首次挂载生效**）。
   *
   * ⚠️ 草稿也一起初始化 ⇒ 打开筛选面板时看到的**就是当前生效的条件**
   *    （否则面板里是空的、而表格已经在筛 ⇒ 用户以为没生效）。
   */
  initial?: TaskFilterInitial;
  /**
   * **已生效**条件变化时回调（草稿变化**不**回调）。
   *
   * ⚠️ 只回调已生效的 ⇒ URL 上永远只有「真的在筛」的东西。
   */
  onAppliedChange?: (next: {
    keyword: string;
    applied: TaskFilterValues;
  }) => void;
}

export interface UseTaskFilters {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  setKeyword(next: string): void;
  /** 把草稿关键词应用上去（点「查询」/ 回车） */
  query(): void;
  /** 清空搜索框 ⇒ 草稿与已生效的关键词**一起**清 */
  clearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: TaskFilterValues;
  setDraft(next: TaskFilterValues): void;
  /** 真正参与筛选的条件 */
  applied: TaskFilterValues;
  /** 把草稿条件应用上去（点「确定」） */
  apply(): void;
  /** 清空筛选条件 ⇒ 草稿与已生效**一起**清（立即生效） */
  reset(): void;
  /** 传给 ProTable 的 `params` ⇒ ProTable 会合并进 `request` 入参 */
  params: Record<string, unknown>;
}

const EMPTY: TaskFilterValues = {};

export function useTaskFilters(
  options?: UseTaskFiltersOptions,
): UseTaskFilters {
  const initial = options?.initial;
  const onAppliedChange = options?.onAppliedChange;

  const [keyword, setKeyword] = useState(initial?.keyword ?? '');
  const [appliedKeyword, setAppliedKeyword] = useState(initial?.keyword ?? '');
  const [draft, setDraft] = useState<TaskFilterValues>(initial?.applied ?? EMPTY);
  const [applied, setApplied] = useState<TaskFilterValues>(
    initial?.applied ?? EMPTY,
  );

  /*
    **已生效条件的最新值**（给回调用）。

    ⚠️ 用 ref 而不是直接把 `applied` 放进依赖：
    回调是在 `query` / `apply` / `reset` 里触发的 ⇒ 那一刻 state 还没更新
    ⇒ 直接读 state 会读到**旧值** ⇒ URL 上写回去的是上一轮的条件。
  */
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  const appliedKeywordRef = useRef(appliedKeyword);
  appliedKeywordRef.current = appliedKeyword;

  /** 通知上层「已生效条件变了」 */
  const notify = useCallback(
    (next: { keyword: string; applied: TaskFilterValues }) => {
      onAppliedChange?.(next);
    },
    [onAppliedChange],
  );

  const query = useCallback(() => {
    setAppliedKeyword(keyword);
    notify({ keyword, applied: appliedRef.current });
  }, [keyword, notify]);

  const clearKeyword = useCallback(() => {
    setKeyword('');
    setAppliedKeyword('');
    notify({ keyword: '', applied: appliedRef.current });
  }, [notify]);

  const apply = useCallback(() => {
    setApplied(draft);
    notify({ keyword: appliedKeywordRef.current, applied: draft });
  }, [draft, notify]);

  const reset = useCallback(() => {
    setDraft(EMPTY);
    setApplied(EMPTY);
    notify({ keyword: appliedKeywordRef.current, applied: EMPTY });
  }, [notify]);

  const params = useMemo(
    () => ({ ...applied, title: appliedKeyword }),
    [applied, appliedKeyword],
  );

  /*
    ⚠️ **「×」清空搜索框**时，已经生效的关键词也一起清了
    ⇒ `appliedKeyword` 变了 ⇒ `params` 变了 ⇒ 表格要重筛。
    （这条由 `clearKeyword` 自己处理，不需要额外 effect。）

    ⚠️ **通知刻意不用 effect**（`query` / `apply` / `reset` 里直接调 `notify`）
    ⇒ 草稿改动不会误触发 ⇒ URL 上只有「真的在筛」的东西。
  */

  return {
    keyword,
    setKeyword,
    query,
    clearKeyword,
    draft,
    setDraft,
    applied,
    apply,
    reset,
    params,
  };
}
