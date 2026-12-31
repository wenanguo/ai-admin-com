import { PlusOutlined } from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Alert, Avatar, Button, Card, Col, Empty, Row, Spin, theme } from 'antd';
import dayjs from 'dayjs';
import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { useCrudTable } from '@/components/CrudTable';
import { DictTag } from '@/components/pm/DictTag';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { useProjectNames } from '@/components/pm/useProjectNames';
import type {
  TaskCreateParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import { createTask, deleteTasks, updateTask } from '@/services/api/pm/task';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import TaskModalForm from './TaskModalForm';
import { TaskToolbar } from './TaskToolbar';
import type { TaskView } from './TaskViewSwitcher';
import { TaskViewSwitcher } from './TaskViewSwitcher';
import { type BoardStatus, useBoardColumns } from './useBoardColumns';
import { useContentHeight } from './useContentHeight';
import { useSharedTaskFilters } from './useSharedTaskFilters';
import { useTaskToolbarProps } from './useTaskToolbarProps';

/**
 * 任务看板 —— **视图**（不是页面了）。
 *
 * 现在它挂在任务页面的 Segmented 上（`TaskWorkspace`）⇒
 * 与列表/甘特共用**同一份数据**（`useTaskDataset`）⇒ 切过来不用重新取数。
 *
 * 六列(待规划/待办/进行中/阻塞/评审/已完成),**已取消的任务不进看板** ——
 * 取消掉的任务已经退出工作流,取消操作走列表页的编辑弹窗。
 *
 * **白底与标题都来自 `ProCard`**（issue #277）——
 * 列表视图的白底是 ProTable 内部那个 `ProCard` ⇒ 同一个组件 ⇒ 同款同源。
 *
 * 拖拽用**浏览器原生的 HTML5 拖放**(draggable / dragstart / dragover / drop):
 * 项目里没有装拖拽库,原生拖放够用,也不必为一个页面引一个依赖。
 * 拖拽**只改 status_code 一个维度**,写的是整对象 PUT,写失败卡片回原列 ——
 * 细节见 useBoardColumns。
 *
 * ## 点卡片 ⇒ 打开详情抽屉（issue #370）
 *
 * - **复用现有的 `TaskDetailDrawer`**（不新建）⇒ 与列表「详情」是同一个组件。
 * - **数据源现成**：看板任务来自**侧载全量**（`useTaskDataset`）⇒ 同一个
 *   `TaskOut` 形状 ⇒ **不需要新请求**。
 * - 权限沿用 **`module_pm_project:pm_task:query`**（看板本身就要 query）。
 * - ⚠️ **点击与拖拽要分开判定**：卡片**可拖拽**（改状态）⇒ 用**位移阈值**
 *   区分「点」与「拖」⇒ **拖完松手不许弹抽屉**。
 */

/** 今天(本地日期,YYYY-MM-DD) */
function today(): string {
  return dayjs().format('YYYY-MM-DD');
}

/**
 * 截止日是否已过。
 *
 * 后端给的是 `date`(YYYY-MM-DD 字符串),今天也取**本地**日期的同样格式 ——
 * ISO 日期的字典序就是时间序,直接比字符串就行。
 */
function isOverdue(dueDate?: string | null): boolean {
  if (!dueDate) return false;
  return dueDate < today();
}

/**
 * 内容区的样式（两种外皮共用）。
 *
 * ⚠️ **body 吃掉外层剩下的高度**（外层高度写死 ⇒ body 必须自己撑满）：
 * - `flex: 1` ⇒ body 占满「外层高度 − 标题行高度」；
 * - `minHeight: 0` ⇒ 允许 body **缩到比内容小**（否则列区会把外层撑破，
 *   页面就会多出一条外层滚动条）。
 * - `display: flex` + `flexDirection: column` ⇒ 看板列区（`flex-1`）
 *   能像以前那样「吃满剩余高度、自己在列内滚」。
 *
 * ⚠️ **`overflow: auto`**（issue #306）：
 *   列多/卡片多时列区会**比 body 高** ⇒ 不给滚动容器就会把
 *   外层撑破 ⇒ **整页多出一条滚动条**（人 2026-12-05 反馈的同类问题）。
 *   ⇒ 让溢出**留在里面滚**，页面自己不滚。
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
  overflow: 'auto',
};

/**
 * **指针位移超过这个值（px）就算「拖」而不是「点」**（issue #370）。
 *
 * ⚠️ 看板卡片**可拖拽**（拖到别的列改状态）⇒ 「点一下」与「拖一下」
 *    用的是同一套鼠标事件 ⇒ 必须**分开判定**，否则**拖完松手就弹抽屉**
 *    （把「改状态」变成「改状态 + 弹一个抽屉」⇒ 误伤）。
 *
 * ⇒ 5px：比浏览器自己判「拖拽」的阈值小 ⇒ 轻微抖动仍算「点」，
 *   而真正的拖动（跨列 ⇒ 至少几十像素）一定超阈值。
 */
const DRAG_MOVE_THRESHOLD = 5;

/** 看板卡片:标题 + 优先级标签 + 负责人 + 估时 + 截止日(逾期标红) */
function TaskCard({
  task,
  draggable,
  dragging,
  onDragStart,
  onDragEnd,
  onOpenDetail,
}: {
  task: TaskOut;
  /** 能不能拖(没有 update 权限就不给拖) */
  draggable: boolean;
  /** 是不是正在被拖的那张(半透明,好知道拖的是哪张) */
  dragging: boolean;
  onDragStart: (task: TaskOut, event: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  /** 点卡片 ⇒ 打开详情抽屉（没权限就**不传** ⇒ 点了什么也不发生） */
  onOpenDetail?: (task: TaskOut) => void;
}) {
  const { token } = theme.useToken();
  const assignee = task.assignee_by?.name ?? null;
  const overdue = isOverdue(task.due_date);

  /** 按下时的位置（用来把「点」与「拖」分开判定） */
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  /** 这一下是不是「拖」起来的（浏览器多半根本不会在拖完后派发 click ⇒ 这是兜底） */
  const draggedRef = useRef(false);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pointerOrigin.current = { x: event.clientX, y: event.clientY };
    draggedRef.current = false;
  };

  const handleDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    draggedRef.current = true;
    onDragStart(task, event);
  };

  /**
   * 点卡片 ⇒ 打开详情抽屉。
   *
   * ⚠️ **只有「点」才开抽屉**：
   *    - 拖过（`draggedRef`）⇒ 不开；
   *    - 按下到松手的**位移超阈值** ⇒ 不开（那是拖，不是点）。
   */
  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const origin = pointerOrigin.current;
    pointerOrigin.current = null;
    if (draggedRef.current) return;
    if (origin) {
      const dx = Math.abs(event.clientX - origin.x);
      const dy = Math.abs(event.clientY - origin.y);
      if (dx > DRAG_MOVE_THRESHOLD || dy > DRAG_MOVE_THRESHOLD) return;
    }
    onOpenDetail?.(task);
  };

  return (
    <Card
      size="small"
      draggable={draggable}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      hoverable={Boolean(onOpenDetail)}
      data-task-id={task.id}
      className={
        [dragging ? 'opacity-50' : '', onOpenDetail ? 'cursor-pointer' : '']
          .filter(Boolean)
          .join(' ') || undefined
      }
    >
      <div className="flex flex-col gap-2">
        <div className="font-medium">{task.title ?? '-'}</div>
        <div className="flex flex-wrap items-center gap-2">
          <DictTag dictType="module_pm_priority" value={task.priority_code} />
          {assignee ? (
            <span className="flex items-center gap-1">
              {/* Avatar 自己也是可拖的,关掉它,免得拖卡片时拖到头像上 */}
              <Avatar size="small" draggable={false}>
                {assignee.slice(0, 1)}
              </Avatar>
              <span>{assignee}</span>
            </span>
          ) : null}
          {task.estimate_hours != null ? (
            <span>估时 {task.estimate_hours}h</span>
          ) : null}
          {task.due_date ? (
            <span style={overdue ? { color: token.colorError } : undefined}>
              {task.due_date}
            </span>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/**
 * 任务看板页。
 *
 * 看板是「读 + 改状态」的面:读要 `module_pm_project:pm_task:query`,
 * 拖拽(改状态)要 `module_pm_project:pm_task:update` —— 没有 update 的角色
 * 看得到卡片,但拖不动。
 */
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

/** 看板视图的 props */
export interface TaskBoardProps {
  /** 限定到某个项目（项目详情页的任务页签用） */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659 · #673）——
   * 项目详情页把它顺着 props 传下来 ⇒ 新增任务弹窗里「所属项目」显示它。
   *
   * ⛔ **只用于显示**（「所属项目」那一栏显示项目名，不是裸 id）。
   */
  projectName?: string | null;
  /**
   * 当前是哪个视图（列表 / 看板 / 甘特）。
   *
   * ⚠️ **切换器住在看板的卡片标题行右侧**（issue #282）⇒ 它得知道当前视图。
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
   * - `true` ⇒ **不套白卡**（不要那张 `ProCard`）⇒ 看板直接贴在详情页的
   *   Card body 里 ⇒ **页面的**左右留白 = ProLayout 18 + Card 边框 1 + Card body 12
   *   = **31px**（改之前是 18 + 1 + 24 + 24 = **67px**）。
   * - 不传（独立页 `/pm/task`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
}

/**
 * 任务看板视图。
 *
 * @param props.projectId 限定项目；不传就是全部
 */
export function TaskBoard({
  projectId,
  projectName,
  view,
  onViewChange,
  embedded,
}: TaskBoardProps): React.ReactElement {
  const access = useAccess();

  /*
    **共享的筛选状态**（issue #418）。

    ⚠️ 与列表 / 甘特**共用同一份**条件 ⇒ 切视图条件不丢
    ⇒ 看板上的卡片集合 == 列表里看到的行集合。
  */
  const { filters, filterTasks } = useSharedTaskFilters();

  const { columns, loading, total, truncated, moveTask, taskTitles, reload } =
    useBoardColumns({
      projectId,
      filter: filterTasks,
    });

  /**
   * **新增任务**（issue #673）——
   *
   * ⚠️ 看板以前**没有**写操作入口（不是被隐藏了，是压根没做）⇒
   *    现在接上**与列表 / 甘特同一个** `useCrudTable` + **同一个** `TaskModalForm`
   *    ⇒ 后端契约只有一份。
   *
   * ⚠️ **必须把自己的刷新回调传进去**（`reload`，重新取数）：
   *    看板**没有 ProTable** ⇒ `useCrudTable` 的默认刷新（刷 ProTable）在这儿是**空转**
   *    ⇒ 不传 ⇒ 新建完**页面纹丝不动**（看着像「没生效」）。
   */
  const crud = useCrudTable<TaskOut, TaskCreateParams | TaskUpdateParams>({
    create: createTask,
    update: updateTask,
    remove: deleteTasks,
    reload,
  });

  /**
   * **新增任务的权限**（issue #673）——
   * 与列表 / 甘特**同一枚权限码** `module_pm_project:pm_task:create`
   * ⇒ 没有时按钮**禁用**（可见但点不了，与列表同口径）。
   */
  const canCreate = access.hasPermission('module_pm_project:pm_task:create');

  /**
   * 项目 / 里程碑的名字（**侧载**）—— 详情抽屉里要显示「所属项目 / 所属里程碑」。
   *
   * ⚠️ 与列表视图**同一口径**（那边也是 `useProjectNames`）
   *    ⇒ 同一个抽屉在两个视图里显示的东西**一致**。
   */
  const { projectNames, milestoneNames, projectOptions, loading: optionsLoading } =
    useProjectNames();

  /**
   * **同款工具栏**（issue #418）：搜索框 + 筛选面板 ——
   * 与列表**同一个** `TaskToolbar` 组件 + **同一份**筛选状态。
   *
   * ⚠️ 看板以前**没有**搜索与筛选 ⇒ 现在接上（issue 说「接了更好」），
   *    三视图观感一致、筛选口径一致。
   */
  const { options: statusOptions } = useDictOptions('module_pm_task_status');
  const { options: priorityOptions } = useDictOptions('module_pm_priority');
  const { options: typeOptions } = useDictOptions('module_pm_task_type');
  const toolbarProps = useTaskToolbarProps({
    filters,
    statusOptions,
    priorityOptions,
    typeOptions,
    projectOptions,
  });

  /**
   * 看板高度 = 内容区的可用高度（与列表/甘特同一口径）。
   *
   * ⚠️ 以前看板**没有高度概念** ⇒ 列高 = 内容高 ⇒ 卡片少时只有两百多像素，
   *    下面空一大片（issue #9）⇒ 三种视图高度对不上。
   */
  const { ref: boardRef, height: boardHeight } =
    useContentHeight<HTMLDivElement>();

  // 拖拽要 update 权限
  const canDrag = access.hasPermission('module_pm_project:pm_task:update');

  /**
   * **详情入口的权限**（issue #370）。
   *
   * ⚠️ 沿用**已有的** `module_pm_project:pm_task:query`
   *    （详情是**只读**入口 ⇒ 看板本身就要 query）
   *    ⇒ **不新造权限码**。
   */
  const canOpenDetail = access.hasPermission('module_pm_project:pm_task:query');

  /**
   * **详情抽屉的状态**（issue #370）。
   *
   * ⚠️ **只存卡片数据**（`TaskOut`）⇒ 抽屉**打开时不请求** detail 接口
   *    （与列表「详情」同一口径，见 ./TaskDetailDrawer）。
   * ⚠️ `undefined` = 抽屉关着 ⇒ 不用额外的 open 布尔。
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

  /**
   * 正在被拖的卡片 id。
   *
   * 拖起(dragstart)时记下,落下(drop)时取用 —— 拖放是同一次交互里的两个事件,
   * 用 React 状态串起来比读 dataTransfer 更直白。
   */
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const handleDragStart = (
    task: TaskOut,
    event: React.DragEvent<HTMLDivElement>,
  ) => {
    // dataTransfer 要有内容:部分浏览器据此判定「拖起来了」
    event.dataTransfer.setData('text/plain', String(task.id ?? ''));
    event.dataTransfer.effectAllowed = 'move';
    setDraggingId(task.id ?? null);
  };

  // 拖到列外松手也会走这里(收尾,别把状态留在「正在拖」)
  const handleDragEnd = () => setDraggingId(null);

  // 不阻止默认行为,浏览器就不会派发 drop 事件
  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (
    status: BoardStatus,
    event: React.DragEvent<HTMLDivElement>,
  ) => {
    event.preventDefault();
    const taskId = draggingId;
    setDraggingId(null);
    if (taskId == null) return;
    // 写失败由 moveTask 自己回滚,这里不用管
    void moveTask(taskId, status);
  };

  /**
   * 看板的**内容**（两种外皮共用一份 ⇒ 内容只有一处，不会走偏）。
   */
  const body = (
    <>
      {truncated ? (
        <Alert
          type="info"
          showIcon
          title={`看板只拉了前 100 个任务(共 ${total} 个),其余请到「任务管理」页查看`}
          description="已取消(cancelled)的任务不进看板 —— 看板上的卡片会比拉到的条数更少。"
        />
      ) : null}
      {/*
        ⚠️ **同款搜索 + 筛选面板**（issue #418）——
        与列表**同一个** `TaskToolbar` 组件、**同一份**筛选状态
        ⇒ 看板上的卡片集合 == 列表里看到的行集合。

        ⚠️ 放在**载入指示外面** ⇒ 载入期间也能搜（不能“等数据到了才能用搜索”）。
      */}
      <div className="flex flex-wrap items-center gap-3">
        <TaskToolbar {...toolbarProps} />
        {/*
          ⭐ **「新增」按钮**（issue #673）—— 与列表 / 甘特**同一位置**
          （工具栏行的**最右**）· **同一个** `TaskModalForm`（后端契约只有一份）。

          ⚠️ **没有 create 权限时按钮是禁用的**（可见但点不了）
          —— 与列表 / 甘特**同一口径**（⛔ 不是隐藏按钮）。
        */}
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={!canCreate}
          onClick={crud.openCreate}
          className="ml-auto"
          data-testid="task-board-create"
        >
          新增
        </Button>
      </div>
      {loading ? (
        <div className="flex justify-center py-10">
          <Spin />
        </div>
      ) : (
        <Row gutter={[16, 16]} className="min-h-0 flex-1">
          {columns.map((column) => (
            /*
              ⚠️ **`h-full`**（issue #306）：
              列的高度得**由行决定**，不能由**卡片内容**决定 ——
              否则某一列卡片一多，列就长高 ⇒ 把卡片撑破 ⇒ **整页多一条滚动条**。
              ⚠️ `h-full` = `height: 100%` ⇒ 相对**行**的高度（行的高度是确定的：
              卡片高度写死 ⇒ body 吃掉剩下的 ⇒ 行拿到确定的 `flex-1` 高度）。
            */
            <Col
              key={column.status}
              xs={24}
              sm={12}
              lg={8}
              xl={4}
              className="h-full"
            >
              <div
                data-column={column.status}
                onDragOver={handleDragOver}
                onDrop={(event) => handleDrop(column.status, event)}
                className="flex h-full flex-col gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-2"
              >
                <div
                  data-column-head={column.status}
                  className="flex items-center justify-between px-1 font-medium"
                >
                  <span>{column.title}</span>
                  <span className="text-sm text-neutral-500">
                    {column.tasks.length}
                  </span>
                </div>
                {/* ⚠️ **卡片区自己滚**：列高固定 ⇒ 卡片多了就在列内滚，
                    不把整页撑高（页面本身不滚，滚动条在列里）。 */}
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                  {column.tasks.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="暂无任务"
                    />
                  ) : (
                    column.tasks.map((task) => (
                      <TaskCard
                        key={String(task.id ?? task.title ?? '')}
                        task={task}
                        draggable={canDrag}
                        dragging={draggingId === task.id}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        // ⚠️ **没权限就不给回调** ⇒ 点卡片什么也不会发生
                        onOpenDetail={canOpenDetail ? openDetail : undefined}
                      />
                    ))
                  )}
                </div>
              </div>
            </Col>
          ))}
        </Row>
      )}
    </>
  );

  /**
   * 内容区的样式（两种外皮共用）。
   *
   * ⚠️ **body 吃掉外层剩下的高度**（外层高度写死 ⇒ body 必须自己撑满）：
   * - `flex: 1` ⇒ body 占满「外层高度 − 标题行高度」；
   * - `minHeight: 0` ⇒ 允许 body **缩到比内容小**（否则列区会把外层撑破，
   *   页面就会多出一条外层滚动条）。
   * - `display: flex` + `flexDirection: column` ⇒ 看板列区（`flex-1`）
   *   能像以前那样「吃满剩余高度、自己在列内滚」。
   *
   * ⚠️ **`overflow: auto`**（issue #306）：
   *   列多/卡片多时列区会**比 body 高** ⇒ 不给滚动容器就会把
   *   外层撑破 ⇒ **整页多出一条滚动条**（人 2026-12-05 反馈的同类问题）。
   *   ⇒ 让溢出**留在里面滚**，页面自己不滚。
   */
  /*
    ⚠️ **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）：
    详情页里**三个视图都不套白卡**（列表 `cardProps={false}` + 看板/甘特去掉
    `ProCard`）⇒ 三个视图**一致** ⇒ 看着像「内嵌页面」，而不是「卡片里套卡片」。

    ⇒ 这里不用 `ProCard` ⇒ 标题与切换器**自己一行**（放在最上面，靠左标题、
      靠右切换器）⇒ 与列表视图的「标题在工具栏行靠左、切换器在最右」同一口径。

    ⚠️ **独立页（`/pm/task`）不传 `embedded`** ⇒ 保持现状（仍有白卡）。
  */

  /**
   * **详情抽屉**（issue #370）—— 与列表「详情」**同一个组件** ⇒ 内容一致。
   *
   * ⚠️ **没 `…:query` 权限 ⇒ 连抽屉都不渲染**（「缺一不渲染」口径）。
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

  /**
   * **新增任务弹窗**（issue #673）—— 与列表 / 甘特**同一个** `TaskModalForm`
   * ⇒ 后端契约只有一份（不许新造表单）。
   *
   * ⚠️ **当前项目**（issue #365）：项目详情页的页签里预填、独立页不预填。
   * ⚠️ **当前项目名**（issue #659）：项目详情页签里「所属项目」显示它。
   */
  const modalForm = (
    <TaskModalForm
      open={crud.modalOpen}
      record={crud.editing}
      onOpenChange={crud.closeModal}
      onSubmit={crud.handleSubmit}
      projectOptions={projectOptions}
      optionsLoading={optionsLoading}
      projectId={projectId}
      projectName={projectName}
    />
  );

  if (embedded) {
    return (
      <>
        <div
          ref={boardRef}
          data-testid="task-view-container"
          style={{ height: boardHeight }}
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
            <span
              data-testid="task-view-title"
              className="text-base font-semibold"
            >
              任务管理
            </span>
            <span style={SWITCHER_RIGHT_GAP_STYLE}>
              <TaskViewSwitcher value={view} onChange={onViewChange} />
            </span>
          </div>
          <div style={BODY_STYLE}>{body}</div>
        </div>
        {detailDrawer}
        {modalForm}
      </>
    );
  }

  return (
    <>
      <ProCard
        /*
          ⚠️ **白底与标题都来自 `ProCard`**（issue #277）——
          列表视图的白底是 **ProTable 内部那个 `ProCard`**
          ⇒ ⇒ 看板用**同一个组件**包一层 ⇒ 圆角 / 内边距 / 底色**完全同款**
          ⇒ ⇒ **不手写 `bg-white` / `rounded` 去「模仿」白底**（那是长得像，不是同款）。

          ⚠️ **`variant="borderless"`**：列表视图那张卡也是 borderless
          （ProTable 的 `cardBordered` 没设 ⇒ `variant` 走 borderless 分支）
          ⇒ ⇒ 两边**边框一致**（都没有边框，只有白底 + 圆角）。

          ⚠️ **标题走 `ProCard` 的 `title`**（issue #277 的决策点 ①）：
          标题与白底**同一个组件提供** ⇒ 一处来源 ⇒ 三个视图都有「任务管理」。
        */
        ref={boardRef}
        variant="borderless"
        data-testid="task-view-card"
        title={<span data-testid="task-view-title">任务管理</span>}
        /*
          ⚠️ **视图切换器在卡片的标题行右侧**（issue #282）：
          切换器从工作台挪下来后，**每个视图都得有一个**
          ⇒ 看板/甘特不过 ProTable ⇒ 没有工具栏行 ⇒ 落在 `ProCard` 的
          **`extra`**（= 标题行右侧 ⇒ 同一行、靠右）
          ⇒ 否则切到看板/甘特就**回不来**了。

          ⚠️ `ProCard` **原生支持 `extra`**（`card/typing.d.ts` 的 `extra?: React.ReactNode`）
          ⇒ 不用自己画一行。
        */
        extra={
          <span style={SWITCHER_RIGHT_GAP_STYLE}>
            <TaskViewSwitcher value={view} onChange={onViewChange} />
          </span>
        }
        style={{ height: boardHeight }}
        styles={{ body: BODY_STYLE }}
      >
        {body}
      </ProCard>
      {detailDrawer}
      {modalForm}
    </>
  );
}
