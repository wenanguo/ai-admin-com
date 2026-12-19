import { useCallback, useMemo, useRef, useState } from 'react';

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
 *
 * ## 条件落在 URL 上 · 两个视图共用一份（issue #433）
 *
 * 这个 hook **只管状态**，不关心状态放在哪 ⇒ 上层（`ProjectWorkspace` 的
 * `SharedProjectFiltersProvider`）把它提到**两个视图之上**
 * ⇒ 列表 / 卡片**共用同一份**条件（切视图不丢）。
 *
 * - `initial`：从 URL 解析出来的初始条件（**只在首次挂载生效**）；
 * - `onAppliedChange`：**已生效**条件变化时回调 ⇒ 上层据此写回 URL。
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
  /**
   * **直接应用一个关键词**（草稿与已生效**一起**换 ⇒ 立即生效）。
   *
   * ⚠️ 给**输入框自己带「查询」动作**的场景用（项目卡片视图的搜索框）
   *    ⇒ 搜索框回传的值**直接**就是用户按下的那个 ⇒ 不用等 state 更新。
   */
  queryValue(next: string): void;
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
  /**
   * **直接应用一份条件**（草稿与已生效**一起**换成它 ⇒ 立即生效）。
   *
   * ⚠️ 给**没有「确定」按钮**的筛选行用（项目卡片视图的状态 / 优先级下拉）
   *    ⇒ 改一下就该立刻筛出结果。
   * ⚠️ 与 `apply()` 的区别：`apply()` 应用的是**面板里的草稿**
   *    （面板有「确定」按钮 ⇒ 草稿与生效分两段）；
   *    这里传进来的就是新条件 ⇒ 不存在「点了但没生效」。
   */
  applyValues(next: ProjectFilterValues): void;
  /** 传给 ProTable 的 `params` ⇒ ProTable 会合并进 `request` 入参 */
  params: Record<string, unknown>;
}

const EMPTY: ProjectFilterValues = {};

/** 初始条件（从 URL 解析出来的） */
export interface ProjectFilterInitial {
  /** 已生效的关键词 */
  keyword?: string;
  /** 已生效的筛选条件 */
  applied?: ProjectFilterValues;
}

/** `useProjectFilters` 的可选参数 */
export interface UseProjectFiltersOptions {
  /**
   * 初始条件（**只在首次挂载生效**）。
   *
   * ⚠️ 草稿也一起初始化 ⇒ 打开筛选面板时看到的**就是当前生效的条件**。
   */
  initial?: ProjectFilterInitial;
  /**
   * **已生效**条件变化时回调（草稿变化**不**回调）⇒ 上层据此写回 URL。
   */
  onAppliedChange?: (next: {
    keyword: string;
    applied: ProjectFilterValues;
  }) => void;
}

export function useProjectFilters(
  options?: UseProjectFiltersOptions,
): UseProjectFilters {
  const initial = options?.initial;
  const onAppliedChange = options?.onAppliedChange;

  const [keyword, setKeyword] = useState(initial?.keyword ?? '');
  const [appliedKeyword, setAppliedKeyword] = useState(initial?.keyword ?? '');
  const [draft, setDraft] = useState<ProjectFilterValues>(
    initial?.applied ?? EMPTY,
  );
  const [applied, setApplied] = useState<ProjectFilterValues>(
    initial?.applied ?? EMPTY,
  );

  /*
    **已生效条件的最新值**（给回调用）——
    ⚠️ 用 ref：回调触发的那一刻 state 还没更新 ⇒ 直接读 state 会读到**旧值**。
  */
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  const appliedKeywordRef = useRef(appliedKeyword);
  appliedKeywordRef.current = appliedKeyword;

  /** 通知上层「已生效条件变了」 */
  const notify = useCallback(
    (next: { keyword: string; applied: ProjectFilterValues }) => {
      onAppliedChange?.(next);
    },
    [onAppliedChange],
  );

  const query = useCallback(() => {
    setAppliedKeyword(keyword);
    notify({ keyword, applied: appliedRef.current });
  }, [keyword, notify]);

  /** 直接应用一个关键词（草稿与已生效一起换 ⇒ 立即生效） */
  const queryValue = useCallback(
    (next: string) => {
      setKeyword(next);
      setAppliedKeyword(next);
      notify({ keyword: next, applied: appliedRef.current });
    },
    [notify],
  );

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

  /** 直接应用一份条件（草稿与已生效一起换 ⇒ 立即生效） */
  const applyValues = useCallback(
    (next: ProjectFilterValues) => {
      setDraft(next);
      setApplied(next);
      notify({ keyword: appliedKeywordRef.current, applied: next });
    },
    [notify],
  );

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
    queryValue,
    clearKeyword,
    draft,
    setDraft,
    applied,
    apply,
    reset,
    applyValues,
    params,
  };
}
