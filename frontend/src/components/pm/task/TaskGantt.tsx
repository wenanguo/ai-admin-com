import { PlusOutlined } from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import {
  Alert,
  App,
  Button,
  Empty,
  Popover,
  Segmented,
  Spin,
  Typography,
} from 'antd';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCrudTable } from '@/components/CrudTable';
import {
  DELETE_CONFIRM_CANCEL_TEXT,
  DELETE_CONFIRM_OK_TEXT,
  deleteConfirmContent,
  deleteConfirmTitle,
} from '@/components/CrudTable/deleteConfirmText';
import type {
  GanttChartHandle,
  GanttRowAction,
} from '@/components/pm/gantt/GanttChart';
import { GanttChart } from '@/components/pm/gantt/GanttChart';
import {
  computeTimelineWidth,
  NARROW_TIMELINE_WIDTH,
} from '@/components/pm/gantt/layout';
import type { TaskDateChange } from '@/components/pm/gantt/payload';
import { TaskDetailDrawer } from '@/components/pm/task/TaskDetailDrawer';
import TaskModalForm from '@/components/pm/task/TaskModalForm';
import { TaskToolbar } from '@/components/pm/task/TaskToolbar';
import { useDictOptions } from '@/components/pm/useDictOptions';
import type {
  TaskCreateParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import { createTask, deleteTasks, updateTask } from '@/services/api/pm/task';
import type { TaskView } from './TaskViewSwitcher';
import { TaskViewSwitcher } from './TaskViewSwitcher';
import { useContentHeight } from './useContentHeight';
import { rowIdToTaskId, useGanttTasks } from './useGanttTasks';
import { useSharedTaskFilters } from './useSharedTaskFilters';
import { useTaskToolbarProps } from './useTaskToolbarProps';

/**
 * 任务甘特 —— **视图**（不是页面了）。
 *
 * 现在它挂在任务页面的 Segmented 上（`TaskWorkspace`）⇒
 * 与列表/看板共用**同一份数据**（`useTaskDataset`）⇒ 切过来不用重新取数。
 *
 * 甘特**没有菜单入口**:后端的菜单种子只种了列表页,甘特是子页面 ——
 * 入口在任务列表页的工具栏按钮(见 src/pages/module_pm/task/index.tsx),
 * 本页顶部给一条回列表的路(与看板页同款)。
 *
 * **白底与标题都来自 `ProCard`**（issue #277）——
 * 列表视图的白底是 ProTable 内部那个 `ProCard` ⇒ 同一个组件 ⇒ 同款同源。
 *
 * 四条纪律:
 * 1. **不静默丢**:
 *    - 「后端总数 > 本次取回的条数」⇒ 提示「共 N 条,已显示前 M 条」(分页口径);
 *    - 「缺计划起止日期,画不出条形」⇒ 提示「N 个任务没有计划起止日期,未显示」。
 *    两条**不混成一条**:前者是「没取到」,后者是「取到了但画不出来」。
 *    ⚠️ 两条提示里的数字**各说各的,不许互相矛盾**:
 *    - 「已显示前 M 条」的 M = **真正画进甘特的条数**(mapping.taskCount)
 *      —— 缺日期被排除的任务**画不出来**,算进 M 就是骗人
 *      (取回 100 条、其中 5 条缺日期 ⇒ 实际只画了 95 条,M 就得是 95);
 *    - 「N 个任务…未显示」的 N = mapping.excludedCount(取到了但没显示)。
 * 2. **拖拽写回**:整对象 PUT(后端没有 PATCH),写失败把条形**弹回**原位;
 *    错误提示由请求层统一弹,页面自己不弹 message。
 * 3. **页面不自己发 message**:成功/失败都不弹,只回滚界面。
 * 4. **页面本身不滚**(规格 §5.5):沿用 app shell 的满高布局 ⇒ 图表高度
 *    跟着**可用高度**走(不是写死的 520),左表格与时间轴共用 dhtmlx 的
 *    垂直滚动 ⇒ 屏幕上只有一条滚动条。
 */

/** 缩放级别(与 GanttChart 的 setZoom 一致) */
type ZoomLevel = 'day' | 'week' | 'month';

/** 图表高度的兜底值 */
const DEFAULT_CHART_HEIGHT = 420;

/**
 * 页面可用高度的下限(太矮就没法看了)
 *
 * ⚠️ 以前是 320 ⇒ 用户反馈「甘特只显示了很小的一部分」(issue #9)
 *    ⇒ 提到 420（与共享 hook 的默认值一致）。
 */
const MIN_PAGE_HEIGHT = 420;

/**
 * 内容区的样式（两种外皮共用）。
 *
 * ⚠️ **body 吃掉外层剩下的高度**（外层高度写死 ⇒ body 必须自己撑满）：
 * - `flex: 1` ⇒ body 占满「外层高度 − 标题行高度」；
 * - `minHeight: 0` ⇒ 允许 body **缩到比内容小**
 *   （否则甘特图区会把外层撑破 ⇒ 页面多出一条外层滚动条）；
 * - `display: flex` + `flexDirection: column` ⇒ 甘特图区（`flex-1`）
 *   能像以前那样「吃满剩余高度」，图表自己按量到的高度铺开。
 *
 * ⚠️ **放在模块作用域**（不在组件里）：它**不依赖任何 state/props**
 *   ⇒ 放组件里每次渲染都**新建一个对象**（看起来像新的 ⇒ 打断 memo 化的子组件）
 *   ⇒ React Doctor 会报 `prefer-module-scope-static-value` ⇒ 所以放上面。
 */
const BODY_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  flex: 1,
  minHeight: 0,
};

