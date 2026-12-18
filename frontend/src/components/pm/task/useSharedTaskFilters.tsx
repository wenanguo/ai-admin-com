import { createContext, useCallback, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { TaskOut } from '@/services/api/pm/task';
import { filterTasks } from './filterTasks';
import type { TaskFilterValues, UseTaskFilters } from './useTaskFilters';
import { useTaskFilters } from './useTaskFilters';

/**
 * **三个视图共用的筛选状态**（issue #418）。
 *
 * ## 为什么要有它
 *
 * 以前筛选状态住在 `TaskListView` 内部 ⇒ 切到看板 / 甘特就没了
 * ⇒ 「在列表里搜一批任务，切到甘特看到的是另一批」⇒ 用户以为两套数据。
 *
 * ⇒ 现在状态住在**三个视图之上**（`TaskWorkspace` 渲染的 Provider）
 * ⇒ 列表 / 看板 / 甘特共用**同一份**条件 ⇒ 切视图条件不丢。
 *
 * ## 过滤只发生在**一处**（验收标准第 4 条）
 *
 * 这个上下文对外只暴露**一个**过滤入口：`filterTasks`（**已绑定**共享条件）。
 * 三个视图都调**这同一个函数**、喂**同一份数据集**（`useTaskDataset` 的
 * react-query 缓存键一致 ⇒ 拿到的是同一个数组）⇒ **结果必然相同**。
 *
 * ⚠️ 视图里**不许**再各自 `filterTasks(...)` ⇒ 那就变成两处各筛一遍。
 *
 * ## 条件落在 URL 上
 *
 * ⚠️ 状态在内存里 ⇒ **刷新页面就没了** ⇒ 条件同时落到 **URL query**
 *    （视图本来就在 URL 上 ⇒ 顺带白拿「刷新保留」与「可分享的链接」）。
 *
 * - 读：`title` / `status_code` / `priority_code` / `type_code` /
 *   `project_id` / `assignee_id` ⇒ **只在首次挂载时**解析成初始条件；
 * - 写：**已生效**条件变化时写回（**草稿不写**）⇒ URL 上永远只有
 *   「真的在筛」的东西 ⇒ 刷新回来的就是用户看到的那一份。
 *
 * ⚠️ 写回时**保留别的参数**（`view` 等）⇒ 切视图不把筛选条件弄丢。
 *
 * ⚠️ **URL 的读写在 `TaskWorkspace` 里**（它已经在用 `useSearchParams`）
 *    ⇒ 这个文件**不依赖 `@umijs/max`** ⇒ 视图层的单测可以独立渲染视图。
 */

/** 共享的筛选状态（对外只暴露三样东西） */
export interface SharedTaskFilters {
  /** 筛选状态：草稿 / 已生效 / 操作（点查询、点确定、重置…） */
  filters: UseTaskFilters;
  /** **已生效**的条件（`filters.params` 的别名 ⇒ 语义更明确） */
  params: Record<string, unknown>;
  /**
   * **唯一的过滤入口**（已绑定共享条件）。
   *
   * ⚠️ 三个视图都调它 ⇒ 同一份条件 + 同一份数据集 ⇒ 结果一致。
   */
  filterTasks(tasks: TaskOut[]): TaskOut[];
}

/**
 * 共享筛选状态的上下文。
 *
 * ⚠️ 默认值是 `null` ⇒ 没有 Provider 时（视图被单独渲染，比如单测）
 *    走「本地一份」⇒ 视图组件自己也能独立用。
 */
const SharedTaskFiltersContext = createContext<SharedTaskFilters | null>(null);

/**
 * **筛选状态的 Provider** —— 挂在 `TaskWorkspace` 里（三个视图之上）。
 *
 * ⚠️ **Provider 常驻**（切视图只换子树 ⇒ 不卸载）⇒ 条件不丢。
 *
 * @param initial 从 URL 解析出来的初始条件（**只在首次挂载生效**）
 * @param onAppliedChange **已生效**条件变化时回调（草稿变化不回调）
 * @param children 三个视图
 */
export function SharedTaskFiltersProvider({
  initial,
  onAppliedChange,
  children,
}: {
  /** 初始条件（从 URL 解析出来的） */
  initial?: { keyword?: string; applied?: TaskFilterValues };
  /** **已生效**条件变化时回调 ⇒ 上层据此写回 URL */
  onAppliedChange?: (next: {
    keyword: string;
    applied: TaskFilterValues;
  }) => void;
  children: ReactNode;
}) {
  const filters = useTaskFilters({ initial, onAppliedChange });

  /** 已生效的条件（喂 `filterTasks` 的那一份） */
  const params = filters.params;

  /**
   * **唯一的过滤入口**（已绑定共享条件）。
   *
   * ⚠️ 身份随条件变化（条件变了才重新绑）⇒ 视图不会因为「每次渲染都新函数」
   *    而反复重算。
   */
  const filterTasksWithShared = useCallback(
    (tasks: TaskOut[]) => filterTasks(tasks, params),
    [params],
  );

  const value = useMemo(
    () => ({ filters, params, filterTasks: filterTasksWithShared }),
    [filters, params, filterTasksWithShared],
  );

  return (
    <SharedTaskFiltersContext.Provider value={value}>
      {children}
    </SharedTaskFiltersContext.Provider>
  );
}

/**
 * 取**共享**的筛选状态。
 *
 * ⚠️ 没有 Provider 时（视图被单独渲染）⇒ 给一份**本地**的
 *    ⇒ 视图组件自己也能独立用（单测就是这条路）。
 */
export function useSharedTaskFilters(): SharedTaskFilters {
  const shared = useContext(SharedTaskFiltersContext);
  // ⚠️ 兜底那份**总是**建（hooks 规则：不能条件调用）
  //    ⇒ 有 Provider 时它只是被忽略（不会产生副作用）。
  const local = useTaskFilters();
  const localParams = local.params;
  const localFilter = useCallback(
    (tasks: TaskOut[]) => filterTasks(tasks, localParams),
    [localParams],
  );
  return shared ?? { filters: local, params: localParams, filterTasks: localFilter };
}
