import { Alert, Descriptions, Drawer, Tag } from 'antd';
import type React from 'react';
import { DictTag } from '@/components/pm/DictTag';
import type { TaskOut } from '@/services/api/pm/task';

/**
 * **任务详情抽屉（只读）** —— issue #359。
 *
 * ## 数据从哪来：**列表行**（`TaskOut`），**不请求 detail**
 *
 * 人 2026-12-14 拍板（方案「甲」）：抽屉用**列表行里已有的数据**填，
 * **不调** `getTaskDetail`（`/pm_project/pm_task/detail/{id}`）。
 *
 * ⚠️ **为什么不能请求 detail**（`TaskModalForm` 里那条注释是同一个坑）：
 *    详情接口另要一个 `…:detail` 权限 ⇒ **有 `…:update` 没 `…:detail` 的角色**
 *    会打开一个「加载任务详情失败」的废弹窗 ⇒ 编辑弹窗早就改成「用行内数据」。
 *    ⇒ 抽屉走**同一口径**：只用行内数据 ⇒ **不引入新权限码**。
 *
 * ⚠️ **代价**：行内数据是**分页取的那一份快照**，可能不是最新
 *    ⇒ 抽屉顶部**显式标注「数据来自列表快照」**（不静默给旧数据）。
 *
 * ## 为什么是**只读**
 *
 * 它**不是第二个编辑弹窗** ⇒ 里面**一个可编辑控件都没有**
 * （断言见 `TaskDetailDrawer.test.tsx`：「输入框数为 0」）。
 * 要改就去点「编辑」（那个弹窗要 `…:update` 权限）。
 *
 * ## 字段
 *
 * 字段清单**照 `TaskModalForm` 的 15 个字段**（同一个 `TaskOut`），
 * 外加 issue 正文点名的**报告人**与**实际起止**（这两个字段也在同一个
 * `TaskOut` 里，列表里也有一列）⇒ **没有另造字段语义**。
 *
 * ## 徽标复用
 *
 * 类型 / 状态 / 优先级**复用现有的 `DictTag`**（颜色跟字典配置走）
 * ⇒ 不另写一套。
 */
export interface TaskDetailDrawerProps {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉里的数据（**列表行** ⇒ 不请求详情接口） */
  record?: TaskOut;
  /** 关抽屉 */
  onClose: () => void;
  /** 项目 id → 项目名（侧载映射；响应里没有 project_by） */
  projectNames?: Map<number, string>;
  /** 里程碑 id → 里程碑名（侧载映射；响应里没有 milestone_by） */
  milestoneNames?: Map<number, string>;
  /** 任务 id → 任务标题（父任务显示标题用；来自共享数据集） */
  taskTitles?: Map<number, string>;
}

/** 空值占位（与列表列一个口径） */
const DASH = '-';

/** 空值 → 占位符 */
function text(value?: string | number | null): string {
  if (value == null) return DASH;
  const str = String(value);
  return str === '' ? DASH : str;
}

/**
 * 查名字（侧载映射里查得到就用名字，查不到就退成 `#id`）。
 *
 * ⚠️ 侧载有上限（后端 page_size 最大 100 ⇒ 只覆盖最新的 100 条）
 *    ⇒ 查不到名字**不等于**没有这个东西 ⇒ 退成 `#id` 比 `-` 有信息量。
 */
function lookupName(
  names: Map<number, string> | undefined,
  id?: number | null,
): string {
  if (id == null) return DASH;
  return names?.get(id) ?? `#${id}`;
}

/** 日期区间（缺一端就显示 `-`） */
function dateRange(
  start?: string | null,
  end?: string | null,
): string {
  return `${text(start)} ~ ${text(end)}`;
}

/**
 * 评审人：后端存的是**逗号分隔的 id 字符串**（不是数组）
 * ⇒ 这里只做「拆开、去掉空段」这一件事（不查用户表 —— 只读快照里没有那个映射）。
 */
function reviewersText(raw?: string | null): string {
  if (!raw) return DASH;
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return parts.length > 0 ? parts.join('、') : DASH;
}

/**
 * 标签：后端存的是 **JSON 数组字符串**（不是数组）。
 *
 * ⚠️ 解析不出来就**原样显示**（不静默吞掉）—— 标签是用户自己写的，吞了就没了。
 */
