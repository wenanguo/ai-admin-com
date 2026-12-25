import { ReloadOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { Alert, Button, Descriptions, Drawer, Tag } from 'antd';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { DictTag } from '@/components/pm/DictTag';
import { CommentsPanel } from '@/components/pm/comment/CommentsPanel';
import { PM_COMMENT_PERMS } from '@/components/pm/comment/commentPerms';
import type { TaskOut } from '@/services/api/pm/task';
import { getTaskDetail } from '@/services/api/pm/task';
import { AiTaskSplitModal } from './AiTaskSplitModal';

/**
 * **任务详情抽屉（只读）** —— issue #359 · 二轮 #370。
 *
 * ## 数据从哪来：**列表行**（`TaskOut`），**打开时不请求 detail**
 *
 * 人 2026-12-14 拍板（方案「甲」）：抽屉用**列表行里已有的数据**填，
 * **打开时不调** `getTaskDetail`（`/pm_project/pm_task/detail/{id}`）⇒
 * 只有**主动点「刷新」**才请求它（见下面「二轮」）。
 *
 * ⚠️ **代价**：行内数据是**分页取的那一份快照**，可能不是最新
 *    ⇒ ⛔ **issue #580 起，抽屉顶部那条「快照来源」提示框删掉了**
 *      （人 2026-12-24 原话：任务详情弹窗里**不要**那条讲数据来源的文字说明框）
 *    ⇒ 「刷新」按钮与**刷新失败时的错误提示**都**保留**（数据要不要更新，由人自己点）。
 *    ⇒ ⚠️ **其他三个抽屉（里程碑 / 风险 / 项目）的那条提示框不动**（那是 `DetailDrawer.tsx`）。
 *
 * ## 二轮（issue #370）：加一个「刷新」按钮
 *
 * - 按钮**只给**有 `module_pm_project:pm_task:detail` 权限的角色
 *   （**后端 detail 接口要的就是这个码** —— 见 AiAdmin 后端
 *   `app/plugin/module_pm_project/pm_task/controller.py` 的
 *   `AuthPermission(["module_pm_project:pm_task:detail"])`）。
 * - **没权限 ⇒ 按钮根本不渲染**（不是 disabled）⇒ 与 `CrudTable` 的
 *   「缺一不渲染」口径一致 ⇒ **不会出现「点了就报错」**。
 * - 点了 ⇒ 请求 `getTaskDetail(id)` ⇒ 用返回的数据**替换抽屉里那一行**。
 *   ⚠️ **只更新抽屉** ⇒ 列表 / 看板各有自己的数据源，**不刷新它们**。
 * - 失败 ⇒ 抽屉里给一条**错误 `Alert`** ⇒ **其余内容仍可看**
 *   （不把整个抽屉变成错误页）。
 * - 刷新中 ⇒ 按钮 `loading`（防重复点）。
 *
 * ## 为什么是**只读**
 *
 * 它**不是第二个编辑弹窗** ⇒ 里面**一个可编辑控件都没有**
 * （断言见 `TaskDetailDrawer.test.tsx`：「输入框数为 0」）。
 * 要改就去点「编辑」（那个弹窗要 `…:update` 权限）。
 * ⇒ 「刷新」是一个**按钮**，不是输入控件 ⇒ 不破坏「只读」这条性质。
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
  /** 抽屉里的数据（**列表行 / 看板卡片** ⇒ 打开时不请求详情接口） */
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

/**
 * 「刷新」按钮要的权限码。
 *
 * ⚠️ **不是新造的码** —— 后端 detail 接口要的就是它
 *    （AiAdmin 后端 `app/plugin/module_pm_project/pm_task/controller.py`：
 *    `AuthPermission(["module_pm_project:pm_task:detail"])`）。
 * ⇒ 没权限的角色**看不到按钮** ⇒ 抽屉照常能用（列表快照）⇒ 不会「点了就报错」。
 */
const DETAIL_PERMISSION = 'module_pm_project:pm_task:detail';

/**
 * 「AI 拆任务」入口要的权限码（issue #522）。
 *
 * ⚠️ 拆出来的任务最后走**现有** `createTask`（`/pm_project/pm_task/create`）
 *    ⇒ 入口按**创建权限**门控：没有 `…:create` ⇒ 按钮不渲染（不是 disabled）。
 */
const CREATE_PERMISSION = 'module_pm_project:pm_task:create';

/** 抽屉里那次「刷新」的结果（**只更新抽屉**，不刷列表 / 看板） */
interface RefreshState {
  /** 这一份结果对应哪条任务（换一条 ⇒ 结果作废） */
  id: number;
  /** 刷新回来的最新数据（失败时没有） */
  data?: TaskOut;
  /** 失败原因（成功时没有） */
  error?: string;
}

/** 空值占位（与列表列一个口径） */
const DASH = '-';

/**
 * ⭐ **详情区的列数**（issue #599）——
 * 人 2026-12-24 原话：「显示任务详情的部分只有一列，请优化这个界面，
 * 把任务详情做成两列或者三列展示，比如类型，优先级这种比较小的字段可以展示一行三列，
 * 任务描述这种比较长的，展示一行一列」
 *
 * ⇒ 宽屏 **3 列** · 中屏 2 列 · 窄屏 1 列（**响应式** ⇒ 抽屉拉窄时不会挤成一团）。
 */
const DETAIL_COLUMNS = { xs: 1, sm: 2, md: 3 } as const;

/**
 * ⭐ **长字段独占一行**（issue #599）——`span` 按断点给满整行。
 *
 * ⚠️ 用**响应式对象**（不是一个固定数字）⇒ 窄屏（1 列）时它占 1 列
 * ⇒ 宽屏（3 列）时它占满 3 列 ⇒ ⇒ **任何断点下都是整行**。
 */
const FULL_ROW_SPAN = { xs: 1, sm: 2, md: 3 } as const;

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
 * @param props `record` 是**列表行 / 看板卡片**（打开时不请求详情接口）
 */
export function TaskDetailDrawer({
  open,
  record,
  onClose,
  projectNames,
  milestoneNames,
  taskTitles,
}: TaskDetailDrawerProps): React.ReactElement {
  const access = useAccess();

  /**
   * 「刷新」按钮**只给**有 `…:detail` 权限的角色。
   *
   * ⚠️ **没权限 ⇒ 按钮不渲染**（不是 disabled）
   *    ⇒ 抽屉其余功能**完全不受影响**（列表快照照常可看）
   *    ⇒ **不会出现「点了就报错」**（本单最重要的安全设计）。
   */
  const canRefresh = access.hasPermission(DETAIL_PERMISSION);

  /** 「AI 拆任务」入口（issue #522）—— 按创建权限门控，没权限 ⇒ 不渲染。 */
  const canCreateTask = access.hasPermission(CREATE_PERMISSION);

  /**
   * ⭐ **能不能看评论**（issue #584）。
   *
   * ⚠️ 以前「评论」是任务列表操作列里的**独立入口** ⇒ 按 `…:query` 门控
   *    ⇒ 现在评论**并进详情抽屉** ⇒ ⇒ 那一层门控搬到这里
   *    ⇒ ⇒ **没有 `…:query` 权限 ⇒ 抽屉里根本不渲染评论那一段**
   *    （不是渲染一个空壳）。
   */
  const canQueryComments = access.hasPermission(PM_COMMENT_PERMS.query);

  /** AI 拆任务弹窗是否打开。 */
  const [splitOpen, setSplitOpen] = useState(false);

  /** 抽屉正在刷的那一条（没有就是没在刷） */
  const [refreshing, setRefreshing] = useState(false);

  /** 上一次「刷新」的结果（**只更新抽屉**，不刷列表 / 看板） */
  const [refreshed, setRefreshed] = useState<RefreshState | undefined>(
    undefined,
  );

  /**
   * 换一条任务（或者关掉再打开）⇒ **丢掉上一条的刷新结果**。
   *
   * ⚠️ 不这样做的话：刷新过 A ⇒ 关掉 ⇒ 再打开 A ⇒ 还会看到 A 那次的
   *    **错误提示** ⇒ **那是上一次交互的结果**，
   *    这一次还没刷新过 ⇒ 不能让用户以为已经刷新过了。
   */
  useEffect(() => {
    setRefreshed(undefined);
  }, [record?.id]);

  /** 这次刷新对应的那条任务的结果（换了一条 ⇒ 结果作废） */
  const refreshState =
    refreshed && refreshed.id === record?.id ? refreshed : undefined;

  /** 抽屉里显示的那一行：刷新过就用最新的，否则用传进来的那一行 */
  const row = refreshState?.data ?? record;

  /**
   * 点「刷新」⇒ 请求 detail 接口 ⇒ 用返回的数据替换抽屉里那一行。
   *
   * ⚠️ **只更新抽屉** ⇒ 列表 / 看板各有自己的数据源，**不刷新它们**
   *    ⇒ 抽屉里那一行**换成最新数据**（顶部那条提示框 issue #580 已删）。
   * ⚠️ **失败不抛** ⇒ 抽屉里给一条错误提示，其余内容**仍可看**
   *    （不把整个抽屉变成错误页）。
   */
  const handleRefresh = useCallback(async () => {
    const id = record?.id;
    if (id == null || refreshing) return;
    setRefreshing(true);
    try {
      const res = await getTaskDetail(id);
      const fresh = res?.data ?? undefined;
      if (!fresh) {
        setRefreshed({ id, error: '后端没有返回任务数据' });
        return;
      }
      setRefreshed({ id, data: fresh });
    } catch (error) {
      setRefreshed({
        id,
        error:
          error instanceof Error && error.message
            ? error.message
            : '刷新失败（未知错误）',
      });
    } finally {
      setRefreshing(false);
    }
  }, [record?.id, refreshing]);

  const items = [
    {
      key: 'title',
      label: '任务标题',
      children: text(row?.title),
      // ⭐ issue #599：**长字段独占一行**（标题 / 描述 / 阻塞原因 / 标签）
      span: FULL_ROW_SPAN,
    },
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
      // ⭐ issue #599：标签可能很长 ⇒ 独占一行
      span: FULL_ROW_SPAN,
    },
    {
      key: 'blocked',
      label: '阻塞原因',
      children: text(row?.blocked_reason),
      // ⭐ issue #599：阻塞原因可能很长 ⇒ 独占一行
      span: FULL_ROW_SPAN,
    },
    {
      key: 'description',
      label: '任务描述',
      children: row?.description ? (
        <div style={{ whiteSpace: 'pre-wrap' }}>{row.description}</div>
      ) : (
        DASH
      ),
      // ⭐ issue #599：描述可能很长 ⇒ 独占一行
      span: FULL_ROW_SPAN,
    },
  ];

  return (
    <Drawer
      title="任务详情"
      open={open}
      onClose={onClose}
      width={760}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      destroyOnHidden
      /*
        ⚠️ **body 不许自己滚**（issue #584）——

        里面的结构是「详情（上）· 评论（中，自己滚）· 输入框（下，固定）」
        ⇒ ⇒ 滚动条**只在评论列表里** ⇒ ⇒ body 必须 `overflow: hidden`
        ⇒ ⇒ 否则会出现**两条**滚动条（body 一条 + 评论列表一条）。
      */
      styles={{ body: { padding: 12, overflow: 'hidden', display: 'flex' } }}
    >
      <div
        data-testid="task-detail-drawer"
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          flex: 1,
        }}
      >
        {/*
          ⚠️ **顶部那条「快照来源」提示框已经删掉**（issue #580）——

          人 2026-12-24 原话：任务详情弹窗里**不要**那条讲数据来源的文字说明框
          ⇒ ⇒ 下面这个 flex 行**只剩两个按钮**（「刷新」/「AI 拆任务」）⇒
            **⛔ 不许再把那条例 info 提示框加回来**（守卫 `task-detail-drawer.static.cjs` ④ 段钉着）。

          ⚠️ **按钮的位置不变**：以前那条 info 提示框 `flex: 1` 把两个按钮顶到了右边
            ⇒ ⇒ 现在用 `justifyContent: 'flex-end'` **保持贴右**（不许突然跳到左边）。
        */}
        <div
          style={{
            marginBottom: 16,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          {/*
            ⚠️ **「刷新」按钮按权限显示**（issue #370）
            ⇒ **没有 `…:detail` 权限的角色看不到它**（不是 disabled）
            ⇒ 抽屉其余功能**完全不受影响**（列表快照照常可看）
            ⇒ **不会出现「点了就报错」**。
          */}
          {canRefresh && record?.id != null ? (
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={refreshing}
              onClick={handleRefresh}
              data-testid="task-detail-refresh"
            >
              刷新
            </Button>
          ) : null}
          {/*
            ⚠️ **「AI 拆任务」入口**（issue #522）：只是一个**按钮**（⛔ 不做快捷键）
            ⇒ 按 `…:create` 权限门控（拆出来的任务用现有 createTask 建）
            ⇒ 没有权限 ⇒ 不渲染（不会「点了就报错」）。
          */}
          {canCreateTask && record?.project_id != null ? (
            <Button
              size="small"
              onClick={() => setSplitOpen(true)}
              data-testid="task-ai-split-button"
            >
              AI 拆任务
            </Button>
          ) : null}
        </div>
        {/*
          ⚠️ **刷新失败 ⇒ 抽屉里给一条错误提示**，**其余内容仍可看**
          （不把整个抽屉变成错误页）⇒ 见验收标准 5。
        */}
        {refreshState?.error ? (
          <Alert
            type="error"
            showIcon
            message="刷新失败"
            description={refreshState.error}
            style={{ marginBottom: 16 }}
            data-testid="task-detail-refresh-error"
          />
        ) : null}
        {/*
          ⚠️ **详情区只读**（issue #584 覆盖了 #359 那条「整个抽屉输入框数为 0」）：
          这里只有 `Descriptions`（纯展示）⇒ **详情区里没有任何可编辑控件**
          ⇒ 断言见 `TaskDetailDrawer.test.tsx`（「详情区输入控件数为 0」）。

          ⭐ **详情区自己可滚**（`maxHeight: 40%` + `overflow: auto`）
          ⇒ ⇒ 详情很长时也能看到全部 ⇒ ⇒ 不会把评论区挤没。
        */}
        <div
          data-testid="task-detail-details"
          style={{
            flex: '0 1 auto',
            maxHeight: '40%',
            overflow: 'auto',
            minHeight: 0,
          }}
        >
          <Descriptions
            size="small"
            column={DETAIL_COLUMNS}
            items={items}
            data-testid="task-detail-descriptions"
          />
        </div>
        {/*
          ⭐ **评论并进抽屉**（issue #584）——

          人 2026-12-24 原话：「任务的评论和详情应该在一个页面」
          ⇒ ⇒ 下面就是**任务评论**（**复用通用 `CommentsPanel` 的内嵌形态**
          ⇒ ⇒ testid 仍是 `task-comments-panel` / `task-comment-item` …）
          ⇒ ⇒ **评论列表自己滚**（`fill`）· **输入框固定在底部**。
          ⛔ **没有 `…:query` 权限 ⇒ 整段不渲染**（不是渲染一个空壳）。
        */}
        {canQueryComments ? (
          <div
            data-testid="task-detail-comments"
            style={{
              flex: '1 1 auto',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              marginTop: 16,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
              评论
            </div>
            <CommentsPanel
              embedded
              fill
              targetTypeCode="task"
              targetId={row?.id ?? null}
              testIdPrefix="task"
            />
          </div>
        ) : null}
        {/*
          ⚠️ 「AI 拆任务」弹窗（issue #522）—— `open=false` 时组件返回 null
          ⇒ 不挂任何 hook / 不发任何请求（抽屉的只读断言不受影响）。
        */}
        <AiTaskSplitModal
          open={splitOpen}
          onClose={() => setSplitOpen(false)}
          projectId={row?.project_id ?? null}
          parentId={row?.id ?? null}
          parentTitle={row?.title ?? null}
        />
      </div>
    </Drawer>
  );
}

export default TaskDetailDrawer;
