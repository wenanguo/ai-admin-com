/**
 * **任务列表界面**（独立页与项目详情页共用）。
 *
 * ## 为什么抽出来
 *
 * 任务列表出现在两个地方：
 * - 菜单里的「任务」（`/pm/task`）—— **全部项目**的任务
 * - 项目详情页的「任务」页签 —— **当前这个项目**的任务
 *
 * ⚠️ 以前这是**两个各写各的页面**：字段不一样、呈现形态不一样
 * （一个是表格，另一个是「精简表格」/卡片/List）⇒ 用户看着像两个不同的页面，
 * 而且改一个字段要改两个地方。
 *
 * ⇒ 现在是**同一个组件**，唯一的差别是 `projectId`：
 * - 不传 ⇒ 全部项目（菜单里的入口）
 * - 传了 ⇒ 只看这个项目（项目详情页的页签）
 *
 * ## 别的页面想用这个界面
 *
 * ```tsx
 * <TaskListView view="list" onViewChange={changeView} />          // 全部项目
 * <TaskListView projectId={projectId} view="list" onViewChange={…} />  // 只看某个项目
 * ```
 *
 * ⚠️ `view` / `onViewChange` **必传**（issue #282）：
 *    切换器（列表/看板/甘特）**住在列表视图的工具栏行里**
 *    ⇒ 它得知道当前是哪个视图、点了要切到哪去。
 */
import { DownOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Alert, Button } from 'antd';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCrudColumns, useCrudTable } from '@/components/CrudTable';
import { deleteConfirmContent } from '@/components/CrudTable/deleteConfirmText';
import { taskColumns } from '@/components/pm/columns/task';
import {
  CommentsPanel,
  PM_COMMENT_PERMS,
} from '@/components/pm/comment/CommentsPanel';
import { ImportExportButtons } from '@/components/pm/ImportExportButtons';
import { toValueEnum } from '@/components/pm/toValueEnum';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { useProjectNames } from '@/components/pm/useProjectNames';
import type {
  TaskCreateParams,
  TaskListParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import {
  createTask,
  deleteTasks,
  downloadTaskTemplate,
  exportTasks,
  importTasks,
  updateTask,
} from '@/services/api/pm/task';
import { triggerDownload } from '@/services/download';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import TaskModalForm from './TaskModalForm';
import { TaskToolbar } from './TaskToolbar';
import type { TaskView } from './TaskViewSwitcher';
import { TaskViewSwitcher } from './TaskViewSwitcher';
import {
  buildTaskTree,
  collectExpandableKeys,
  flattenTaskTree,
  TASK_TREE_MAX_DEPTH,
  type TaskTreeRow,
} from './buildTaskTree';
import { useContentHeight } from './useContentHeight';
import { useTableBodyHeight } from './useTableBodyHeight';
import { useTaskDataset } from './useTaskDataset';
import { useSharedTaskFilters } from './useSharedTaskFilters';
import { useTaskToolbarProps } from './useTaskToolbarProps';

/** 任务列表界面的 props。 */
export interface TaskListViewProps {
  /**
   * 限定到某个项目。
   *
   * ⚠️ **不传 = 全部项目**（菜单里的入口）；传了 = 只看这个项目
   *    （项目详情页的「任务」页签）。
   */
  projectId?: number;
  /**
   * 当前是哪个视图（列表 / 看板 / 甘特）。
   *
   * ⚠️ **切换器搬进工具栏行了**（issue #282）⇒ 列表视图自带切换器
   *    ⇒ 它得知道当前是哪个视图（否则选中的那一项不对）。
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
   * - `true` ⇒ **不套白卡**（`cardProps={false}`）⇒ 表格直接贴在详情页的
   *   Card body 里 ⇒ **页面的**左右留白 = ProLayout 18 + Card 边框 1 + Card body 12
   *   = **31px**（改之前是 18 + 1 + 24 + 24 = **67px**）。
   * - 不传（独立页 `/pm/task`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
  /**
   * **要自动打开详情的任务 id**（issue #435 的通知跳转）。
   *
   * 通知面板点一条「任务」类通知 ⇒ 跳到 `/pm/task?task_id=<id>`
   * ⇒ 这里在**数据集里找到那条任务**时自动打开它的详情抽屉。
   *
   * ⚠️ 找不到（数据集还没回来 / 那条任务不在当前数据集里）⇒ **不报错**，
   *   用户至少落到了任务列表页。
   */
  focusTaskId?: number | null;
}

/**
 * 任务列表界面。
 *
 * 骨架逻辑（状态机 / 操作列 / 分页）在共享脚手架 `@/components/CrudTable` 里，
 * 这里只留「列定义 + service 调用 + 声明式 JSX」，与其它模块同范式。
 *
 * 一个特别之处：**任务响应里没有项目名与里程碑名**（后端的任务 schema 只带
 * assignee_by / reporter_by），所以项目与里程碑的名字是侧载列表在户端映射的
 * —— 一次拉两张表，列的 render 里查表，不是每行发请求。
 *
 * @param props `projectId` 限定项目；不传就是全部
 */
export function TaskListView({
  projectId,
  view,
  onViewChange,
  embedded,
  focusTaskId,
}: TaskListViewProps): React.ReactElement {
  const access = useAccess();

  /*
    **搜索与筛选的状态**（工具栏上的搜索框 + 筛选面板）。

    ⚠️ **共享状态**（issue #418）：条件住在**三个视图之上**
    （`TaskWorkspace` 的 Provider）⇒ 列表 / 看板 / 甘特共用同一份
    ⇒ 切视图条件不丢、刷新后还在（落在 URL 上）。

    ⚠️ 关键词与筛选条件各有「草稿 / 已生效」两段：
    点「查询」/ 回车才应用关键词，点「确定」才应用筛选条件 ⇒ 见 ./useTaskFilters。
  */
  const { filters, filterTasks } = useSharedTaskFilters();

  /*
    **共享任务数据集** —— 与看板/甘特用的是同一份数据。
    ⇒ 切视图不用重新取数；看板拖完状态，列表里立刻能看到变化。
  */
  const dataset = useTaskDataset({ projectId });

  /**
   * 数据集的**第一次取数结束了吗**（issue #66）。
   *
   * ⚠️ **不看 `dataset.loading`**：react-query 的 `isLoading` 在**首帧**还是 false
   *    （查询要等 effect 才真的发起）⇒ 用它判断会漏掉首帧。
   *    ⇒ 用「数据到了（`dataUpdatedAt > 0`）或出错了（`error`）」判断。
   *
   * ⚠️ 它的用处：**第一次取数结束之前，表格不许显示「暂无数据」**
   *    （否则用户看到的是「空列表」，而不是「正在加载」）。
   */
  const datasetSettled = dataset.dataUpdatedAt > 0 || dataset.error != null;

  /**
   * 数据集的**最新快照**（给异步回调用）。
   *
   * ⚠️ `requestLocal` 是个 async 回调 ⇒ 它拿到的必须是**调用那一刻**的
   *    dataset ⇒ 用 ref 每次渲染时更新（而不是闭包捕获旧值）。
   */
  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;

  /*
    **树形结构**（issue #562）—— 列表视图**本身就是一棵可展开的树**
    （第 4 个「树视图」没了 ⇒ 树结构并进这里）。

    ⚠️ **顺序不能反**：**先过滤 → 再组树**
    ⇒ 树里看到的行集合 == 过滤后的任务集合（**一条不少**）。
  */
  const visibleTasks = useMemo(
    () => filterTasks(dataset.tasks),
    [dataset.tasks, filterTasks],
  );

  /** 组树（纯函数 —— 孤儿 / 环 / 超 3 层的处理见 ./buildTaskTree） */
  const tree = useMemo(() => buildTaskTree(visibleTasks), [visibleTasks]);

  /** 有子任务的节点（= 能展开/收起的那些） */
  const expandableKeys = useMemo(
    () => collectExpandableKeys(tree),
    [tree],
  );

  /**
   * **收起的节点**（issue #562）。
   *
   * ⚠️ **默认全部展开**（人 2026-12-24 拍板）⇒ 初始是**空集**
   *    ⇒ 一进来就看到完整层级；点箭头才收起。
   */
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(
    () => new Set(),
  );

  /** 真正展开着的 key（默认全展开 ⇒ 除非用户手动收起过） */
  const expandedKeys = useMemo(
    () => expandableKeys.filter((key) => !collapsedKeys.has(key)),
    [collapsedKeys, expandableKeys],
  );
  const expandedKeySet = useMemo(() => new Set(expandedKeys), [expandedKeys]);

  /** 摊平成一行行（层级封顶 3 层 ⇒ 超出部分缩进显示，**不隐藏**） */
  const treeRows = useMemo(
    () => flattenTaskTree(tree, { expandedKeys }),
    [expandedKeys, tree],
  );

  /** 任务 id → 它那一行的树信息（渲染时用） */
  const treeRowById = useMemo(() => {
    const map = new Map<number, TaskTreeRow>();
    for (const row of treeRows) {
      if (row.node.id != null) map.set(row.node.id, row);
    }
    return map;
  }, [treeRows]);

  /**
   * **树行的最新快照**（给异步回调用 —— `request` 是 async 回调）。
   *
   * ⚠️ 同 `datasetRef`：闭包里的可能是上一轮的 ⇒ 用 ref 保证用的是
   *    **调用那一刻**的树。
   */
  const treeRowsRef = useRef(treeRows);
  treeRowsRef.current = treeRows;

  /** 展开 / 收起一个节点（点箭头） */
  const toggleTreeRow = useCallback((key: string) => {
    setCollapsedKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /**
   * **收起状态的签名**（变了 ⇒ ProTable 重跑一次 `request` ⇒ 表格重画）。
   *
   * ⚠️ 不加它 ⇒ 点箭头后表格**不会**重画（ProTable 只在 `params` 变时重新取数）。
   */
  const collapsedSignature = useMemo(
    () => Array.from(collapsedKeys).sort().join(','),
    [collapsedKeys],
  );

  /**
   * 等数据集到位（issue #9）。
   *
   * ⚠️ **为什么必须等**：ProTable 的 `request` 是**同步的本地切片** ⇒ 数据集没回来时
   *    它立即 resolve 空数组 ⇒ ProTable 以为「加载完了」⇒ 不显示 loading
   *    ⇒ 用户看到「空列表 → 数据突然冒出来」。
   *
   * ⚠️ **等的是「第一次取数结束」，不是「现在不在 loading」**（issue #66）：
   *    react-query 的 `isLoading` 在**首帧**还是 false（查询要等 effect 才真的发起）
   *    ⇒ 老写法（轮询 `!loading`）会在**首帧**就误判「取完了」
   *    ⇒ ProTable 立刻 resolve 空数组 ⇒ **它自己的 loading 遮罩根本没机会出现**
   *    ⇒ 载入期间既没有圈、又露出「暂无数据」（issue #9 的老症状）。
   *    ⇒ 改成等「数据到了（`dataUpdatedAt > 0`）或出错了（`error`）」。
   *
   * ⚠️ **为什么不能靠 ProTable 的 `loading` prop**：它会被 ProTable 的
   *    **内部请求状态覆盖**（外部 loading 只在 useFetchData 里当初值用）。
   *
   * ⚠️ **为什么不用 `ensureQueryData` 的 promise**：那个 promise 会被 memo 复用
   *    ⇒ 可能早就 resolved ⇒ `await` 它等于没等。
   *
   * ⇒ 轮询（最多 10 秒）⇒ 表格不会被永远卡住。
   */
  const waitForDataset = useCallback(async () => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const current = datasetRef.current;
      // 数据到了（dataUpdatedAt > 0）或取数失败了 ⇒ 这次等到了
      if (current.dataUpdatedAt > 0 || current.error) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }, []);

  /**
   * 列表视图的高度 = 内容区的可用高度（与看板/甘特同一口径，issue #9）。
   *
   * ⚠️ 以前是 ProTable 的**自然高度**（10 行/页 ≈ 600px）⇒ 三个视图高度对不上。
   */
  const {
    ref: listRef,
    element: listElement,
    height: listHeight,
  } = useContentHeight<HTMLDivElement>();
  /** 表格体的高度（让表格体吃满剩余高度、表头固定） */
  const tableBodyHeight = useTableBodyHeight(listElement, listHeight);

  // 载荷有两种形状:新增带创建三列,更新不带 —— 见 services/api/pm/task.ts
  const crud = useCrudTable<TaskOut, TaskCreateParams | TaskUpdateParams>({
    create: createTask,
    update: updateTask,
    remove: deleteTasks,
    // ⚠️ 写操作后要**重新取全量**（本地筛选的数据源变了），
    //    而不是刷 ProTable（刷了也只是把同一份数据重新切一遍）。
    reload: dataset.reload,
    /*
      **批量删除**（issue #472）—— **可选**：不给就没有多选、也没有按钮。

      ⚠️ 权限码与**单条删除同一个**（`…:delete`）⇒ 没有它 ⇒ 按钮**整个不渲染**。
      ⚠️ 数据源是**本地切片** ⇒ 刷新用 `dataset.reload`（与上面同一个口径）。
    */
    batch: {
      deletePerm: 'module_pm_project:pm_task:delete',
      entityName: '任务',
    },
  });

  // 侧载的项目/里程碑名字:一次拉两张表,列里查表映射成名字
  const {
    projectNames,
    milestoneNames,
    projectOptions,
    milestoneOptions,
    loading: optionsLoading,
    projectTotal,
    milestoneTotal,
  } = useProjectNames();

  // 字典选项:表格标签(DictTag 内部也用它)与搜索下拉(valueEnum)共用,
  // useDictOptions 有模块级缓存,这里三个类型各只发一次请求
  const { options: statusOptions } = useDictOptions('module_pm_task_status');
  const { options: typeOptions } = useDictOptions('module_pm_task_type');
  const { options: priorityOptions } = useDictOptions('module_pm_priority');

  const statusValueEnum = useMemo(
    () => toValueEnum(statusOptions),
    [statusOptions],
  );
  const typeValueEnum = useMemo(() => toValueEnum(typeOptions), [typeOptions]);
  const priorityValueEnum = useMemo(
    () => toValueEnum(priorityOptions),
    [priorityOptions],
  );

  /**
   * **工具栏的 props**（issue #418）—— 与看板 / 甘特**同一份**接线。
   *
   * ⚠️ 走**同一个** helper ⇒ 三个视图的工具栏接法逐字一致
   * ⇒ 不会出现「甘特接错了字段」这种只有真人才发现的问题。
   */
  const toolbarProps = useTaskToolbarProps({
    filters,
    statusOptions,
    priorityOptions,
    typeOptions,
    projectOptions,
  });

  /*
    **导出 / 导入 / 下载模板**（issue #434）。

    ⚠️ **导出带上的是「当前的筛选条件」**（`filters.params` + 页签限定的
    `project_id`）⇒ 导出的行 = 后端在**同一组条件**下的**全部**行
    （后端 export 走 `list_service`，不分页 ⇒ 不受前端分页影响）。
  */
  const exportParams = useMemo(
    () =>
      ({
        ...(filters.params as TaskListParams),
        ...(projectId ? { project_id: projectId } : {}),
      }) as TaskListParams,
    [filters.params, projectId],
  );

  /** 导出：后端给的 xlsx ⇒ 交给浏览器下载 */
  const handleExport = useCallback(async () => {
    triggerDownload(await exportTasks(exportParams));
  }, [exportParams]);

  /** 导入：上传文件 ⇒ 展示**后端给的**结果 */
  const handleImport = useCallback(async (file: File) => {
    const response = await importTasks(file);
    return response?.data ?? response?.msg ?? '导入完成';
  }, []);

  /** 下载模板：后端给的模板文件 */
  const handleDownloadTemplate = useCallback(async () => {
    triggerDownload(await downloadTaskTemplate());
  }, []);

  /**
   * 列表的取数：**在本地做**（过滤 → 组树 → 摊平成行）。
   *
   * ⚠️ 筛选语义照后端（LIKE / eq 的区别）—— 见 ./filterTasks。
   *
   * ⚠️ **过滤只发生在这一处**（issue #418 验收标准第 4 条）：
   * `filterTasks` 是**共享 hook 绑定好的那个函数**（同一份已生效条件）
   * ⇒ 列表看到的行集合 == 甘特画出来的条形集合 == 看板上的卡片集合。
   *
   * ⚠️ **顺序不能反**（issue #562）：**先过滤 → 再组树**
   * ⇒ 树里看到的行集合 == 过滤后的任务集合（一条不少）。
   *
   * ⚠️ **不分页**（issue #562）：**树形表格不分页**
   * ⇒ 分页器只数根节点却把整棵树都渲染出来 ⇒ 会数错
   * （口径与部门管理 `frontend/e2e/dept.spec.ts` 一致）。
   */
  const requestLocal = useCallback(
    async (params: {
      current?: number;
      pageSize?: number;
      [key: string]: unknown;
    }) => {
      // ⚠️ **等数据集到位**（issue #9）：见 `waitForDataset` 的注释。
      await waitForDataset();
      const rows = treeRowsRef.current;
      return {
        data: rows.map((row) => row.node.task),
        total: rows.length,
        success: true,
      };
    },
    [waitForDataset],
  );

  const columns: ProColumns<TaskOut>[] = [
    ...taskColumns({
      statusValueEnum,
      priorityValueEnum,
      typeValueEnum,
      projectOptions,
      projectNames,
      milestoneNames,
    }).map((column) =>
      /*
        **标题列 = 树形的落点**（issue #562）。

        ⚠️ **只改「渲染」**（`render`）⇒ **列定义一个字不动**
        （字段、宽度、顺序全部照旧 ⇒ 其它视图 / 导出 / 列设置都不受影响）。
      */
      column.dataIndex === 'title'
        ? {
            ...column,
            render: (_: unknown, record: TaskOut) => {
              const row =
                record.id == null ? undefined : treeRowById.get(record.id);
              return (
                <TaskTreeTitleCell
                  record={record}
                  row={row}
                  expanded={row ? expandedKeySet.has(row.key) : false}
                  onToggle={toggleTreeRow}
                />
              );
            },
          }
        : column,
    ),
  ];

  /*
    **详情抽屉的状态**（issue #359）。

    ⚠️ **只存行数据**（`TaskOut`）⇒ 抽屉**不请求** detail 接口
      （用列表行的快照,与编辑弹窗同一口径,见 ./TaskDetailDrawer）。
    ⚠️ `undefined` = 抽屉关着 ⇒ 不用额外的 open 布尔。
  */
  const [detailRecord, setDetailRecord] = useState<TaskOut | undefined>(
    undefined,
  );
  const openDetail = useCallback((record: TaskOut) => {
    setDetailRecord(record);
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  /*
    **评论面板的状态**（issue #470）。

    ⚠️ **独立面板**（不是详情抽屉的一个页签）⇒ 详情抽屉保持**严格只读**
      （issue #359 那条「输入框数为 0」的断言一个字都不许动）。
    ⚠️ 存的是**行数据** ⇒ 面板标题能显示任务名，且不用额外请求。
  */
  const [commentRecord, setCommentRecord] = useState<TaskOut | undefined>(
    undefined,
  );
  const openComments = useCallback((record: TaskOut) => {
    setCommentRecord(record);
  }, []);
  const closeComments = useCallback(() => {
    setCommentRecord(undefined);
  }, []);

  /*
    **自动打开某条任务的详情**（issue #435：通知面板的跳转落点）。

    ⚠️ 只在**第一次**找到它时打开（ref 记着开过哪个 id）
    ⇒ 用户手动关掉抽屉后不会又自己弹出来。
  */
  const openedFocusRef = useRef<number | null>(null);
  useEffect(() => {
    if (focusTaskId == null) return;
    if (openedFocusRef.current === focusTaskId) return;
    const task = dataset.tasks.find((item) => item.id === focusTaskId);
    // 数据集里还没有它 ⇒ 等下一次（数据回来会自动重跑这个 effect）
    if (!task) return;
    openedFocusRef.current = focusTaskId;
    setDetailRecord(task);
  }, [dataset.tasks, focusTaskId]);

  /** 任务 id → 标题（父任务在抽屉里显示标题用；来自共享数据集） */
  const taskTitles = useMemo(
    () =>
      new Map(
        dataset.tasks.flatMap((task) =>
          task.id == null || !task.title ? [] : ([[task.id, task.title]] as const),
        ),
      ),
    [dataset.tasks],
  );

  const operationColumns = useCrudColumns<TaskOut>({
    onEdit: crud.openEdit,
    onDelete: crud.handleDelete,
    editPerm: 'module_pm_project:pm_task:update',
    deletePerm: 'module_pm_project:pm_task:delete',
    entityName: '任务',
    /*
      「详情」= **只读**入口(issue #359)⇒ 在「编辑」左边。

      ⚠️ **权限码用已有的 `…:query`** —— 详情抽屉**不请求** detail 接口
        (用列表行的数据,见 TaskDetailDrawer)⇒ 只要能看列表就能看详情
        ⇒ **不许新造 `…:detail` 权限码**(没人有这个码就点不开)。
    */
    onDetail: openDetail,
    detailPerm: 'module_pm_project:pm_task:query',
    /*
      删除二次确认的**内容**（issue #417）—— 带任务名 ⇒ 用户知道删的是哪一条。
      ⚠️ 文案与甘特的 `modal.confirm` **共用同一份常量**
        （`deleteConfirmText.ts`）⇒ 两个视图逐字一致。
    */
    deleteContent: (record) => deleteConfirmContent(record.title ?? '该任务'),
    /*
      「评论」入口（issue #470）—— **同一个「操作」列**里的第四个按钮。

      ⚠️ 权限码用后端已有的 `module_pm_comment:pm_comment:query`
        （看评论 ⇒ 只要 query；发评论由面板里的 `:create` 单独门控）。
      ⚠️ 没有权限 ⇒ 按钮**不渲染**（脚手架里统一门控）。
    */
    extraActions: [
      {
        label: '评论',
        perm: PM_COMMENT_PERMS.query,
        onClick: openComments,
        testId: 'task-comment-action',
      },
    ],
  });

  /*
    侧载有上限(后端 page_size 最大 100):项目与里程碑都会越攒越多,
    侧载到的是最新的 100 条 ⇒ 更早的实体在表格里查不到名字(显示为 -)。
    这条上限**不静默**:侧载被截断时给一条提示(与看板页、风险页同款)。

    ⚠️ 提示只说**真的被截断的那一个**:项目多、里程碑少是常态,把没被截断的
    也写进去等于夸大。侧载到的条数与后端的总数都比一比才知道截没截。
  */
  const projectTruncated = projectTotal > projectOptions.length;
  const milestoneTruncated = milestoneTotal > milestoneOptions.length;
  const sideLoadTruncated = projectTruncated || milestoneTruncated;
  const truncatedText = [
    projectTruncated
      ? `一共 ${projectTotal} 个项目,侧载只拿到最新的 ${projectOptions.length} 个,更早的在表格里显示为 -`
      : null,
    milestoneTruncated
      ? `一共 ${milestoneTotal} 个里程碑,侧载只拿到最新的 ${milestoneOptions.length} 个,更早的在表格里显示为 -`
      : null,
  ]
    .filter((part): part is string => part !== null)
    .join(';');

  return (
    <div ref={listRef} style={{ height: listHeight, position: 'relative' }}>
      {sideLoadTruncated ? (
        <Alert
          type="info"
          showIcon
          title="项目名/里程碑名来自侧载列表,后端一次最多给 100 条"
          description={`${truncatedText}。表单的「所属里程碑」下拉按所选项目单独拉取(只含所选项目的里程碑),但它自己也受后端 100 条的上限约束 —— 所选项目的里程碑超过 100 个时,下拉里只有最新的 100 个。`}
        />
      ) : null}
      {/*
        **三条「不静默」提示**（issue #562 保留 #492 的口径）——
        树结构并进列表视图后**不许丢**：

        - **层级超过 3 层** ⇒ 一条提示（数据**一条不少**，只是缩进到第 3 层）；
        - **孤儿任务**（父任务不存在）⇒ 一条提示（它们**当根**显示，不是被丢了）；
        - **父子关系成环** ⇒ 一条提示（环上的任务**当根**显示，不会死循环）。
      */}
      {tree.deepCount > 0 ? (
        <Alert
          type="info"
          showIcon
          title={`有 ${tree.deepCount} 个任务超过了 ${TASK_TREE_MAX_DEPTH} 层，已折叠显示（缩进到第 ${TASK_TREE_MAX_DEPTH} 层）`}
          data-testid="task-tree-depth-warning"
        />
      ) : null}
      {tree.orphanCount > 0 ? (
        <Alert
          type="warning"
          showIcon
          title={`有 ${tree.orphanCount} 个任务的父任务不存在，已按根任务显示`}
          data-testid="task-tree-orphan-warning"
        />
      ) : null}
      {tree.hasCycle ? (
        <Alert
          type="warning"
          showIcon
          title="部分任务的父子关系构成了环，已按根任务显示"
          data-testid="task-tree-cycle-warning"
        />
      ) : null}
      <ProTable<TaskOut>
        /*
          ⚠️ **标题在这里**（issue #272）：「任务管理」落在**表格上方那一行的左侧**，
          与右侧的工具栏（搜索 / 查询 / 筛选 + 新增）**同行**
          ⇒ 与里程碑页（`MilestoneListView` 的 `headerTitle="里程碑管理"`）**完全同构**。

          ⚠️ **工作台上不再写这个标题**（`TaskWorkspace` 那行只剩 Segmented）
          ⇒ 同一个标题只出现一次（以前这条注释劝人别加标题 ⇒ 现在反过来：就该加）。
        */
        headerTitle="任务管理"
        rowKey="id"
        actionRef={crud.actionRef}
        columns={[...columns, ...operationColumns]}
        request={requestLocal}
        /*
          ⚠️ **多选是可选能力**（issue #472）：勾选框（表头 + 行）由共享脚手架给
            ⇒ 四个 PM 列表**同一份**实现，勾选状态、批量删除按钮都在那儿。
        */
        rowSelection={crud.rowSelection}
        /*
          ⚠️ **`cardProps={false}` = 不套白卡**（issue #336 · 详情页的页签）：
          ProTable 内部默认用一张 `ProCard` 包着表格 ⇒ 那张卡左右各 24px
          ⇒ 详情页里左右留白 = 18（页面容器）+ 12（Card body）+ 24（这张卡）= 54px
          ⇒ 页签内容区看着很小。
          ⇒ 详情页里**不要这张卡** ⇒ 表格直接贴在 Card body 里 ⇒ 左右 30px。
          ⚠️ **独立页不传** ⇒ 保持现状（仍有白卡）⇒ 别做成全局行为。
        */
        cardProps={embedded ? false : undefined}
        /*
          ⚠️ **项目限定不在这里**：数据集取数时就已经限定了项目
          （useTaskDataset({ projectId })）⇒ 这里再传一遍是多余的。

          `__v` 是**数据集的版本号**（react-query 的 dataUpdatedAt）：
          数据集变了（写操作后重新取数、看板拖拽改状态）⇒ ProTable 重跑
          一次本地切片 ⇒ 表格立刻是新的。
          ⚠️ 它不在可搜索字段的白名单里 ⇒ 不会被当成筛选条件（见 filterTasks）。

          ⚠️ **已生效的筛选条件也走这里**（`filters.params`）：
          ProTable 会把 `params` 合并进 `request` 的入参 ⇒ `requestLocal` 拿到的
          就是 `title` / `status_code` … ⇒ **筛选语义完全由 filterTasks 决定**
          ⇒ 与改造前完全一致（不多一套筛选逻辑）。
        */
        params={{
          ...filters.params,
          __v: dataset.dataUpdatedAt,
          /*
            ⚠️ **收起状态的变化**（issue #562）⇒ ProTable 重跑一次 `request`
            ⇒ 表格重画（否则点箭头后行数不变 ⇒ 看起来没反应）。
          */
          __tree: collapsedSignature,
        }}
        /*
          ⚠️ **关掉 ProTable 自带的搜索表单**：搜索与筛选都收进工具栏
          （搜索框 + 「查询」+ 「筛选」面板）⇒ 不要那一整块表单。
        */
        search={false}
        /*
          ⚠️ **不分页**（issue #562）—— **树形表格不分页**。

          为什么：分页器只数**根节点**，却把**整棵树**都渲染出来 ⇒ 数错
          （页脚说 N 条，页面里其实有 N + 所有后代）。
          ⇒ 与部门管理（`frontend/e2e/dept.spec.ts`）**同一口径**。
        */
        pagination={false}
        /*
          ⚠️ **每行带上树的信息**（issue #562）：
          `data-level` = **渲染层级**（封顶 3 层）· `data-depth` = **真实层级**
          ⇒ UI 上能说清楚「它其实更深」⇒ 单测 / e2e 也能据此断言。
        */
        onRow={(record) => {
          const row =
            record.id == null ? undefined : treeRowById.get(record.id);
          return {
            'data-testid': 'task-tree-row',
            'data-task-id': record.id ?? undefined,
            'data-level': row?.level,
            'data-depth': row?.depth,
          } as React.HTMLAttributes<HTMLTableRowElement>;
        }}
        /*
          ⚠️ **载入期间不显示「暂无数据」**（issue #66）：
          自绘覆盖层删掉以后，antd 的空状态文字会露在载入遮罩下面
          ⇒ 用户又看到「空列表」（issue #9 的老症状）。
          ⇒ 数据集**第一次取数结束之前**把 `emptyText` 置空（`null` ⇒ 不渲染空状态）。
          ⚠️ antd 的合并顺序是 `{...ConfigProvider 的 locale, ...props.locale}`
          ⇒ 这里传的 `emptyText` 能盖掉默认的「暂无数据」。
        */
        locale={{ emptyText: datasetSettled ? undefined : null }}
        /*
          ⚠️ **载入中要有提示**（issue #9）：
          `request` 是**同步的本地切片**（数据来自 `useTaskDataset`）⇒ 数据集没回来时
          它立即 resolve 一个空数组 ⇒ ProTable 认为「加载完成」⇒ 显示「暂无数据」
          ⇒ 用户看到「空列表 → 数据突然冒出来」。
          ⇒ 真正的解法在 `requestLocal` 里（`await dataset.ready`）：
            外部的 `loading` prop 会被 ProTable 的内部请求状态覆盖，不可靠。
        */
        // 列多的时候横向滚动,不要把表头挤成竖排的一列字
        //
        // ⚠️ `y` = 表格体高度 ⇒ 表格体**内部滚动**、表头固定，
        //    高度跟着内容区走（三个视图统一，issue #9）
        scroll={{
          x: 'max-content',
          ...(tableBodyHeight === undefined ? {} : { y: tableBodyHeight }),
        }}
        // 错误提示由请求层统一弹,这里只需阻止 ProTable 把 rejection 重新抛出
        // (ProComponents v3 在 onRequestError 未定义时会 rethrow,产生未捕获的 promise rejection)
        onRequestError={() => {}}
        toolBarRender={() => [
          /*
            ⚠️ 看板/甘特的入口**不在这里了** —— 它们现在是**同一个页面**的
            另外两种视图（各自的视图里各有切换器，见 TaskBoard / TaskGantt）。

            搜索框 + 「查询」+ 「筛选」都收在这里（见 ./TaskToolbar）。
          */
          <TaskToolbar key="toolbar" {...toolbarProps} />,
          /*
            「导出 Excel」与「导入」在**搜索/筛选的右边**、「新增」的左边
            ⇒ 四个模块**同一位置**（issue #434）。
            ⛔ 没有权限 ⇒ **整个按钮不渲染**（不是 disabled）。
          */
          <ImportExportButtons
            key="import-export"
            entityName="任务"
            exportPerm="module_pm_project:pm_task:export"
            importPerm="module_pm_project:pm_task:import"
            downloadPerm="module_pm_project:pm_task:download"
            onExport={handleExport}
            onImport={handleImport}
            onDownloadTemplate={handleDownloadTemplate}
            testIdPrefix="task"
          />,
          /*
            「批量删除」（issue #472）—— **勾选后才出现**；
            没有 `:delete` 权限 ⇒ **整个按钮不渲染**。
            ⛔ 不做「批量改状态」—— 那个后端端点是坏的（见 issue #472）。
          */
          crud.batchDeleteButton,
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            disabled={!access.hasPermission('module_pm_project:pm_task:create')}
            onClick={crud.openCreate}
          >
            新增
          </Button>,
          /*
            ⚠️ **视图切换器在这里**（issue #282）：
            人要的是「切换器跟查询/新增**同一行**、放最右边」
            ⇒ 它是 `toolBarRender` 的**最后一个** ⇒ 渲染在齿轮（列设置）左边。

            ⚠️ **「最右」在本仓的准确含义 =「齿轮左边」**（issue #358 · 实测更正）：
            ProTable 工具栏行**最右固定是 3 个图标**
            （⟳ 刷新 · ⚙ 表格密度 · ⚙ 列设置 ⇒ 合计约 **88px**）
            ⇒ ⇒ 切换器**不是绝对最右** ⇒ 它在那 3 个图标的**左边**
            ⇒ ⇒ 所以这句话**不许写成「视觉上就是那一行的最右」**
              （那会把一条做不到的要求写成做到了 ⇒ 后面的人照着这句话去验收就会判错）。

            ⚠️ **为什么不放工作台上**（issue #282 之前的做法）：
            那一行（ProTable 的工具栏行）**只有列表视图有**
            ⇒ 切换器放工作台上 ⇒ 切到看板/甘特就**回不来**了。
          */
          <TaskViewSwitcher
            key="view-switcher"
            value={view}
            onChange={onViewChange}
          />,
        ]}
      />
      <TaskModalForm
        open={crud.modalOpen}
        record={crud.editing}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
        projectOptions={projectOptions}
        optionsLoading={optionsLoading}
        // ⚠️ **当前项目**（issue #365）：新增任务时「所属项目」默认填它
        // ⇒ 独立任务页（`/pm/task`）不传 ⇒ **不预填**（那里看的是全部项目）
        projectId={projectId}
      />
      {/*
        **只读详情抽屉**（issue #359）⇒ 数据来自**列表行**，不请求 detail 接口。
        ⚠️ 与编辑弹窗**并存但互不干扰**：编辑弹窗走 `crud`，抽屉走 `detailRecord`。
      */}
      <TaskDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
        projectNames={projectNames}
        milestoneNames={milestoneNames}
        taskTitles={taskTitles}
      />
      {/*
        **评论面板**（issue #470）—— **独立面板**（⛔ 不塞进详情抽屉）。

        ⚠️ 与详情抽屉**并存但互不干扰**：抽屉走 `detailRecord`，面板走 `commentRecord`。
      */}
      <CommentsPanel
        open={commentRecord != null}
        targetTypeCode="task"
        targetId={commentRecord?.id}
        onClose={closeComments}
        title={
          commentRecord?.title ? `评论 · ${commentRecord.title}` : '评论'
        }
        /*
          ⭐ **测试 id 前缀**（issue #493）—— 泛化后**任务侧的 id 一个字没变**
          （`task-comments-panel` / `task-comment-item` …）
          ⇒ ⇒ **既有 e2e 脚本 `frontend/e2e/pm-task-comments.spec.ts` 不用改**。
        */
        testIdPrefix="task"
      />
      {/*
        ⚠️ **载入指示只留 ProTable 自带的那一个**（issue #66）。

        以前这里**自己**又画了一个覆盖层（居中 Spin + 「载入中…」）
        ⇒ 与 ProTable 自带的遮罩**两个一起转**。

        ⚠️ **为什么以前要自己画**（issue #9）：
        ProTable 自带的遮罩挂在**表格体**上 ⇒ 表格体还没数据时高度为 0 ⇒ 遮罩看不见
        ⇒ 用户只看到「空列表」。

        ⚠️ **现在为什么不需要了**：
        - 自带的那个**看得见**：antd 在「空表 + loading」时会在空区渲染 `Spin`；
        - 表格体**不会是 0**：`scroll.y` 有下限 200（见 `useTableBodyHeight`）
          ⇒ 空区有高度 ⇒ 圈有地方待着。
      */}
    </div>
  );
}

/** 一层的缩进（px）—— 与 #492 的树视图同一口径 */
const INDENT_PX = 24;

/** 展开 / 收起按钮的宽度（各行对齐 ⇒ 固定宽度占位） */
const TOGGLE_PX = 24;

/**
 * **标题列里的树形装饰**（issue #562）。
 *
 * 组成：**缩进**（按层级）+ **展开 / 收起箭头**（有子任务时）+ **标题**。
 *
 * ⚠️ **缩进挂在标题列里**（不是整行）⇒ 勾选与状态那些列**横向对齐**
 *    ⇒ 层级只由标题的缩进表达。
 * ⚠️ `row.level` 是**渲染层级**（封顶 3 层）⇒ 超过 3 层的照样显示（只是缩进一样）。
 */
function TaskTreeTitleCell({
  record,
  row,
  expanded,
  onToggle,
}: {
  /** 这一行的任务 */
  record: TaskOut;
  /** 这一行的树信息（没有 ⇒ 不在树里 ⇒ 当平铺的一行显示） */
  row?: TaskTreeRow;
  /** 展开 / 收起图标（由父组件按状态传进来） */
  expanded: boolean;
  /** 展开 / 收起 */
  onToggle(key: string): void;
}): React.ReactElement {
  const level = row?.level ?? 1;
  return (
    <span
      className="flex min-w-0 items-center gap-1"
      data-role="task-tree-title-cell"
    >
      {/* 缩进（按层级；没有树信息时 = 0） */}
      <span
        data-role="task-tree-indent"
        style={{ width: (level - 1) * INDENT_PX, flexShrink: 0 }}
      />
      {row?.hasChildren ? (
        <Button
          type="text"
          size="small"
          data-testid="task-tree-toggle"
          aria-label="展开 / 收起子任务"
          icon={
            <span data-role="task-tree-toggle-icon">
              {expanded ? <DownOutlined /> : <RightOutlined />}
            </span>
          }
          onClick={() => {
            onToggle(row.key);
          }}
        />
      ) : (
        <span style={{ width: TOGGLE_PX, flexShrink: 0 }} />
      )}
      {/*
        ⚠️ **不许截断**（issue #562）：标题**照旧换行**（与改造前的列表一致）
        ⇒ 标题太长时行会变高 ⇒ 表格体**吃得下**、会自己滚
        ⇒ （`truncate` 会把行压扁 ⇒ 内容变矮 ⇒ 表格体不再吃满高度）
      */}
      <span data-role="task-tree-title">{record.title ?? '-'}</span>
    </span>
  );
}
