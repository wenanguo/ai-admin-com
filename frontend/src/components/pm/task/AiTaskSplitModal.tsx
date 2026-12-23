/**
 * **AI 拆任务弹窗**（issue #522）。
 *
 * ## 做什么
 *
 * 在**任务详情抽屉**里点「AI 拆任务」⇒ 输入一句话 + 当前项目上下文
 * ⇒ 打 `POST /ai-api/chat/structured`（`schema: 'tasks'`，issue #521 定的契约）
 * ⇒ 把模型拆出来的 `tasks[]` 渲染成**可编辑、可勾选**的草稿行
 * ⇒ 只把**勾选的**行用**现有** `createTask` 建出来（⛔ 不新增任何后端端点）。
 *
 * ## 浏览器永远不直连后端端口
 *
 * 与 `/ai` 聊天页同一条口径：打**相对路径** `/ai-api/chat/structured`
 * （dev 代理把 `/ai-api/` 改写成 `/`）⇒ 前端源码里不出现后端端口。
 *
 * ## ⭐ 字典码必须映射成**真实字典值**
 *
 * 模型返回的是英文名（`type: 'feature'` · `priority: 'low' | 'medium' | 'high'`），
 * 而后端 `type_code` / `priority_code` 要的是字典 `module_pm_task_type` /
 * `module_pm_priority` 的**线上码**（如 `feature` / `P3`）⇒ 提交前一律映射
 * （见 `mapTypeCode` / `mapPriorityCode`）⇒ 只认字典里真有的值。
 *
 * ## ⭐ `assignee_hint` 绝不直接当 `assignee_id`
 *
 * 模型给的是**名字**（「张三」）⇒ 只能拿它去 `listUsers` 的结果里**匹配真实用户**
 * ⇒ 匹配不到就**留空**（`null`）⇒ ⛔ 绝不把 hint 或数字字符串当 id 塞给后端。
 *
 * ## ⭐ 失败不建半截
 *
 * 「采纳并创建」是**唯一**会调 `createTask` 的地方 ⇒ 模型不可用 / 返回的
 * `tasks` 不合规 / 空输入 ⇒ 一条任务都不会被创建（单测钉着）。
 * 创建前还会先把**所有勾选行**校验一遍（标题非空、拿得到当前登录用户）
 * ⇒ 有任何一条不合规 ⇒ 一条都不发。
 *
 * ## 布局口径
 *
 * - 入口只是**按钮**（⛔ 不做 Cmd+K 之类快捷键）；
 * - 每行：勾选框 + 标题 + 描述 + 类型 + 优先级 + 预估工时 + 标签 + 负责人 + 依赖提示；
 * - 依赖（`dependencies`）后端没有现成端点 ⇒ **只展示、不提交**（不另造端点）。
 */
import { useModel } from '@umijs/max';
import {
  Alert,
  Button,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  Tag,
  message,
} from 'antd';
import type React from 'react';
import { useMemo, useState } from 'react';
import {
  type DictOption,
  useDictOptions,
} from '@/components/pm/useDictOptions';
import type { TaskCreateParams } from '@/services/api/pm/task';
import { createTask } from '@/services/api/pm/task';
import { listUsers } from '@/services/api/system/user';
import type { UserOut } from '@/services/api/system/types';

/** 结构化输出接口 —— **相对路径** ⇒ 只能经 dev 代理出去（⛔ 不直连后端端口）。 */
const STRUCTURED_ENDPOINT = '/ai-api/chat/structured';

/** `tasks` 结构化输出的 schema id（唯一出处 `ai/src/schemas/tasks.mjs`）。 */
const TASKS_SCHEMA_ID = 'tasks';

/** 新增任务的默认状态码（与 `TaskModalForm` 同一口径：字典 `module_pm_task_status` 的「待办」）。 */
const DEFAULT_STATUS_CODE = 'todo';

