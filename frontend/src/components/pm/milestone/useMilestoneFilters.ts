import { useCallback, useMemo, useState } from 'react';

/**
 * 里程碑列表的筛选状态（issue #294）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/useTaskFilters.ts`）——改动前先看那份。
 *    本仓的规矩是**复制而非抽象**（人 2026-12-04 拍板）⇒ 三份相似代码是可接受的代价。
 *
 * ## 语义：**后端**筛（不是本地筛）
 *
 * ⚠️ 里程碑列表的取数是**后端分页**（`MilestoneListView` 的 `request={requestMilestones}`）
 *    ⇒ 已生效的条件经 ProTable 的 `params` **原样**传给后端
 *    ⇒ 参数名照后端 API（`MilestoneListParams`）：关键词 ⇒ `name`，状态 ⇒ `status_code`
 *    ⇒ **前端不猜** LIKE / eq 的语义（那是后端的事）⇒ **后端不用改**。
 *
 * ⚠️ **筛选面板只有 1 个字段**（状态 `status_code`）——这是 `columns/milestone.tsx`
 *    里**没有**标 `search: false` 的字段里除 `name`（= 关键词）之外的全部。
 *    ⇒ 加字段（`project_id` / `start_date` / `health_score` …）= 筛选范围与改造前不一致；
 *    ⇒ 减字段 = 原来能筛到的筛不到了。
 *
 * ## 两段状态
 *
 * - 关键词有「草稿 / 已生效」两段 ⇒ 点「查询」或回车才生效；
 * - 筛选条件有「草稿 / 已生效」两段 ⇒ 点「确定」才生效，点「重置」立即生效。
 */
export interface MilestoneFilterValues {
  status_code?: string;
}

export interface UseMilestoneFilters {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  setKeyword(next: string): void;
  /** 把草稿关键词应用上去（点「查询」/ 回车） */
  query(): void;
  /** 清空搜索框 ⇒ 草稿与已生效的关键词**一起**清 */
  clearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: MilestoneFilterValues;
  setDraft(next: MilestoneFilterValues): void;
  /** 真正参与筛选的条件 */
  applied: MilestoneFilterValues;
  /** 把草稿条件应用上去（点「确定」） */
  apply(): void;
  /** 清空筛选条件 ⇒ 草稿与已生效**一起**清（立即生效） */
  reset(): void;
  /** 传给 ProTable 的 `params` ⇒ ProTable 会合并进 `request` 入参 */
  params: Record<string, unknown>;
}

const EMPTY: MilestoneFilterValues = {};

export function useMilestoneFilters(): UseMilestoneFilters {
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [draft, setDraft] = useState<MilestoneFilterValues>(EMPTY);
  const [applied, setApplied] = useState<MilestoneFilterValues>(EMPTY);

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

  /*
    关键词 ⇒ 后端参数 `name`（`MilestoneListParams.name`）。
    ⚠️ 空串会被请求层的 `pruneEmpty` 丢掉（后端对部分查询参数有严格校验，空串也会 422）
       ⇒ 「没填关键词」与「填了关键词」对后端是两种请求，不会误筛。
    ⚠️ 面板里的条件在**前面**、关键词在**后面** ⇒ 万一将来面板里也出现 `name`，
       关键词仍然说了算（关键词是用户最后动的那一个）。
  */
  const params = useMemo(
    () => ({ ...applied, name: appliedKeyword }),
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
