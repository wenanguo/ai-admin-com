import { useCallback, useMemo, useState } from 'react';

/**
 * 项目列表的筛选状态（issue #293）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/useTaskFilters.ts`）——改动前先看那份。
 *    本仓的规矩是**复制而非抽象**（人 2026-12-04 拍板）⇒ 三份相似代码是可接受的代价。
 *
 * ## 语义照抄后端（见 `./filterProjects.ts`）
 *
 * - 白名单字段：`name` / `code` / `status_code` / `priority_code` / `owner_id`；
 * - `name` / `code` / `status_code` / `priority_code` 是 LIKE（大小写不敏感的包含），
 *   `owner_id` 是严格相等。
 *
 * ⚠️ **筛选面板只放这 4 个字段**（状态 / 优先级 / 负责人 / 编码）——
 *    多一个少一个都会让「筛选结果的字段范围」与改造前不一致：
 *    - 加了 `visibility_code` 之类「后端能筛但白名单里没有」的字段 ⇒
 *      本地筛不到 ⇒ 「后端筛得到、本地筛不到」的分裂会**悄悄回来**；
 *    - 少了任何一个 ⇒ 原来能筛到的现在筛不到了。
 *
 * ## 两段状态
 *
 * - 关键词有「草稿 / 已生效」两段 ⇒ 点「查询」或回车才生效；
 * - 筛选条件有「草稿 / 已生效」两段 ⇒ 点「确定」才生效，点「重置」立即生效。
 *
 * ## 关键词为什么是**单独一个**参数（不混进白名单条件）
 *
 * 关键词要命中的是**名称或编码**（`name` OR `code`）——
 * 而 `code` 同时也是筛选面板里的一个条件 ⇒ 两者若共用同一个参数 key，
 * 一个会把另一个顶掉（用户在面板里选了编码，关键词又把 `code` 改了 ⇒ 结果莫名其妙）。
 *
 * ⇒ 关键词走自己的参数 key（`keyword`）⇒ **不与白名单条件打架**；
 *   真正把它拆成「名称命中 / 编码命中」两批的地方在**调用侧**
 *   （`./ProjectListView.tsx` 的 `requestLocal`）⇒ 筛选语义仍然只有 `filterProjects` 一份。
 */
export interface ProjectFilterValues {
  status_code?: string;
  priority_code?: string;
  owner_id?: number;
  code?: string;
}

export interface UseProjectFilters {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  setKeyword(next: string): void;
  /** 把草稿关键词应用上去（点「查询」/ 回车） */
  query(): void;
  /** 清空搜索框 ⇒ 草稿与已生效的关键词**一起**清 */
  clearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: ProjectFilterValues;
  setDraft(next: ProjectFilterValues): void;
  /** 真正参与筛选的条件 */
  applied: ProjectFilterValues;
  /** 把草稿条件应用上去（点「确定」） */
  apply(): void;
  /** 清空筛选条件 ⇒ 草稿与已生效**一起**清（立即生效） */
  reset(): void;
  /** 传给 ProTable 的 `params` ⇒ ProTable 会合并进 `request` 入参 */
  params: Record<string, unknown>;
}

const EMPTY: ProjectFilterValues = {};

export function useProjectFilters(): UseProjectFilters {
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [draft, setDraft] = useState<ProjectFilterValues>(EMPTY);
  const [applied, setApplied] = useState<ProjectFilterValues>(EMPTY);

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
    `keyword` 是**自己的参数 key**，不混进白名单条件（`name` / `code` / …）
    ⇒ ① 它不会被 `filterProjects` 当成筛选条件（白名单里没有它）；
       ② 它不会把面板里的 `code` 条件顶掉。
    ⇒ 真正把它变成「名称命中 / 编码命中」的是**调用侧**（ProjectListView.requestLocal）。
  */
  const params = useMemo(
    () => ({ keyword: appliedKeyword, ...applied }),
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