/** 字典没加载出来时的兜底类型码（与 `TaskModalForm` 的 `DEFAULT_TYPE_CODE` 一致）。 */
const FALLBACK_TYPE_CODE = 'feature';

/** AI 优先级英文名 → 优先尝试的字典线上码（`module_pm_priority`：P0–P3）。 */
const PRIORITY_CANDIDATES: Record<string, string[]> = {
  low: ['P3', 'P2', 'P1', 'P0'],
  medium: ['P2', 'P1', 'P3', 'P0'],
  high: ['P1', 'P0', 'P2', 'P3'],
};

/** 未知优先级（模型没给 / 给了别的）⇒ 按「低」处理（与新增默认值一致）。 */
const DEFAULT_PRIORITY_CANDIDATES = ['P3', 'P2', 'P1', 'P0'];

/** 类型英文名 → 优先尝试的字典线上码（`module_pm_task_type`）。 */
const TYPE_CANDIDATES: Record<string, string[]> = {
  feature: ['feature'],
  bug: ['bug'],
  ops: ['ops'],
  research: ['research', 'spike'],
  spike: ['spike', 'research'],
};

/** 模型返回的一条任务（只校验、不信任）。 */
export interface AiTaskDraftItem {
  title: string;
  description?: string;
  type?: string;
  priority?: string;
  estimate_hours?: number | null;
  labels?: string[];
  assignee_hint?: string | null;
  dependencies?: string[];
}

/** 一行可编辑的草稿（弹窗里的状态）。 */
export interface EditableTaskRow {
  /** 行 key（React key / 测试定位）。 */
  key: string;
  /** 是否勾选（默认勾选；只有勾选的会建任务）。 */
  selected: boolean;
  title: string;
  description: string;
  /** 模型给的英文类型名（**未映射**）。 */
  aiType?: string;
  /** 模型给的英文优先级名（**未映射**）。 */
  aiPriority?: string;
  /** 用户在行内**手改过**的类型线上码（undefined ⇒ 跟随 AI 映射）。 */
  typeCode?: string;
  /** 用户在行内**手改过**的优先级线上码（undefined ⇒ 跟随 AI 映射）。 */
  priorityCode?: string;
  estimate_hours: number | null;
  labels: string[];
  /** 模型给的负责人**名字**（只做匹配线索，⛔ 永不直接当 id）。 */
  assignee_hint: string | null;
  /** 匹配到的真实用户 id（匹配不到 ⇒ null）。 */
  assignee_id: number | null;
  /** 依赖提示（只展示，不提交 —— 后端没有现成字段/端点）。 */
  dependencies: string[];
}

/** 建任务时用到的上下文。 */
export interface TaskSplitContext {
  projectId: number;
  parentId?: number | null;
  reporterId: number;
  typeOptions: DictOption[];
  priorityOptions: DictOption[];
  statusOptions: DictOption[];
}

/* -------------------------------------------------------------------------- */
/* 纯函数：映射 / 匹配 / 组装（单测直接钉这几个）                                */
/* -------------------------------------------------------------------------- */

/**
 * 把 AI 给的类型英文名映射成**字典里真有的**线上码。
 *
 * 1. 英文名本身就在字典里 ⇒ 直接用（`feature` 等）；
 * 2. 否则按别名候选找一个字典里有的；
 * 3. 都没有 ⇒ 字典里有 `feature` 就用它，否则用第一个选项，字典为空时退回 `feature`。
 */
export function mapTypeCode(
  aiType: string | undefined,
  options: DictOption[],
): string {
  const normalized = (aiType ?? '').trim().toLowerCase();
  const values = options.map((option) => option.value);
  const valueSet = new Set(values);
  if (normalized && valueSet.has(normalized)) return normalized;
  // 用中文标签当线索（模型偶尔直接给中文）
  if (normalized) {
    const byLabel = options.find(
      (option) => option.label.trim().toLowerCase() === normalized,
    );
    if (byLabel) return byLabel.value;
  }
  for (const candidate of TYPE_CANDIDATES[normalized] ?? []) {
    if (valueSet.has(candidate)) return candidate;
  }
  if (valueSet.has(FALLBACK_TYPE_CODE)) return FALLBACK_TYPE_CODE;
  return values[0] ?? FALLBACK_TYPE_CODE;
}