/**
 * ⭐ issue #693：切换器**右边补 4px**（与列表视图对齐）。
 *
 * ## 为什么
 *
 * 列表视图的切换器被 ProComponents 包在 `.ant-pro-table-list-toolbar-setting-item` 里
 * ⇒ 那个 class 有 **`marginInline: 4px`** ⇒ 切换器离右边缘**多 4px**；
 * 而看板 / 甘特的切换器（卡片标题行右侧 / `ProCard` 的 `extra`）**没有**这层包裹
 * ⇒ 右边距 0 ⇒ ⇒ 切视图时按钮**往右跳 4px**（肉眼约 1~2px）。
 *
 * ## 为什么不给列表也去掉
 *
 * 反过来改（覆盖 ProComponents 的样式）⇒ ProComponents 升级可能被覆盖回去，
 * 而且切换器会比左边三个图标**多探出 4px**（图标自己也有 `marginInline: 4px`）
 * ⇒ ⇒ 人 2026-12-29 拍板 **方案 A**：**给看板 / 甘特补 4px**，以列表为基准。
 *
 * ⚠️ 改的是**调用处**（这里），⛔ **不改 `TaskViewSwitcher` 组件本身**。
 */
const SWITCHER_RIGHT_GAP_STYLE: React.CSSProperties = { marginRight: 4 };

