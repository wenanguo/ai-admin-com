import { useCallback, useMemo, useState } from 'react';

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
 */
export interface TaskFilterValues {
  project_id?: number;
  status_code?: string;
  priority_code?: string;
  type_code?: string;
  assignee_id?: number;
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

export function useTaskFilters(): UseTaskFilters {
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [draft, setDraft] = useState<TaskFilterValues>(EMPTY);
  const [applied, setApplied] = useState<TaskFilterValues>(EMPTY);

  const query = useCallback(() => {
    setAppliedKeyword(keyword);
  }, [keyword]);

  const clearKeyword = useCallback(() => {
    setKeyword('');
    setAppliedKeyword('');
  }, []);

  const apply = useCallback(() => {
    setApplied(draft);
  }, [draft]);

  const reset = useCallback(() => {
    setDraft(EMPTY);
    setApplied(EMPTY);
  }, []);

  const params = useMemo(
    () => ({ ...applied, title: appliedKeyword }),
    [applied, appliedKeyword],
  );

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