/**
 * 把 AI 给的优先级英文名（`low/medium/high`）映射成**字典里真有的**线上码（P0–P3）。
 *
 * 字典里可能缺某一档（比如没有 P2）⇒ 按候选顺序取第一个字典里有的
 * ⇒ 保证提交的永远是**真实字典值**（⛔ 不提交 `high` 这种英文名）。
 */
export function mapPriorityCode(
  aiPriority: string | undefined,
  options: DictOption[],
): string {
  const normalized = (aiPriority ?? '').trim().toLowerCase();
  const values = options.map((option) => option.value);
  const valueSet = new Set(values);
  // 万一模型直接给了线上码（P1 / p1）且字典里有 ⇒ 直接用
  if (normalized) {
    const direct = values.find((value) => value.toLowerCase() === normalized);
    if (direct) return direct;
  }
  const candidates =
    PRIORITY_CANDIDATES[normalized] ?? DEFAULT_PRIORITY_CANDIDATES;
  for (const candidate of candidates) {
    if (valueSet.has(candidate)) return candidate;
  }
  return values[0] ?? candidates[0];
}

/** 状态码：字典里有 `todo` 就用它，否则第一个选项，字典为空时退回 `todo`。 */
export function resolveStatusCode(options: DictOption[]): string {
  const values = options.map((option) => option.value);
  if (values.includes(DEFAULT_STATUS_CODE)) return DEFAULT_STATUS_CODE;
  return values[0] ?? DEFAULT_STATUS_CODE;
}

/**
 * 把 `assignee_hint`（**名字**）匹配成真实用户 id。
 *
 * ⛔ 绝不把 hint 本身（或数字字符串）当 id —— 匹配不到 ⇒ `undefined`（提交时是 null）。
 * 先精确匹配姓名 / 用户名（大小写不敏感）；再退一步「姓名包含 hint」。
 */
export function matchAssigneeId(
  hint: string | null | undefined,
  users: UserOut[],
): number | undefined {
  const needle = (hint ?? '').trim().toLowerCase();
  if (!needle) return undefined;
  const candidates = users.filter((user) => user.id != null);
  const exact = candidates.find((user) => {
    const name = (user.name ?? '').trim().toLowerCase();
    const username = (user.username ?? '').trim().toLowerCase();
    return name === needle || username === needle;
  });
  if (exact?.id != null) return exact.id;
  const partial = candidates.find((user) => {
    const name = (user.name ?? '').trim().toLowerCase();
    return name !== '' && (name.includes(needle) || needle.includes(name));
  });
  return partial?.id ?? undefined;
}

/** 行里当前该显示/提交的类型线上码（手改优先，否则按 AI 值映射）。 */
export function resolveRowTypeCode(
  row: EditableTaskRow,
  options: DictOption[],
): string {
  return row.typeCode ?? mapTypeCode(row.aiType, options);
}

/** 行里当前该显示/提交的优先级线上码（手改优先，否则按 AI 值映射）。 */
export function resolveRowPriorityCode(
  row: EditableTaskRow,
  options: DictOption[],
): string {
  return row.priorityCode ?? mapPriorityCode(row.aiPriority, options);
}

/**
 * 勾选的草稿行 → `createTask` 的入参列表（⛔ 只挑 `selected` 的行）。
 *
 * 必填集与 `TaskModalForm.toCreatePayload` 完全一致：
 * `project_id / title / type_code / status_code / priority_code`
 * + 库里 NOT NULL 的三列（`reporter_id` / `sort_order` / `created_via_code`）。
 */