/** 甘特视图的 props */
export interface TaskGanttProps {
  /** 限定到某个项目（项目详情页的任务页签用） */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（「所属项目」那一栏显示项目名，不是裸 id）。
   */
  projectName?: string | null;
  /**
   * 当前是哪个视图（列表 / 看板 / 甘特）。
   *
   * ⚠️ **切换器住在甘特的卡片标题行右侧**（issue #282）⇒ 它得知道当前视图。
   */
  view: TaskView;
  /** 切视图（只改 URL ⇒ 不重新取数） */
  onViewChange(next: TaskView): void;
  /**
   * **嵌在项目详情页的页签里**（issue #336）。
   *
   * ⚠️ **判据是这个显式标记，不是「有没有 projectId」**——
   *    「有 projectId」不等于「在详情页里」（将来独立页若支持按项目过滤，
   *    靠 projectId 判就会**误判**）⇒ 语义要清楚 ⇒ 由详情页显式传。
   *
   * - `true` ⇒ **不套白卡**（不要那张 `ProCard`）⇒ 甘特直接贴在详情页的
   *   Card body 里 ⇒ **页面的**左右留白 = ProLayout 18 + Card 边框 1 + Card body 12
   *   = **31px**（改之前是 18 + 1 + 24 + 24 = **67px**）。
   * - 不传（独立页 `/pm/task`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
}

/**
 * 任务甘特视图。
 *
 * @param props.projectId 限定项目；不传就是全部
 */
export function TaskGantt({
  projectId,
  projectName,
  view,
  onViewChange,
  embedded,
}: TaskGanttProps): React.ReactElement {
  const access = useAccess();
  /** 二次确认弹窗(用 App 的实例,主题才跟着) */
  const { modal } = App.useApp();

  /*
    **共享的筛选状态**（issue #418）。

    ⚠️ 与列表 / 看板**共用同一份**条件 ⇒ 切视图条件不丢
    ⇒ 甘特画出来的条形集合 == 列表里看到的行集合。
  */
  const { filters, filterTasks } = useSharedTaskFilters();

  /** 缩放级别(「日/周/月」 */
  const [zoom, setZoom] = useState<ZoomLevel>('week');

  const {
    mapping,
    loading,
    total,
    truncated,
    fetched,
    applyDateChange,
    reload,
    tasks,
    projectOptions,
    optionsLoading,
    projectNames,
    milestoneNames,
  } = useGanttTasks({ projectId, filter: filterTasks });

  /** 甘特图的命令式句柄(回滚 / 缩放 / 滚动) */
  const chartRef = useRef<GanttChartHandle | null>(null);
  /** 宽度观察器(容器出现/消失时都要重建) */
  const observerRef = useRef<ResizeObserver | null>(null);
  /**
   * 页面可用高度(内容区里还剩多少)。
   *
   * ⚠️ 现在走**共享 hook**(与列表/看板同一口径，issue #9)
   *    ⇒ 三个视图的高度一致,切过去不再「塌一下」。
   */
  const { ref: pageRef, height: pageHeight } = useContentHeight<HTMLDivElement>(
    {
      min: MIN_PAGE_HEIGHT,
    },
  );
  /** 图表高度(跟着容器走) */
  const [chartHeight, setChartHeight] = useState(DEFAULT_CHART_HEIGHT);
  /** 图表容器宽度(用来算时间轴还剩多宽) */
  const [containerWidth, setContainerWidth] = useState(0);

  // 项目筛选的候选:侧载的项目列表(不自己发请求)
  //
  // ⚠️ 项目/里程碑的侧载在 useGanttTasks 内部已经做过了 ⇒ 这里直接用
  // 钩子透出来的选项,**不再单独调一次 useProjectNames**(那会把侧载
  // 请求发两遍 —— 项目、里程碑各两遍)。
  // 里程碑名在分组行的标题上,由钩子内部的映射提供。

  // 状态/优先级的显示文案:查字典(线上码 → 中文);查不到就回退线上码
  const { options: statusOptions, loading: statusLoading } =
    useDictOptions('module_pm_task_status');
  const { options: priorityOptions, loading: priorityLoading } =
    useDictOptions('module_pm_priority');
  const { options: typeOptions } = useDictOptions('module_pm_task_type');

  /**
   * **同款工具栏**（issue #418）：搜索框 + 筛选面板 ——
   * 与列表**同一个** `TaskToolbar` 组件 + **同一份**筛选状态。
   *
   * ⚠️ 甘特原来的「按项目筛选」下拉**没了** ⇒ 能力并进筛选面板的「所属项目」
   *    （不许两处都留 —— 验收标准第 5 条）。
   */
  const toolbarProps = useTaskToolbarProps({
    filters,
    statusOptions,
    priorityOptions,
    typeOptions,
    projectOptions,
  });

  const labels = useMemo(
    () => ({
      status: Object.fromEntries(
        statusOptions.map((option) => [option.value, option.label]),
      ),
      priority: Object.fromEntries(
        priorityOptions.map((option) => [option.value, option.label]),
      ),
    }),
    [statusOptions, priorityOptions],
  );

  /**
   * 传给甘特图的行数据。
   *
   * ⚠️ **必须 useMemo 住身份**:GanttChart 在 `data` 身份变化时会重新灌
   * 数据(拖动还在飞的行会保住用户拖到的位置,写失败后仍能回滚)。
   * 页面每次渲染都造新数组的话,拖动位置会被反复重置。
   */
  const data = useMemo(() => mapping.data, [mapping.data]);

  /**
   * 量「可用高度」:内容区(clientHeight)减去页面已经占掉的部分。
   *
   * ⇒ 页面高度 = 可用高度 ⇒ **页面自己不滚**(规格 §5.5),
   * 滚动条只在 dhtmlx 的左表格/时间轴里。
   */
  // 量容器宽度与图表高度
  //
  // ⚠️ 用**回调 ref**而不是 useEffect:图表容器只在「加载完了且有任务」时
  // 才挂载 ⇒ useEffect(…, []) 跑的时候它还不存在,量不到。
  const attachChartBox = useCallback((element: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!element) return;
    const measure = () => {
      setContainerWidth(element.clientWidth);
      setChartHeight(element.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observerRef.current = observer;
  }, []);

  // 卸载时断开观察器
  useEffect(() => () => observerRef.current?.disconnect(), []);

  /**
   * 拖拽结束:写回;写失败就把条弹回拖动前的位置。
   *
   * ⚠️ 写回**成功**时不用回滚 —— 数据 hook 已经把新日期写回本地 state,
   * 甘特图会按新数据重画,条就停在用户拖的位置上。
   */
  const handleTaskDragEnd = useCallback(
    async (rowId: string, change: TaskDateChange) => {
      const ok = await applyDateChange(rowId, change);
      if (!ok) {
        chartRef.current?.revertTask(rowId);
      }
    },
    [applyDateChange],
  );

  /** 拖拽改期要 update 权限;没有就只能看 */
  const canUpdate = access.hasPermission('module_pm_project:pm_task:update');
  /** 新建任务要 create 权限 */
  const canCreate = access.hasPermission('module_pm_project:pm_task:create');
  /** 删除任务要 delete 权限 */
  const canDelete = access.hasPermission('module_pm_project:pm_task:delete');
  /**
   * **详情入口的权限**(issue #375)。
   *
   * ⚠️ 沿用**已有的** `module_pm_project:pm_task:query`
   *    (详情是**只读**入口 ⇒ 甘特本身就要 query)
   *    ⇒ 与列表 / 看板**同一口径** ⇒ **不新造权限码**。
   */
  const canOpenDetail = access.hasPermission('module_pm_project:pm_task:query');

  /**
   * 增删改:甘特页也有这三个动作。
   *
   * ⚠️ 甘特页**没有 ProTable** ⇒ `useCrudTable` 的默认刷新(刷 ProTable)
   * 在这儿是空转 ⇒ 必须把自己的刷新回调(`reload`,重新取数)传进去,
   * 否则新建/编辑/删除之后页面纹丝不动 ⇒ 看着像「没生效」。
   */
  const crud = useCrudTable<TaskOut, TaskCreateParams | TaskUpdateParams>({
    create: createTask,
    update: updateTask,
    remove: deleteTasks,
    reload,
  });

  /**
   * **详情抽屉的状态**(issue #375)。
   *
   * ⚠️ **只存任务行**(`TaskOut`)⇒ 抽屉**打开时不请求** detail 接口
   *    (与列表 / 看板同一口径,见 ./TaskDetailDrawer)。
   * ⚠️ `undefined` = 抽屉关着 ⇒ 不用额外的 open 布尔。
   */
  const [detailRecord, setDetailRecord] = useState<TaskOut | undefined>(
    undefined,
  );
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  /**
   * 行 id → **原始任务行**。
   *
   * ⚠️ 抽屉与编辑表单都要**完整的** `TaskOut`(甘特行 `GanttRow` 只有展示用的
   *    那几个字段)⇒ 用行 id 反查共享数据集中的那一行。
   * ⚠️ **数据现成** ⇒ 不发请求 ⇒ 打开抽屉零延迟。
   */
  const findTaskByRowId = useCallback(
    (rowId: string): TaskOut | undefined => {
      const taskId = rowIdToTaskId(rowId);
      if (taskId == null) return undefined;
      return tasks.find((item) => item.id === taskId);
    },
    [tasks],
  );

  /**
   * 行操作(操作列的「详情」/「编辑」/「删除」按钮点一下)。
   *
   * ⚠️ **编辑要用原始任务行**:后端更新是**整对象 PUT**(缺必填字段就 422)
   * ⇒ 表单必须拿齐类型/优先级/标签等全部字段。甘特行(GanttRow)只有展示
   * 用的那几个 ⇒ 这里用行 id 反查原始行。
   *
   * ⚠️ 删除要有二次确认:列表页用的是 Popconfirm(在表格单元格里),
   * 甘特的按钮在 dhtmlx 的网格里 ⇒ 用 antd 的确认弹窗。
   * ⇒ **文案与按钮语义与列表逐字一致**(issue #417)⇒ 共用同一份常量
   *    (`@/components/CrudTable/deleteConfirmText`)。
   */
  const handleRowAction = useCallback(
    (action: GanttRowAction, rowId: string) => {
      const task = findTaskByRowId(rowId);
      if (!task) return;

      if (action === 'detail') {
        // ⚠️ **与「点条形」走同一条开抽屉的路径**(issue #417)
        //    ⇒ 点「详情」按钮与点条形打开的是**同一个**抽屉
        setDetailRecord(task);
        return;
      }

      if (action === 'edit') {
        crud.openEdit(task);
        return;
      }

      modal.confirm({
        title: deleteConfirmTitle('任务'),
        content: deleteConfirmContent(task.title ?? '该任务'),
        okText: DELETE_CONFIRM_OK_TEXT,
        okButtonProps: { danger: true },
        cancelText: DELETE_CONFIRM_CANCEL_TEXT,
        onOk: async () => {
          // 失败提示由请求层统一弹;handleDelete 内部已经吞掉异常
          await crud.handleDelete(task);
        },
      });
    },
    [crud, findTaskByRowId, modal],
  );

  /*
    **本次取回的任务条数**（取数口径 ⇒ **不受筛选影响**）——
    ⚠️ 截断提示说的是「取数」这件事 ⇒ 必须是**取回的条数**，
    不能是筛选后的条数（否则会写「本次取回 2 条」而实际取回了 100 条）。
  */
  /** 有没有可排期的任务(画进甘特的任务条数 > 0) */
  const hasChart = mapping.taskCount > 0;

  /**
   * **单击条形 ⇒ 打开详情抽屉**(issue #375)。
   *
   * ⚠️ **行 id → 任务 id → 原始任务行**:抽屉要的是完整的 `TaskOut`
   *    (甘特行 `GanttRow` 只有展示用的那几个字段)⇒ 用 `rowIdToTaskId` 反查。
   * ⚠️ **数据现成**:甘特的任务来自共享数据集(`useGanttTasks` 的 `tasks`)
   *    ⇒ **不发请求** ⇒ 打开抽屉零延迟。
   * ⚠️ **不许退化**(issue #417):「点条形」与「点『详情』按钮」
   *    ⇒ **同一个抽屉、同一份数据**。
   */
  const handleBarClick = useCallback(
    (rowId: string) => {
      const task = findTaskByRowId(rowId);
      if (!task) return;
      setDetailRecord(task);
    },
    [findTaskByRowId],
  );

  /**
   * 任务 id → 任务标题(抽屉里的「父任务」要显示**标题**,不是裸 id)。
   *
   * ⚠️ 来自**共享数据集** ⇒ 已经在内存里 ⇒ 不用发请求(与看板同一口径)。
   */
  const taskTitles = useMemo(
    () =>
      new Map(
        tasks.flatMap((task) =>
          task.id == null || !task.title
            ? []
            : ([[task.id, task.title]] as const),
        ),
      ),
    [tasks],
  );

  /**
   * 时间轴还剩多宽 ⇒ 挤不挤。
   *
   * ⚠️ 判据是**时间轴的宽度**(不是容器宽度):左表格的总宽是跟着容器
   * 走的(见 layout.ts),容器窄 ⇒ 表格窄 ⇒ 时间轴相对地宽一点。
   */
  const timelineWidth =
    containerWidth > 0 ? computeTimelineWidth(containerWidth) : 0;
  const narrow = timelineWidth > 0 && timelineWidth < NARROW_TIMELINE_WIDTH;

  /**
   * 甘特的**内容**（两种外皮共用一份 ⇒ 内容只有一处，不会走偏）。
   */
  const body = (
    <>
      {truncated ? (
        <Alert
          type="info"
          showIcon
          title={`共 ${total} 条,已显示前 ${mapping.taskCount} 条`}
          description={`甘特一次只拉一页(后端 page_size 上限 100),本次取回 ${fetched} 条、其中 ${mapping.taskCount} 条画进了甘特;其余任务请到「任务管理」页查看。`}
        />
      ) : null}
      {narrow ? (
        <Alert
          type="warning"
          showIcon
          title="时间轴空间有限？拖动左表格与时间轴之间的分隔条"
          description="往左拖分隔条可以把左表格收窄、时间轴放宽;拖到最左时时间轴能占满整宽。"
        />
      ) : null}
      {/* 工具栏:搜索 + 筛选（同款面板） + 缩放 + 今天/适应 + 新增 */}
      <div className="flex flex-wrap items-center gap-3">
        {/*
          ⚠️ **同款搜索 + 筛选面板**（issue #418）——
          与列表**同一个** `TaskToolbar` 组件、**同一份**筛选状态。

          ⚠️ 原来的「按项目筛选」下拉**删掉了** ⇒ 能力并进筛选面板的「所属项目」
          ⇒ 不许两处都留（验收标准第 5 条）。
        */}
        <TaskToolbar {...toolbarProps} />
        <Segmented<ZoomLevel>
          disabled={!hasChart}
          value={zoom}
          options={[
            { label: '日', value: 'day' },
            { label: '周', value: 'week' },
            { label: '月', value: 'month' },
          ]}
          onChange={(value) => {
            setZoom(value);
            chartRef.current?.setZoom(value);
          }}
        />
        {/* ⚠️ 没有可排期任务时图表根本没挂载 ⇒ 这两个按钮点了没反应
            (点了空气比不给点更糟)⇒ 直接禁用 */}
        <Button
          disabled={!hasChart}
          onClick={() => chartRef.current?.scrollToToday()}
        >
          今天
        </Button>
        <Button
          disabled={!hasChart}
          onClick={() => chartRef.current?.zoomToFit()}
        >
          适应
        </Button>
        {/*
          ⚠️ **「未排期」的提示降级成一行灰字**（issue #66）：
          「任务没排计划日期」是**常态**（大多数任务本来就没排期）⇒
          以前那条占一整行的 `Alert` 会长期挂着、把甘特图往下挤，
          而且「未显示」这个措辞像在报故障。
          ⇒ 改成工具栏行里的一行小字，**点开**能看到**全部**是哪些任务。
        */}
        {mapping.excludedCount > 0 ? (
          <Popover
            trigger="click"
            title={`${mapping.excludedCount} 个任务没有计划起止日期，未在甘特中显示`}
            content={
              <div
                data-role="gantt-unscheduled-list"
                style={{ maxHeight: 240, overflowY: 'auto' }}
              >
                {mapping.excludedTitles.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {mapping.excludedTitles.map((title) => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                ) : (
                  <span>给任务补上计划开始与截止日期后就会出现在甘特上。</span>
                )}
              </div>
            }
          >
            <Typography.Text
              type="secondary"
              style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}
              data-role="gantt-unscheduled-hint"
            >
              {mapping.excludedCount} 个任务未排期，未在甘特中显示 ▸
            </Typography.Text>
          </Popover>
        ) : null}
        {/* 新增任务:与列表页的工具栏同一个位置(操作在最后) */}
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={!canCreate}
          onClick={crud.openCreate}
          title="新建的任务要填「计划开始日期」「计划截止日期」才会出现在甘特上"
        >
          {/* ⭐ issue #673：三个视图的按钮文案统一为「新增」 */}
          新增
        </Button>
      </div>
      {loading ? (
        <div className="flex justify-center py-10">
          <Spin />
        </div>
      ) : mapping.taskCount === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="没有可排期的任务 —— 任务需要计划开始与截止日期才会出现在甘特上"
        />
      ) : (
        <div
          ref={attachChartBox}
          data-testid="pm-gantt-box"
          className="min-h-0 flex-1 overflow-hidden"
        >
          <GanttChart
            ref={chartRef}
            data={data}
            readOnly={!canUpdate}
            labels={labels}
            // ⭐ issue #663:字典还在加载中 ⇒ 状态/优先级两列显示「-」而不是线上码
            labelsLoading={statusLoading || priorityLoading}
            height={chartHeight}
            canEdit={canUpdate}
            canDelete={canDelete}
            // ⚠️ **详情入口**(issue #417)—— 权限码与列表/看板同一口径
            //    (`…:query`)⇒ **不新造权限码**
            canDetail={canOpenDetail}
            onRowAction={handleRowAction}
            // ⚠️ **没权限就不给回调** ⇒ 点条形什么也不会发生(issue #375)
            onTaskBarClick={canOpenDetail ? handleBarClick : undefined}
            onTaskDragEnd={(rowId, change) => {
              void handleTaskDragEnd(rowId, change);
            }}
          />
        </div>
      )}
      {/* 新增/编辑弹窗:与列表页共用同一个表单(后端契约只有一份) */}
      <TaskModalForm
        open={crud.modalOpen}
        record={crud.editing}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
        projectOptions={projectOptions}
        optionsLoading={optionsLoading}
        // ⚠️ **当前项目**（issue #365）：与列表视图同一口径
        // ⇒ 项目详情页的页签里预填、独立页（`/pm/task`）不预填
        projectId={projectId}
        // ⚠️ **当前项目名**（issue #659）：项目详情页签里「所属项目」显示它
        projectName={projectName}
      />
    </>
  );

  /*
    ⚠️ **详情抽屉**(issue #375)—— 与列表 / 看板**同一个组件** ⇒ 内容一致。
    ⇒ ⚠️ **没 `…:query` 权限 ⇒ 连抽屉都不渲染**（「缺一不渲染」口径）。
  */
  const detailDrawer = canOpenDetail ? (
    <TaskDetailDrawer
      open={detailRecord != null}
      record={detailRecord}
      onClose={closeDetail}
      projectNames={projectNames}
      milestoneNames={milestoneNames}
      taskTitles={taskTitles}
    />
  ) : null;

  /*
    ⚠️ **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）：
    详情页里**三个视图都不套白卡**（列表 `cardProps={false}` + 看板/甘特去掉
    `ProCard`）⇒ 三个视图**一致** ⇒ 看着像「内嵌页面」，而不是「卡片里套卡片」。

    ⇒ 这里不用 `ProCard` ⇒ 标题与切换器**自己一行**（放在最上面，靠左标题、
      靠右切换器）⇒ 与列表视图的「标题在工具栏行靠左、切换器在最右」同一口径。

    ⚠️ **独立页（`/pm/task`）不传 `embedded`** ⇒ 保持现状（仍有白卡）。
  */
  if (embedded) {
    return (
      <>
        <div
          ref={pageRef}
          data-testid="task-view-container"
          style={{ height: pageHeight }}
          className="flex flex-col gap-4"
        >
          {/*
            ⭐ issue #682：**详情页页签**里补上与列表视图**同量**的顶部留白
            （列表那一行来自 ProTable 工具栏容器的 `paddingBlock: 16px`）
            ⇒ 三个视图切换时内容**不再上下跳**。
            ⚠️ **只有 embedded（详情页页签）**补 —— 独立页走 `ProCard`
            （头部自带 `paddingBlock: 16px` ⇒ 已经齐平 ⇒ 不许加两次）。
          */}
          <div className="flex items-center justify-between gap-3 pt-4">
            <span data-testid="task-view-title" className="text-base font-semibold">
              任务管理
            </span>
            <span style={SWITCHER_RIGHT_GAP_STYLE}>
              <TaskViewSwitcher value={view} onChange={onViewChange} />
            </span>
          </div>
          <div style={BODY_STYLE}>{body}</div>
        </div>
        {detailDrawer}
      </>
    );
  }

  return (
    <>
      <ProCard
          /*
          ⚠️ **白底与标题都来自 `ProCard`**（issue #277）——
          列表视图的白底是 **ProTable 内部那个 `ProCard`**
          ⇒ ⇒ 甘特用**同一个组件**包一层 ⇒ 圆角 / 内边距 / 底色**完全同款**
          ⇒ ⇒ **不手写 `bg-white` / `rounded` 去「模仿」白底**（那是长得像，不是同款）。

          ⚠️ **`variant="borderless"`**：列表视图那张卡也是 borderless
          （ProTable 的 `cardBordered` 没设 ⇒ `variant` 走 borderless 分支）
          ⇒ ⇒ 两边**边框一致**（都没有边框，只有白底 + 圆角）。

          ⚠️ **标题走 `ProCard` 的 `title`**（issue #277 的决策点 ①）：
          标题与白底**同一个组件提供** ⇒ 一处来源 ⇒ 三个视图都有「任务管理」。
        */
        ref={pageRef}
        variant="borderless"
        data-testid="task-view-card"
        title={<span data-testid="task-view-title">任务管理</span>}
        /*
          ⚠️ **视图切换器在卡片的标题行右侧**（issue #282）：
          切换器从工作台挪下来后，**每个视图都得有一个**
          ⇒ 甘特不过 ProTable ⇒ 没有工具栏行 ⇒ 落在 `ProCard` 的
          **`extra`**（= 标题行右侧 ⇒ 同一行、靠右）
          ⇒ 否则切到看板/甘特就**回不来**了。

          ⚠️ **注意与卡片里那个「日/周/月」的 `Segmented` 区分**：
          那是**缩放级别**（另一个东西），别混。
        */
        extra={
          <span style={SWITCHER_RIGHT_GAP_STYLE}>
            <TaskViewSwitcher value={view} onChange={onViewChange} />
          </span>
        }
        style={{ height: pageHeight }}
        styles={{ body: BODY_STYLE }}
      >
        {body}
      </ProCard>
      {detailDrawer}
    </>
  );
}