function labelTags(raw?: string | null): React.ReactNode {
  if (!raw) return DASH;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === 'string')
    ) {
      if (parsed.length === 0) return DASH;
      return (
        <span data-testid="task-detail-labels">
          {parsed.map((item) => (
            <Tag key={item} color="default">
              {item}
            </Tag>
          ))}
        </span>
      );
    }
  } catch {
    // 不是合法 JSON ⇒ 原样显示
  }
  return raw;
}

/** 字典标签（空值 → 占位符；非空走 `DictTag` ⇒ 颜色跟字典配置走） */
function dictOrDash(
  dictType: string,
  value?: string | null,
): React.ReactNode {
  if (value == null || value === '') return DASH;
  return <DictTag dictType={dictType} value={value} />;
}

/**
 * 任务详情抽屉（只读）。
 *
 * @param props `record` 是**列表行**（不请求详情接口）
 */
export function TaskDetailDrawer({
  open,
  record,
  onClose,
  projectNames,
  milestoneNames,
  taskTitles,
}: TaskDetailDrawerProps): React.ReactElement {
  const row = record;

  const items = [
    { key: 'title', label: '任务标题', children: text(row?.title) },
    {
      key: 'project',
      label: '所属项目',
      children: lookupName(projectNames, row?.project_id),
    },
    {
      key: 'milestone',
      label: '所属里程碑',
      children: lookupName(milestoneNames, row?.milestone_id),
    },
    {
      key: 'parent',
      label: '父任务',
      children: lookupName(taskTitles, row?.parent_id),
    },
    {
      key: 'type',
      label: '类型',
      children: dictOrDash('module_pm_task_type', row?.type_code),
    },
    {
      key: 'status',
      label: '状态',
      children: dictOrDash('module_pm_task_status', row?.status_code),
    },
    {
      key: 'priority',
      label: '优先级',
      children: dictOrDash('module_pm_priority', row?.priority_code),
    },
    {
      key: 'assignee',
      label: '负责人',
      children: row?.assignee_by?.name
        ? text(row.assignee_by.name)
        : row?.assignee_id == null
          ? DASH
          : `#${row.assignee_id}`,
    },
    {
      key: 'reporter',
      label: '报告人',
      children: row?.reporter_by?.name
        ? text(row.reporter_by.name)
        : row?.reporter_id == null
          ? DASH
          : `#${row.reporter_id}`,
    },
    {
      key: 'plan',
      label: '计划起止',
      children: dateRange(row?.start_date, row?.due_date),
    },
    {
      key: 'actual',
      label: '实际起止',
      children: dateRange(row?.actual_start_date, row?.actual_end_date),
    },
    {
      key: 'estimate',
      label: '预估工时',
      children: text(row?.estimate_hours),
    },
    {
      key: 'actualHours',
      label: '实际工时',
      children: text(row?.actual_hours),
    },
    {
      key: 'reviewers',
      label: '评审人',
      children: reviewersText(row?.reviewers),
    },
    {
      key: 'labels',
      label: '标签',
      children: labelTags(row?.labels),
    },
    {
      key: 'blocked',
      label: '阻塞原因',
      children: text(row?.blocked_reason),
    },
    {
      key: 'description',
      label: '任务描述',
      children: row?.description ? (
        <div style={{ whiteSpace: 'pre-wrap' }}>{row.description}</div>
      ) : (
        DASH
      ),
    },
  ];

  return (
    <Drawer
      title="任务详情"
      open={open}
      onClose={onClose}
      width={560}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      destroyOnHidden
    >
      <div data-testid="task-detail-drawer">
        {/*
          ⚠️ **数据来自列表快照**（人 2026-12-14 拍板的代价）：
          抽屉**不请求**详情接口 ⇒ 看到的是列表取数时的那一份 ⇒ 可能不是最新
          ⇒ **显式标注**，不静默给旧数据。
        */}
        <Alert
          type="info"
          showIcon
          message="数据来自列表快照"
          description="抽屉不请求任务详情接口，看到的是列表取数时的那一份数据（可能不是最新）。要改请点「编辑」。"
          style={{ marginBottom: 16 }}
        />
        {/*
          ⚠️ **只读**：这里只有 `Descriptions`（纯展示）⇒ 没有任何可编辑控件
          ⇒ 断言「输入框数为 0」（见 TaskDetailDrawer.test.tsx）。
        */}
        <Descriptions
          size="small"
          column={1}
          items={items}
          data-testid="task-detail-descriptions"
        />
      </div>
    </Drawer>
  );
}

export default TaskDetailDrawer;