export function buildSelectedPayloads(
  rows: EditableTaskRow[],
  context: TaskSplitContext,
): TaskCreateParams[] {
  const statusCode = resolveStatusCode(context.statusOptions);
  return rows.reduce<TaskCreateParams[]>((payloads, row) => {
    if (!row.selected) return payloads;
    const labels = row.labels.filter((label) => label.trim() !== '');
    payloads.push({
      project_id: context.projectId,
      parent_id: context.parentId ?? null,
      title: row.title.trim(),
      description: row.description.trim() || null,
      type_code: resolveRowTypeCode(row, context.typeOptions),
      status_code: statusCode,
      priority_code: resolveRowPriorityCode(row, context.priorityOptions),
      estimate_hours: row.estimate_hours ?? null,
      labels: labels.length > 0 ? JSON.stringify(labels) : null,
      // ⭐ 只认匹配到的真实用户 id；assignee_hint 本身永远不进这个字段
      assignee_id: row.assignee_id ?? null,
      reporter_id: context.reporterId,
      sort_order: 0,
      created_via_code: 'manual',
    } satisfies TaskCreateParams);
    return payloads;
  }, []);
}

/**
 * 校验结构化输出的 `tasks` 数组（schema 不合规 ⇒ 抛错 ⇒ 一条都不建）。
 */
export function parseAiTasks(data: unknown): AiTaskDraftItem[] {
  const tasks = (data as { tasks?: unknown } | null | undefined)?.tasks;
  if (!Array.isArray(tasks)) {
    throw new Error('AI 返回格式不合规（缺少 tasks 数组）');
  }
  return tasks.map((raw, index) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error(`AI 返回的第 ${index + 1} 条任务格式不合规`);
    }
    const item = raw as Record<string, unknown>;
    if (typeof item.title !== 'string' || item.title.trim() === '') {
      throw new Error(`AI 返回的第 ${index + 1} 条任务缺少标题`);
    }
    if (
      item.estimate_hours != null &&
      typeof item.estimate_hours !== 'number'
    ) {
      throw new Error(`AI 返回的第 ${index + 1} 条任务的预估工时不是数字`);
    }
    if (item.labels != null && !Array.isArray(item.labels)) {
      throw new Error(`AI 返回的第 ${index + 1} 条任务的标签不是数组`);
    }
    if (
      item.dependencies != null &&
      !Array.isArray(item.dependencies)
    ) {
      throw new Error(`AI 返回的第 ${index + 1} 条任务的依赖不是数组`);
    }
    return {
      title: item.title.trim(),
      description:
        typeof item.description === 'string' ? item.description : '',
      type: typeof item.type === 'string' ? item.type : undefined,
      priority:
        typeof item.priority === 'string' ? item.priority : undefined,
      estimate_hours:
        typeof item.estimate_hours === 'number'
          ? item.estimate_hours
          : null,
      labels: Array.isArray(item.labels)
        ? item.labels.filter(
            (label): label is string => typeof label === 'string',
          )
        : [],
      assignee_hint:
        typeof item.assignee_hint === 'string' ? item.assignee_hint : null,
      dependencies: Array.isArray(item.dependencies)
        ? item.dependencies.filter(
            (dep): dep is string => typeof dep === 'string',
          )
        : [],
    };
  });
}

