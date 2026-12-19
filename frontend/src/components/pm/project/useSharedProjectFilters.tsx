import { createContext, useCallback, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { ProjectOut } from '@/services/api/pm/project';
import { filterProjects } from './filterProjects';
import { narrowByKeyword } from './narrowByKeyword';
import type { ProjectFilterValues, UseProjectFilters } from './useProjectFilters';
import { useProjectFilters } from './useProjectFilters';

/**
 * **两个视图共用的筛选状态**（issue #433）。
 *
 * ## 为什么要有它
 *
 * 以前卡片视图**自己持有**三个 `useState`（keyword / statusCode / priorityCode）
 * ⇒ 「在列表里搜一批项目，切到卡片看到的是另一批」⇒ 用户以为两套数据。
 *
 * ⇒ 现在状态住在**两个视图之上**（`ProjectWorkspace` 渲染的 Provider）
 * ⇒ 列表 / 卡片共用**同一份**条件 ⇒ 切视图条件不丢。
 *
 * ## 过滤只发生在**一处**
 *
 * 这个上下文对外只暴露**一个**过滤入口：`filterProjects`（**已绑定**共享条件）。
 * 两个视图都调**这同一个函数**、喂**同一份数据集**（`useProjectDataset` 的
 * react-query 缓存键一致 ⇒ 拿到的是同一个数组）⇒ **结果必然相同**。
 *
 * ⚠️ 视图里**不许**再各自筛一遍 ⇒ 那就变成两处各筛一遍。
 *
 * ## 条件落在 URL 上
 *
 * ⚠️ 状态在内存里 ⇒ **刷新页面就没了** ⇒ 条件同时落到 **URL query**
 *    ⇒ 顺带白拿「刷新保留」与「可分享的链接」。
 *
 * - 读：`keyword` / `status_code` / `priority_code` / `owner_id` / `code`
 *   ⇒ **只在首次挂载时**解析成初始条件；
 * - 写：**已生效**条件变化时写回（**草稿不写**）⇒ URL 上永远只有
 *   「真的在筛」的东西。
 *
 * ⚠️ 写回时**保留别的参数**（`view` 等）⇒ 切视图不把筛选条件弄丢。
 *
 * ⚠️ **URL 的读写在 `ProjectWorkspace` 里**（它已经在用 `useSearchParams`）
 *    ⇒ 这个文件**不依赖 `@umijs/max`** ⇒ 视图层的单测可以独立渲染视图。
 */

/** 共享的筛选状态（对外只暴露三样东西） */
export interface SharedProjectFilters {
  /** 筛选状态：草稿 / 已生效 / 操作（点查询、点确定、重置…） */
  filters: UseProjectFilters;
  /** **已生效**的条件（`filters.params` 的别名 ⇒ 语义更明确） */
  params: Record<string, unknown>;
  /**
   * **唯一的过滤入口**（已绑定共享条件）。
   *
   * ⚠️ 两个视图都调它 ⇒ 同一份条件 + 同一份数据集 ⇒ 结果一致。
   */
  filterProjects(projects: ProjectOut[]): ProjectOut[];
}

/**
 * 共享筛选状态的上下文。
 *
 * ⚠️ 默认值是 `null` ⇒ 没有 Provider 时（视图被单独渲染，比如单测）
 *    走「本地一份」⇒ 视图组件自己也能独立用。
 */
const SharedProjectFiltersContext = createContext<SharedProjectFilters | null>(
  null,
);

/**
 * **筛选状态的 Provider** —— 挂在 `ProjectWorkspace` 里（两个视图之上）。
 *
 * ⚠️ **Provider 常驻**（切视图只换子树 ⇒ 不卸载）⇒ 条件不丢。
 *
 * @param initial 从 URL 解析出来的初始条件（**只在首次挂载生效**）
 * @param onAppliedChange **已生效**条件变化时回调（草稿变化不回调）
 * @param children 两个视图
 */
export function SharedProjectFiltersProvider({
  initial,
  onAppliedChange,
  children,
}: {
  /** 初始条件（从 URL 解析出来的） */
  initial?: { keyword?: string; applied?: ProjectFilterValues };
  /** **已生效**条件变化时回调 ⇒ 上层据此写回 URL */
  onAppliedChange?: (next: {
    keyword: string;
    applied: ProjectFilterValues;
  }) => void;
  children: ReactNode;
}) {
  const filters = useProjectFilters({ initial, onAppliedChange });

  /** 已生效的条件（喂过滤函数的那一份） */
  const params = filters.params;

  /**
   * **唯一的过滤入口**（已绑定共享条件）。
   *
   * ⚠️ 身份随条件变化（条件变了才重新绑）⇒ 视图不会因为「每次渲染都新函数」
   *    而反复重算。
   */
  const filterProjectsWithShared = useCallback(
    (projects: ProjectOut[]) => {
      /*
        ⚠️ **关键词与面板条件分开**（与列表视图的 `requestLocal` 同一口径）：
        关键词要命中「名称**或**编码」（`narrowByKeyword` 的并集），
        面板的条件交给 `filterProjects`（语义只有这一份）。
      */
      const { keyword, ...conditions } = params as {
        keyword?: unknown;
      } & ProjectFilterValues;
      return filterProjects(
        narrowByKeyword(projects, keyword),
        conditions,
      );
    },
    [params],
  );

  const value = useMemo(
    () => ({ filters, params, filterProjects: filterProjectsWithShared }),
    [filters, params, filterProjectsWithShared],
  );

  return (
    <SharedProjectFiltersContext.Provider value={value}>
      {children}
    </SharedProjectFiltersContext.Provider>
  );
}

/**
 * 取**共享**的筛选状态。
 *
 * ⚠️ 没有 Provider 时（视图被单独渲染）⇒ 给一份**本地**的
 *    ⇒ 视图组件自己也能独立用（单测就是这条路）。
 */
export function useSharedProjectFilters(): SharedProjectFilters {
  const shared = useContext(SharedProjectFiltersContext);
  // ⚠️ 兜底那份**总是**建（hooks 规则：不能条件调用）
  //    ⇒ 有 Provider 时它只是被忽略（不会产生副作用）。
  const local = useProjectFilters();
  const localParams = local.params;
  const localFilter = useCallback(
    (projects: ProjectOut[]) => {
      const { keyword, ...conditions } = localParams as {
        keyword?: unknown;
      } & ProjectFilterValues;
      return filterProjects(narrowByKeyword(projects, keyword), conditions);
    },
    [localParams],
  );
  return shared ?? {
    filters: local,
    params: localParams,
    filterProjects: localFilter,
  };
}
