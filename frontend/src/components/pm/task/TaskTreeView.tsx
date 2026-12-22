import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { ProCard } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Alert, Button, Checkbox, Empty, Popconfirm, Spin } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import {
  DELETE_CONFIRM_CANCEL_TEXT,
  DELETE_CONFIRM_OK_TEXT,
  deleteBatchConfirmContent,
  deleteBatchConfirmTitle,
} from '@/components/CrudTable/deleteConfirmText';
import { DictTag } from '@/components/pm/DictTag';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { useProjectNames } from '@/components/pm/useProjectNames';
import type { TaskOut } from '@/services/api/pm/task';
import { deleteTasks } from '@/services/api/pm/task';
import {
  buildTaskTree,
  flattenTaskTree,
  TASK_TREE_MAX_DEPTH,
  type TaskTreeRow,
} from './buildTaskTree';
import { TaskToolbar } from './TaskToolbar';
import type { TaskView } from './TaskViewSwitcher';
import { TaskViewSwitcher } from './TaskViewSwitcher';
import { useContentHeight } from './useContentHeight';
import { useSharedTaskFilters } from './useSharedTaskFilters';
import { useTaskDataset } from './useTaskDataset';
import { useTaskToolbarProps } from './useTaskToolbarProps';

/**
 * **任务树视图** —— 第 4 个视图（issue #492 · PRD §6.3 / INV-02）。
 *
 * ## 它是什么
 *
 * 按 `parent_id` 把任务摊成**树**（根 → 子 → 孙），每行一个任务。
 * **只读展示层级**：⛔ **不做拖拽改父子关系**（改层级走任务表单）。
 *
 * ## 与既有三个视图的关系（一条都不许破）
 *
 * 1. **同一份数据**：`useTaskDataset`（react-query 缓存）⇒ 切过来零请求；
 * 2. **同一份过滤**：`useSharedTaskFilters()` 的 `filterTasks`
 *    ⇒ **过滤后的数据再组树** ⇒ 树里看到的行集合 == 列表里看到的行集合；
 * 3. **同一套工具栏**：`TaskToolbar` + `useTaskToolbarProps`（同一个组件、同一份接线）；
 * 4. **同一个切换器**：`TaskViewSwitcher`（四个视图共用一份选项与图标）；
 * 5. **批量删除同样生效**（issue #472 的能力）：勾选行 ⇒ 「批量删除」按钮
 *    ⇒ 二次确认的**文案与列表逐字一致**（共用 `deleteConfirmText.ts`）。
 *
 * ## 三条「不静默」
 *
 * - **层级超过 3 层**（PRD INV-02）⇒ 一条提示（数据**一条不少**，只是缩进到第 3 层）；
 * - **孤儿任务**（父任务不存在）⇒ 一条提示（它们**当根**显示，不是被丢了）；
 * - **父子关系成环** ⇒ 一条提示（环上的任务**当根**显示，不会死循环）。
 */

/** 树的 props */
export interface TaskTreeViewProps {
  /** 限定到某个项目（项目详情页的任务页签用） */
  projectId?: number;
  /**
   * 当前是哪个视图（列表 / 看板 / 甘特 / **树**）。
   *
   * ⚠️ **切换器住在树视图的卡片标题行右侧**（issue #282）⇒ 它得知道当前视图。
   */
  view: TaskView;
  /** 切视图（只改 URL ⇒ 不重新取数） */
  onViewChange(next: TaskView): void;
  /**
   * **嵌在项目详情页的页签里**（issue #336）。
   *
   * - `true` ⇒ **不套白卡**（不要那张 `ProCard`）⇒ 与看板/甘特**同一口径**；
   * - 不传（独立页 `/pm/task`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
}

/** 内容区的样式（两种外皮共用 —— 与看板/甘特同一口径） */
const BODY_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
};

/** 一层的缩进（px） */
const INDENT_PX = 24;

/** 各列的宽度（模块作用域 ⇒ 每次渲染不新建对象） */
const CHECK_COLUMN = { width: 32, flexShrink: 0 } as const;
const TITLE_COLUMN = { flex: 1, minWidth: 0 } as const;
const STATUS_COLUMN = { width: 110, flexShrink: 0 } as const;
const ASSIGNEE_COLUMN = { width: 130, flexShrink: 0 } as const;
const PRIORITY_COLUMN = { width: 100, flexShrink: 0 } as const;
const ESTIMATE_COLUMN = { width: 90, flexShrink: 0 } as const;
const CHILD_COLUMN = { width: 90, flexShrink: 0 } as const;