/** 把用户输入 + 当前项目上下文拼成给模型的 `message`。 */
export function buildContextMessage(
  input: string,
  context: {
    projectId: number;
    parentId?: number | null;
    parentTitle?: string | null;
    userName?: string | null;
    roleNames?: string[];
  },
): string {
  const parent =
    context.parentId != null
      ? `#${context.parentId}${context.parentTitle ? `（${context.parentTitle}）` : ''}`
      : '无';
  const roles =
    context.roleNames && context.roleNames.length > 0
      ? context.roleNames.join('、')
      : '未知';
  const user = context.userName
    ? `${context.userName}（角色：${roles}）`
    : `角色：${roles}`;
  return [
    input.trim(),
    '',
    '【当前项目上下文】',
    `project_id: ${context.projectId}`,
    `现有父任务: ${parent}`,
    `当前用户: ${user}`,
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* 组件                                                                        */
/* -------------------------------------------------------------------------- */

/** 弹窗 props。 */
export interface AiTaskSplitModalProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭弹窗 */
  onClose: () => void;
  /** 当前项目 id（建任务的 `project_id` 必填） */
  projectId?: number | null;
  /** 当前任务（拆出来的任务挂它下面） */
  parentId?: number | null;
  /** 当前任务标题（只作为给模型的上下文） */
  parentTitle?: string | null;
  /** 创建成功回调（条数） */
  onCreated?: (count: number) => void;
}

/** 结构化接口的响应体（只关心这几个字段）。 */
type StructuredPayload = {
  ok?: boolean;
  data?: unknown;
  error?: string;
};

/** 请求 AI 拆任务（相对路径 ⇒ 走 dev 代理）。 */
async function requestStructuredTasks(
  message: string,
): Promise<AiTaskDraftItem[]> {
  const response = await fetch(STRUCTURED_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, schema: TASKS_SCHEMA_ID }),
  });

  const raw = await response.text();
  let payload: StructuredPayload = {};
  let parsed = true;
  try {
    payload = raw ? (JSON.parse(raw) as StructuredPayload) : {};
  } catch {
    payload = {};
    parsed = false;
  }
  if (!parsed) {
    // 生产 SPA fallback 会返回 index.html（200）⇒ 干净提示，不抛解析错误
    throw new Error('AI 服务未就绪或返回的不是 JSON');
  }
  if (!response.ok || payload.ok !== true) {
    const reason = payload.error || `HTTP ${response.status}`;
    throw new Error(`AI 拆任务失败：${reason}`);
  }
  return parseAiTasks(payload.data);
}

/** 拉用户列表（匹配 `assignee_hint` 用）；失败 ⇒ 空列表（不阻塞拆任务）。 */
async function loadUsersSafely(): Promise<UserOut[]> {
  try {
    const res = await listUsers({ page_no: 1, page_size: 100 });
    return res?.data?.items ?? [];
  } catch {
    return [];
  }
}

/**
 * AI 拆任务弹窗。
 *
 * ⚠️ **`open=false` 时直接返回 null** ⇒ 内部的 `useModel` / 字典请求都不会跑
 * ⇒ 挂在只读的 `TaskDetailDrawer` 里时，抽屉自带的测试（不 mock 这些）不受影响。
 */
export function AiTaskSplitModal(
  props: AiTaskSplitModalProps,
): React.ReactElement | null {
  if (!props.open) return null;
  return <AiTaskSplitModalInner {...props} />;
}

