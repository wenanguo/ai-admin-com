import { useSearchParams } from '@umijs/max';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { TaskBoard } from './TaskBoard';
import { TaskGantt } from './TaskGantt';
import { TaskListView } from './TaskListView';
import type { TaskView } from './TaskViewSwitcher';
import {
  parseTaskFilterParams,
  writeTaskFilterParams,
} from './taskFilterParams';
import { SharedTaskFiltersProvider } from './useSharedTaskFilters';
import type { TaskFilterValues } from './useTaskFilters';

/**
 * **任务工作台** —— 列表 / 看板 / 甘特三种展现形式，一个页面。
 *
 * ## 为什么是一个页面
 *
 * 以前三个视图是三个路由，切一次 = 跳路由 + 重新挂载 + **重新取数** ⇒ 慢。
 * 现在：三个视图共用**同一份数据**（`useTaskDataset`，react-query 缓存）
 * ⇒ 切视图**零请求**。
 *
 * ## 视图状态放 URL
 *
 * `?view=list|board|gantt` ⇒ 刷新保持、深链接可用、侧边栏「任务」高亮不受影响
 * （pathname 还是 `/pm/task`）。
 *
 * ⚠️ 旧地址 `/pm/task/board` / `/pm/task/gantt` 保留成**重定向**
 * （见 config/routes.ts）⇒ 老链接不失效。
 *
 * ⚠️ **issue #562**：第 4 个视图「树」**没了** ⇒ 树结构并进了**列表视图**
 *    ⇒ `?view=tree` 这种旧深链接**兜底落到列表**（不报错、不白屏）。
 */

/** 三种展现形式（类型跟着切换器走 ⇒ 一处来源） */
export type { TaskView };

/**
 * 解析 URL 上的 `view` 参数（认不出来 ⇒ 列表）。
 *
 * ⚠️ **issue #562**：**不再产出 `'tree'`** ⇒ 旧深链接 `?view=tree`
 *    **兜底落到「列表」**（列表本身就是树形表格 ⇒ 不丢内容、不白屏）。
 */
export function parseTaskView(raw: string | null): TaskView {
  if (raw === 'board' || raw === 'gantt' || raw === 'list') {
    return raw;
  }
  return 'list';
}

/**
 * 解析 URL 上的 `task_id` 参数（通知面板跳过来的落点，issue #435）。
 *
 * @param raw URL 上的原始值
 * @returns 任务 id（认不出来 / 不是正整数 ⇒ null ⇒ 不自动开抽屉）
 */
export function parseTaskId(raw: string | null): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** 工作台的 props */
export interface TaskWorkspaceProps {
  /**
   * 限定到某个项目。
   *
   * ⚠️ **不传 = 全部项目**（菜单里的「任务」）；传了 = 只看这个项目
   *    （项目详情页的「任务」页签）。
   */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（「所属项目」那一栏显示项目名，不是裸 id）。
   */
  projectName?: string | null;
  /**
   * **嵌在项目详情页的页签里**（issue #336）。
   *
   * ⚠️ **判据是这个显式标记，不是「有没有 projectId」**——
   *    「有 projectId」不等于「在详情页里」（将来独立页若支持按项目过滤，
   *    靠 projectId 判就会**误判**）⇒ 语义要清楚 ⇒ 由详情页显式传。
   *
   * - `true` ⇒ 页签里**不套白卡**（列表 `cardProps={false}` + 看板/甘特去掉 `ProCard`）
   *   ⇒ 表格直接贴在详情页的 Card body 里（**页面的**左右留白 = 18 + 1 + 12 = 31px，
   *   改之前是 18 + 1 + 24 + 24 = 67px）。
   * - 不传（独立页 `/pm/task`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
}

/**
 * 任务工作台：下面是当前那个视图。
 *
 * ⚠️ **切换器不在这里了**（issue #282）——
 *    人要的是「切换器跟查询/新增**同一行**、放最右边」
 *    ⇒ 列表视图：落在 ProTable 的**工具栏行末尾**；
 *      看板 / 甘特：落在各自 `ProCard` 的 **`extra`**（标题行右侧）
 *    ⇒ 工作台只管「现在是哪个视图」与「切视图」这两件事。
 *
 * ⚠️ 只挂载**当前**视图（甘特图渲染贵，三个一起挂没必要）；
 *    数据是共享的 ⇒ 切过去不用重新取数。
 *
 * @param props `projectId` 限定项目；不传就是全部
 * @param props `embedded` 嵌在详情页页签里（不套白卡，issue #336）
 */
export function TaskWorkspace({
  projectId,
  projectName,
  embedded,
}: TaskWorkspaceProps): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseTaskView(searchParams.get('view'));