/** 展开 / 收起按钮的宽度（各行对齐 ⇒ 固定宽度占位） */
const TOGGLE_PX = 24;

/**
 * 任务树视图。
 *
 * @param props.projectId 限定项目；不传就是全部
 */
export function TaskTreeView({
  projectId,
  view,
  onViewChange,
  embedded,
}: TaskTreeViewProps): React.ReactElement {
  const access = useAccess();

  /*
    **共享的筛选状态**（issue #418）—— 与列表 / 看板 / 甘特**同一份**
    ⇒ 切视图条件不丢 ⇒ 树里看到的行集合 == 列表里看到的行集合。
  */
  const { filters, filterTasks } = useSharedTaskFilters();

  /*
    **共享任务数据集** —— 与列表 / 看板 / 甘特是**同一份数据**
    ⇒ 切到树视图不用重新取数。
  */
  const { tasks, loading, reload } = useTaskDataset({ projectId });

  /** 字典与项目候选（工具栏的筛选面板用） */
  const { options: statusOptions } = useDictOptions('module_pm_task_status');
  const { options: priorityOptions } = useDictOptions('module_pm_priority');
  const { options: typeOptions } = useDictOptions('module_pm_task_type');
  const { projectOptions } = useProjectNames();

  /** **同款工具栏**（issue #418）—— 与列表 / 看板 / 甘特**同一个组件** */
  const toolbarProps = useTaskToolbarProps({
    filters,
    statusOptions,
    priorityOptions,
    typeOptions,
    projectOptions,
  });

  /**
   * **过滤后的数据再组树**（issue #418 的口径：过滤只有一处）
   *
   * ⚠️ 顺序不能反：**先过滤、后组树** ⇒ 树里看到的行集合 == 列表里看到的行集合。
   */
  const visibleTasks = useMemo(() => filterTasks(tasks), [filterTasks, tasks]);

  /** 组树（纯函数 —— 孤儿 / 环的处理见 ./buildTaskTree） */
  const tree = useMemo(() => buildTaskTree(visibleTasks), [visibleTasks]);

  /**
   * **展开状态**。
   *
   * - **默认展开第一层**（根节点展开 ⇒ 它的子任务直接看得见）；
   * - 用户手动收起的节点记在 `collapsedKeys` 里
   *   ⇒ 数据变了（重新取数 / 换筛选条件）也不会把它弹开。
   */
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(
    () => new Set(),
  );

  /** 根节点的 key（= 第一层） */
  const rootKeys = useMemo(() => tree.roots.map((node) => node.key), [tree]);

  /** 真正展开着的 key（根默认展开，除非用户手动收起过） */
  const effectiveExpandedKeys = useMemo(() => {
    const set = new Set(expandedKeys);
    for (const key of rootKeys) {
      if (!collapsedKeys.has(key)) set.add(key);
    }
    return set;
  }, [collapsedKeys, expandedKeys, rootKeys]);

  /** 展开 / 收起一个节点 */
  const toggleNode = useCallback(
    (key: string) => {
      const isExpanded = effectiveExpandedKeys.has(key);
      setExpandedKeys((previous) => {
        const next = new Set(previous);
        if (isExpanded) next.delete(key);
        else next.add(key);
        return next;
      });
      setCollapsedKeys((previous) => {
        const next = new Set(previous);
        if (isExpanded) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    [effectiveExpandedKeys],
  );

  /** 摊平成一行行（层级上限 3 层 ⇒ 超出部分缩进显示，不隐藏） */
  const rows = useMemo(
    () => flattenTaskTree(tree, { expandedKeys: effectiveExpandedKeys }),
    [effectiveExpandedKeys, tree],
  );

  /**
   * 有没有任务**真实层级超过 3 层**。
   *
   * ⚠️ 用的是 `tree.deepCount`（**与有没有展开无关**）
   *    ⇒ 那一层收起了，提示**也照样出现**（不静默）。
   */
  const deepCount = tree.deepCount;

  /** 批量删除：勾选中的任务 id */
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  /** 勾选 / 取消勾选一行 */
  const toggleSelected = useCallback((id: number, checked: boolean) => {
    setSelectedIds((previous) =>
      checked
        ? previous.includes(id)
          ? previous
          : [...previous, id]
        : previous.filter((item) => item !== id),
    );
  }, []);

  /** 删除任务要 delete 权限 */
  const canDelete = access.hasPermission('module_pm_project:pm_task:delete');

  /**
   * **批量删除**（issue #472 的能力在树视图里同样生效）
   *
   * ⚠️ **失败不刷新、保留勾选**（与列表同一口径）⇒ 用户改选后可以直接重试；
   * ⚠️ 成功 ⇒ 清空勾选 + 重新取数（数据源变了 ⇒ 树要重画）。
   */
  const handleBatchDelete = useCallback(async () => {
    if (selectedIds.length === 0) return;
    try {
      await deleteTasks(selectedIds);
    } catch {
      // 失败提示由请求层统一弹；这里只消化异常（保留勾选）
      return;
    }
    setSelectedIds([]);
    reload();
  }, [reload, selectedIds]);

  /** 树视图的高度 = 内容区的可用高度（与列表/看板/甘特同一口径，issue #9） */
  const { ref: pageRef, height: pageHeight } =
    useContentHeight<HTMLDivElement>();

  /** 树的**内容**（两种外皮共用一份） */
  const body = (
    <>
      {/* 层级超过 3 层 ⇒ 一条提示（数据一条不少，只是缩进显示） */}
      {deepCount > 0 ? (
        <Alert
          type="info"
          showIcon
          title={`有 ${deepCount} 个任务超过了 ${TASK_TREE_MAX_DEPTH} 层，已折叠显示（缩进到第 ${TASK_TREE_MAX_DEPTH} 层）`}
          data-testid="task-tree-depth-warning"
        />
      ) : null}
      {/* 孤儿任务 ⇒ 一条提示（它们当根显示，不是被丢了） */}
      {tree.orphanCount > 0 ? (
        <Alert
          type="warning"
          showIcon
          title={`有 ${tree.orphanCount} 个任务的父任务不存在，已按根任务显示`}
          data-testid="task-tree-orphan-warning"
        />
      ) : null}
      {/* 父子关系成环 ⇒ 一条提示（环上的任务当根显示，不会死循环） */}
      {tree.hasCycle ? (
        <Alert
          type="warning"
          showIcon
          title="部分任务的父子关系构成了环，已按根任务显示"
          data-testid="task-tree-cycle-warning"
        />
      ) : null}
      {/* 工具栏：搜索 + 筛选（同款面板）+ 批量删除 */}
      <div className="flex flex-wrap items-center gap-3">
        <TaskToolbar {...toolbarProps} />
        {/*
          **批量删除**（issue #472）—— 勾选后才出现；
          ⛔ 没有 `:delete` 权限 ⇒ **整个按钮不渲染**（不是 disabled）。
        */}
        {canDelete && selectedIds.length > 0 ? (
          <Popconfirm
            key="task-tree-batch-delete"
            title={deleteBatchConfirmTitle('任务', selectedIds.length)}
            description={deleteBatchConfirmContent('任务', selectedIds.length)}
            okText={DELETE_CONFIRM_OK_TEXT}
            okButtonProps={{ danger: true }}
            cancelText={DELETE_CONFIRM_CANCEL_TEXT}
            onConfirm={() => {
              void handleBatchDelete();
            }}
          >
            <Button danger data-testid="task-tree-batch-delete">
              批量删除
            </Button>
          </Popconfirm>
        ) : null}
      </div>
      {loading ? (
        <div className="flex justify-center py-10">
          <Spin />
        </div>
      ) : rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有任务" />
      ) : (
        <div data-testid="task-tree">
          {/* 表头（字段口径与列表视图一致） */}
          <div className="flex items-center gap-3 border-b border-gray-200 pb-2 font-semibold">
            <span style={CHECK_COLUMN} />
            <span style={TITLE_COLUMN}>标题</span>
            <span style={STATUS_COLUMN}>状态</span>
            <span style={ASSIGNEE_COLUMN}>负责人</span>
            <span style={PRIORITY_COLUMN}>优先级</span>
            <span style={ESTIMATE_COLUMN}>估时</span>
            <span style={CHILD_COLUMN}>子任务</span>
          </div>
          {rows.map((row) => (
            <TaskTreeRowView
              key={row.key}
              row={row}
              expanded={effectiveExpandedKeys.has(row.key)}
              selected={
                row.node.id != null && selectedIds.includes(row.node.id)
              }
              onToggleSelected={toggleSelected}
              onToggleExpanded={toggleNode}
            />
          ))}
        </div>
      )}
    </>
  );

  /*
    ⚠️ **详情页的页签里不套白卡**（issue #336）—— 与看板 / 甘特**同一口径**
    ⇒ 独立页用 `ProCard`（切换器在它的 `extra` 里），详情页里自己一行。
  */
  if (embedded) {
    return (
      <div
        ref={pageRef}
        data-testid="task-view-container"
        style={{ height: pageHeight }}
        className="flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-3">
          <span
            data-testid="task-view-title"
            className="text-base font-semibold"
          >
            任务管理
          </span>
          <TaskViewSwitcher value={view} onChange={onViewChange} />
        </div>
        <div style={BODY_STYLE}>{body}</div>
      </div>
    );
  }

  return (
    <ProCard
      variant="borderless"
      data-testid="task-view-card"
      title={<span data-testid="task-view-title">任务管理</span>}
      extra={<TaskViewSwitcher value={view} onChange={onViewChange} />}
      style={{ height: pageHeight }}
      styles={{ body: BODY_STYLE }}
    >
      {body}
    </ProCard>
  );
}

/** 一行任务（树里的一个节点） */
function TaskTreeRowView({
  row,
  expanded,
  selected,
  onToggleSelected,
  onToggleExpanded,
}: {
  row: TaskTreeRow;
  /** 这一行是不是展开着（展开图标由父组件按状态传进来） */
  expanded: boolean;
  /** 勾选上了吗 */
  selected: boolean;
  /** 勾选 / 取消勾选 */
  onToggleSelected(id: number, checked: boolean): void;
  /** 展开 / 收起 */
  onToggleExpanded(key: string): void;
}): React.ReactElement {
  const task: TaskOut = row.node.task;
  const taskId = row.node.id;

  return (
    <div
      data-testid="task-tree-row"
      data-task-id={taskId ?? undefined}
      data-level={row.level}
      data-depth={row.depth}
      className="flex items-center gap-3 border-b border-gray-100 py-2"
    >
      {/* 勾选（批量删除用） */}
      <span style={CHECK_COLUMN}>
        {taskId == null ? null : (
          <Checkbox
            checked={selected}
            data-testid="task-tree-checkbox"
            aria-label={`选择任务 ${task.title ?? taskId}`}
            onChange={(event) => {
              onToggleSelected(taskId, event.target.checked);
            }}
          />
        )}
      </span>
      {/*
        **标题列**：缩进 + 展开/收起 + 标题。
        ⚠️ 缩进挂在**标题列**里（不是整行）⇒ 勾选与状态那些列**横向对齐**
        ⇒ 层级只由标题的缩进表达。
        ⚠️ `row.level` 是**渲染层级**（封顶 3 层）⇒ 超过 3 层的照样显示（只是缩进一样）。
      */}
      <span style={TITLE_COLUMN} className="flex min-w-0 items-center gap-1">
        <span
          data-role="task-tree-indent"
          style={{
            width: (row.level - 1) * INDENT_PX,
            flexShrink: 0,
          }}
        />
        {row.hasChildren ? (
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
              onToggleExpanded(row.key);
            }}
          />
        ) : (
          <span style={{ width: TOGGLE_PX, flexShrink: 0 }} />
        )}
        <span className="truncate" data-role="task-tree-title">
          {task.title ?? '-'}
        </span>
      </span>
      {/* 状态（与列表同一口径：字典标签） */}
      <span style={STATUS_COLUMN}>
        <DictTag dictType="module_pm_task_status" value={task.status_code} />
      </span>
      {/* 负责人（与列表同一口径：行里的 assignee_by.name） */}
      <span style={ASSIGNEE_COLUMN} className="truncate">
        {task.assignee_by?.name ?? '-'}
      </span>
      {/* 优先级（与列表同一口径：字典标签） */}
      <span style={PRIORITY_COLUMN}>
        <DictTag dictType="module_pm_priority" value={task.priority_code} />
      </span>
      {/* 估时（与列表同一口径） */}
      <span style={ESTIMATE_COLUMN}>{task.estimate_hours ?? '-'}</span>
      {/* 子任务计数 */}
      <span style={CHILD_COLUMN} data-role="task-tree-child-count">
        {row.childCount}
      </span>
    </div>
  );
}