/** 弹窗本体（只在打开时挂载）。 */
function AiTaskSplitModalInner({
  onClose,
  projectId,
  parentId,
  parentTitle,
  onCreated,
}: AiTaskSplitModalProps): React.ReactElement {
  const { initialState } = useModel('@@initialState');
  const currentUser = initialState?.currentUser;
  const reporterId = currentUser?.id ?? null;
  const roleNames = useMemo(
    () =>
      (currentUser?.roles ?? [])
        .map((role) => role?.name ?? '')
        .filter((name): name is string => name !== ''),
    [currentUser],
  );

  const { options: typeOptions, loading: typeLoading } =
    useDictOptions('module_pm_task_type');
  const { options: priorityOptions, loading: priorityLoading } =
    useDictOptions('module_pm_priority');
  const { options: statusOptions, loading: statusLoading } =
    useDictOptions('module_pm_task_status');

  const [input, setInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [rows, setRows] = useState<EditableTaskRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const dictsLoading = typeLoading || priorityLoading || statusLoading;
  const selectedRows = rows.filter((row) => row.selected);

  /** 改一行草稿。 */
  const patchRow = (key: string, patch: Partial<EditableTaskRow>) => {
    setRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  /** 点「拆解」⇒ 调 AI ⇒ 渲染草稿行（失败 ⇒ 一条都不建）。 */
  const handleAnalyze = async () => {
    const text = input.trim();
    setError(null);
    if (!text) {
      setError('请先输入一句话描述要拆的任务');
      return;
    }
    if (projectId == null) {
      setError('缺少项目信息，无法使用 AI 拆任务');
      return;
    }
    if (analyzing) return;

    setAnalyzing(true);
    setRows([]);
    const messageText = buildContextMessage(text, {
      projectId,
      parentId,
      parentTitle,
      userName: currentUser?.name ?? currentUser?.username ?? null,
      roleNames,
    });

    try {
      // 用户列表与 AI 请求并行；用户列表失败不阻塞（匹配不到就留空）
      const [tasks, users] = await Promise.all([
        requestStructuredTasks(messageText),
        loadUsersSafely(),
      ]);
      setRows(
        tasks.map((task, index) => ({
          key: `row-${index}`,
          selected: true,
          title: task.title,
          description: task.description ?? '',
          aiType: task.type,
          aiPriority: task.priority,
          estimate_hours: task.estimate_hours ?? null,
          labels: task.labels ?? [],
          assignee_hint: task.assignee_hint ?? null,
          assignee_id: matchAssigneeId(task.assignee_hint, users) ?? null,
          dependencies: task.dependencies ?? [],
        })),
      );
    } catch (err) {
      setRows([]);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'AI 拆任务失败（未知错误）',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  /** 点「采纳并创建」⇒ 只建勾选的；任何一条不合规 ⇒ 一条都不发。 */
  const handleAccept = async () => {
    if (creating || analyzing) return;
    setError(null);
    if (projectId == null) {
      setError('缺少项目信息，无法创建任务');
      return;
    }
    if (reporterId == null) {
      setError('拿不到当前登录用户，无法创建任务');
      return;
    }
    if (selectedRows.length === 0) {
      setError('请至少勾选一条要创建的任务');
      return;
    }
    if (selectedRows.some((row) => row.title.trim() === '')) {
      setError('勾选的任务标题不能为空');
      return;
    }

    const payloads = buildSelectedPayloads(rows, {
      projectId,
      parentId,
      reporterId,
      typeOptions,
      priorityOptions,
      statusOptions,
    });

    setCreating(true);
    try {
      // 逐条创建是独立请求 ⇒ 并发发；用 allSettled 如实统计成功条数（有一条失败就提示）
      const results = await Promise.allSettled(
        payloads.map((payload) => createTask(payload)),
      );
      let created = 0;
      let failure: unknown = null;
      for (const result of results) {
        if (result.status === 'fulfilled') {
          created += 1;
        } else if (failure === null) {
          failure = result.reason;
        }
      }
      if (failure !== null) {
        const reason =
          failure instanceof Error && failure.message
            ? failure.message
            : String(failure);
        setError(
          created > 0
            ? `已创建 ${created} 条，后面创建失败：${reason}`
            : `创建任务失败：${reason}`,
        );
        return;
      }
      message.success(`已创建 ${created} 条任务`);
      onCreated?.(created);
      onClose();
    } finally {
      setCreating(false);
    }
  };

  const canAccept =
    !analyzing &&
    !creating &&
    !dictsLoading &&
    rows.length > 0 &&
    selectedRows.length > 0 &&
    reporterId != null;

  return (
    <Modal
      open
      title="AI 拆任务"
      width={960}
      onCancel={onClose}
      destroyOnHidden
      footer={null}
    >
      <div data-testid="ai-task-split-modal">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input.TextArea
            data-testid="ai-task-split-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="用一句话说清楚要做什么，例如：把项目详情页的评论模块改成支持五类目标"
            autoSize={{ minRows: 2, maxRows: 4 }}
            disabled={analyzing || creating}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button
              type="primary"
              data-testid="ai-task-split-analyze"
              loading={analyzing}
              onClick={handleAnalyze}
              disabled={creating}
            >
              拆解
            </Button>
            {parentId != null ? (
              <span style={{ color: '#888', fontSize: 12 }}>
                拆出来的任务会挂在当前任务 #{parentId} 下
              </span>
            ) : null}
          </div>

          {error ? (
            <Alert
              type="error"
              showIcon
              message={error}
              data-testid="ai-task-split-error"
            />
          ) : null}

          {analyzing ? (
            <div
              data-testid="ai-task-split-loading"
              style={{ display: 'flex', gap: 8, alignItems: 'center' }}
            >
              <Spin size="small" />
              <span>正在拆解…</span>
            </div>
          ) : null}

          {rows.length > 0 ? (
            <div
              data-testid="ai-task-split-rows"
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {rows.map((row, index) => {
                const typeCode = resolveRowTypeCode(row, typeOptions);
                const priorityCode = resolveRowPriorityCode(
                  row,
                  priorityOptions,
                );
                return (
                  <div
                    key={row.key}
                    data-testid={`ai-split-row-${index}`}
                    style={{
                      border: '1px solid #f0f0f0',
                      borderRadius: 8,
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Checkbox
                        data-testid={`ai-split-row-${index}-check`}
                        checked={row.selected}
                        onChange={(event) =>
                          patchRow(row.key, { selected: event.target.checked })
                        }
                      />
                      <Input
                        data-testid={`ai-split-row-${index}-title`}
                        value={row.title}
                        onChange={(event) =>
                          patchRow(row.key, { title: event.target.value })
                        }
                        placeholder="任务标题"
                      />
                    </div>
                    <Input.TextArea
                      data-testid={`ai-split-row-${index}-description`}
                      value={row.description}
                      onChange={(event) =>
                        patchRow(row.key, { description: event.target.value })
                      }
                      placeholder="任务描述"
                      autoSize={{ minRows: 1, maxRows: 3 }}
                    />
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Select
                        style={{ width: 130 }}
                        value={typeCode}
                        options={typeOptions.map((option) => ({
                          label: option.label,
                          value: option.value,
                        }))}
                        onChange={(value) =>
                          patchRow(row.key, { typeCode: value })
                        }
                        data-testid={`ai-split-row-${index}-type`}
                      />
                      <Select
                        style={{ width: 130 }}
                        value={priorityCode}
                        options={priorityOptions.map((option) => ({
                          label: option.label,
                          value: option.value,
                        }))}
                        onChange={(value) =>
                          patchRow(row.key, { priorityCode: value })
                        }
                        data-testid={`ai-split-row-${index}-priority`}
                      />
                      <InputNumber
                        style={{ width: 130 }}
                        min={0}
                        value={row.estimate_hours}
                        placeholder="预估工时"
                        data-testid={`ai-split-row-${index}-hours`}
                        onChange={(value) =>
                          patchRow(row.key, {
                            estimate_hours:
                              typeof value === 'number' ? value : null,
                          })
                        }
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {row.labels.map((label) => (
                        <Tag key={label}>{label}</Tag>
                      ))}
                      {row.assignee_hint ? (
                        <Tag color={row.assignee_id != null ? 'blue' : 'default'}>
                          {row.assignee_id != null
                            ? `负责人：${row.assignee_hint}`
                            : `负责人未匹配：${row.assignee_hint}`}
                        </Tag>
                      ) : null}
                      {row.dependencies.length > 0 ? (
                        <Tag>依赖（仅提示）：{row.dependencies.join('、')}</Tag>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
            }}
          >
            <Button
              data-testid="ai-task-split-cancel"
              onClick={onClose}
              disabled={creating}
            >
              取消
            </Button>
            <Button
              type="primary"
              data-testid="ai-task-split-accept"
              loading={creating}
              disabled={!canAccept}
              onClick={handleAccept}
            >
              采纳并创建（{selectedRows.length} 条）
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default AiTaskSplitModal;