  /**
   * **要自动打开详情的任务 id**（issue #435：通知面板的跳转落点）。
   *
   * ⚠️ 只在**首次挂载**解析一次：抽屉打开后用户可能改 URL 上的筛选参数
   *   ⇒ 每次都重新解析会让抽屉反复自己弹出来。
   */
  const [focusTaskId] = useState(() =>
    parseTaskId(searchParams.get('task_id')),
  );

  /*
    **筛选条件的初始值（issue #418）** —— 从 URL 上解析。

    ⚠️ **只在首次挂载解析一次**（`useState` 的惰性初始化）：
    视图切换会改 URL ⇒ 每次都重新解析 ⇒ 用户刚改的条件会被冲掉。
  */
  const [initialFilters] = useState(() => parseTaskFilterParams(searchParams));

  /**
   * URL 上的参数**最新值**（写回筛选条件时要用）。
   *
   * ⚠️ 用 ref ⇒ 回调里拿到的永远是**当前**的 URL
   *    （否则「切了视图再改条件」会把 `view` 参数抹掉）。
   */
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;

  /**
   * **已生效**的筛选条件变了 ⇒ 写回 URL（issue #418）。
   *
   * ⚠️ **保留别的参数**（`view` 等）⇒ 切视图不把筛选条件弄丢。
   * ⚠️ **只写已生效条件**（草稿不写）⇒ URL 上永远只有「真的在筛」的东西。
   * ⚠️ `replace` ⇒ 不往浏览器历史里塞一堆垃圾。
   */
  const onAppliedFiltersChange = useCallback(
    (next: { keyword: string; applied: TaskFilterValues }) => {
      const params = new URLSearchParams(searchParamsRef.current);
      writeTaskFilterParams(params, {
        keyword: next.keyword,
        applied: next.applied,
      });
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  /** 切视图：只改 URL，不动数据 ⇒ 不会触发任何请求 */
  const changeView = (next: TaskView) => {
    // ⚠️ 用 ref 里的**最新** URL（不是这一轮渲染闭包里的那份）
    //    ⇒ 「刚改完筛选条件就切视图」也不会把条件弄丢。
    const params = new URLSearchParams(searchParamsRef.current);
    params.set('view', String(next));
    // ⚠️ `replace`：切视图不该往浏览器历史里塞一堆垃圾
    // ⚠️ **保留其它参数**（筛选条件在 URL 上 ⇒ 切视图时天然跟着走）
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      {/*
        ⚠️ **这里不写「任务管理」**（issue #272）：
        标题挪到了**表格上方那一行**（与搜索/查询/筛选同行、靠左）
        ⇒ 列表视图 = ProTable 的 `headerTitle`；
          看板 / 甘特不过 ProTable ⇒ 各自视图里写同一个标题（见 TaskBoard / TaskGantt）。
        ⇒ 这里再写一遍就是同一个标题出现两次。

        ⚠️ **这里也不写切换器**（issue #282）：
        切换器挪进了**各个视图**（列表 = 工具栏行末尾；看板/甘特 = 卡片标题行右侧）
        ⇒ 三个视图都能切 ⇒ 切过去**回得来**。
      */}
      {/*
        ⚠️ **筛选状态在这里提升到三个视图之上**（issue #418）：
        Provider **常驻**（切视图只换里面的子树 ⇒ 不卸载）⇒ 条件不丢；
        而它**只管条件**（不碰数据集）⇒ 不会多发请求。
      */}
      <SharedTaskFiltersProvider
        initial={initialFilters}
        onAppliedChange={onAppliedFiltersChange}
      >
        {view === 'list' ? (
          <TaskListView
            projectId={projectId}
            projectName={projectName}
            view={view}
            onViewChange={changeView}
            embedded={embedded}
            focusTaskId={focusTaskId}
          />
        ) : null}
        {view === 'board' ? (
          <TaskBoard
            projectId={projectId}
            // ⚠️ **当前项目名**（issue #659 · #673）：新增任务弹窗里「所属项目」显示它
            projectName={projectName}
            view={view}
            onViewChange={changeView}
            embedded={embedded}
          />
        ) : null}
        {view === 'gantt' ? (
          <TaskGantt
            projectId={projectId}
            projectName={projectName}
            view={view}
            onViewChange={changeView}
            embedded={embedded}
          />
        ) : null}
      </SharedTaskFiltersProvider>
    </div>
  );
}
