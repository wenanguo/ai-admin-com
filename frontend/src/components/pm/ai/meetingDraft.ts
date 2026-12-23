/**
 * **会议纪要总结的草稿骨架**（issue #523 · PRD §7.5）。
 *
 * ## 四段
 *
 * `decisions`（决策）· `actions`（行动项）· `risks`（风险）· `questions`（待决问题）
 *
 * ## ⭐ 落库口径
 *
 * - `actions` 段 ⇒ **一键建任务**（**现有** `pm_task/create`）；
 * - `risks` 段 ⇒ **一键建风险**（**现有** `pm_risk/create`，与「风险建议」共用
 *   `./riskDraft` 那套骨架 ⇒ 同构）；
 * - `decisions` / `questions` 段 ⇒ **只展示**（本仓没有落它们的地方）。
 *
 * ## ⭐ 失败不落半截
 *
 * `parseMeetingSummary` 结构不合规 ⇒ 抛异常 ⇒ 调用方**一条任务/风险都不建**。
 */
import type { TaskCreateParams } from '@/services/api/pm/task';
import type { RiskDraftRow } from './riskDraft';

/** 一条文本项（决策 / 待决问题共用）。 */
export interface SummaryTextItem {
  /** 行 key（稳定 ⇒ 不用数组下标当 key）。 */
  key: string;
  text: string;
  owner: string;
  due: string;
}

/** 一条行动项。 */
export interface SummaryActionItem {
  /** 行 key（稳定 ⇒ 不用数组下标当 key）。 */
  key: string;
  text: string;
  owner: string;
  priority: string;
}

/** 一条风险（会议里聊出来的风险 ⇒ 能一键落成风险记录）。 */
export interface SummaryRiskItem {
  text: string;
  /** 模型给的分类（**未映射**）。 */
  category: string;
  probability: number;
  impact: number;
  mitigation_plan: string;
}

/** 模型给的会议总结（**只校验、不信任**）。 */
export interface MeetingSummary {
  decisions: SummaryTextItem[];
  actions: SummaryActionItem[];
  risks: SummaryRiskItem[];
  questions: SummaryTextItem[];
}

/** 新增任务的默认类型码（与 `TaskModalForm` 同一口径：字典 `module_pm_task_type` 的「功能」）。 */
export const DEFAULT_TASK_TYPE_CODE = 'feature';
/** 新增任务的默认状态码（字典 `module_pm_task_status` 的「待办」）。 */
export const DEFAULT_TASK_STATUS_CODE = 'todo';
/** 新增任务的默认优先级码（字典 `module_pm_priority` 的「低」）。 */
export const DEFAULT_TASK_PRIORITY_CODE = 'P3';

/**
 * 校验并解析模型给的会议总结。
 *
 * @param data 服务端返回的 `data`。
 * @returns 四段总结。
 * @throws {Error} 结构不合规（⇒ 调用方**什么都不做**）。
 */
export function parseMeetingSummary(data: unknown): MeetingSummary {
  if (!data || typeof data !== 'object') {
    throw new Error('AI 返回格式不合规（不是一个对象）');
  }
  const raw = data as Record<string, unknown>;

  const readTextItems = (segment: string): SummaryTextItem[] => {
    const list = raw[segment];
    if (!Array.isArray(list)) {
      throw new Error(`AI 返回格式不合规（缺少 ${segment} 数组）`);
    }
    return list.map((entry, index) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`AI 返回的 ${segment} 第 ${index + 1} 条格式不合规`);
      }
      const item = entry as Record<string, unknown>;
      if (typeof item.text !== 'string' || item.text.trim() === '') {
        throw new Error(`AI 返回的 ${segment} 第 ${index + 1} 条缺少内容`);
      }
      return {
        key: `${segment}-${index}`,
        text: item.text.trim(),
        owner: typeof item.owner === 'string' ? item.owner.trim() : '',
        due: typeof item.due === 'string' ? item.due.trim() : '',
      };
    });
  };

  const actionsRaw = raw.actions;
  if (!Array.isArray(actionsRaw)) {
    throw new Error('AI 返回格式不合规（缺少 actions 数组）');
  }
  const actions: SummaryActionItem[] = actionsRaw.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`AI 返回的 actions 第 ${index + 1} 条格式不合规`);
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.text !== 'string' || item.text.trim() === '') {
      throw new Error(`AI 返回的 actions 第 ${index + 1} 条缺少内容`);
    }
    return {
      key: `action-${index}`,
      text: item.text.trim(),
      owner: typeof item.owner === 'string' ? item.owner.trim() : '',
      priority: typeof item.priority === 'string' ? item.priority.trim() : '',
    };
  });

  const risksRaw = raw.risks;
  if (!Array.isArray(risksRaw)) {
    throw new Error('AI 返回格式不合规（缺少 risks 数组）');
  }
  const risks: SummaryRiskItem[] = risksRaw.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`AI 返回的 risks 第 ${index + 1} 条格式不合规`);
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.text !== 'string' || item.text.trim() === '') {
      throw new Error(`AI 返回的 risks 第 ${index + 1} 条缺少内容`);
    }
    if (typeof item.category !== 'string' || item.category.trim() === '') {
      throw new Error(`AI 返回的 risks 第 ${index + 1} 条缺少分类`);
    }
    if (typeof item.probability !== 'number') {
      throw new Error(`AI 返回的 risks 第 ${index + 1} 条的概率不是数字`);
    }
    if (typeof item.impact !== 'number') {
      throw new Error(`AI 返回的 risks 第 ${index + 1} 条的影响不是数字`);
    }
    return {
      text: item.text.trim(),
      category: item.category.trim(),
      probability: item.probability,
      impact: item.impact,
      mitigation_plan:
        typeof item.mitigation_plan === 'string'
          ? item.mitigation_plan.trim()
          : '',
    };
  });

  return {
    decisions: readTextItems('decisions'),
    actions,
    risks,
    questions: readTextItems('questions'),
  };
}

/** 建任务时用到的上下文。 */
export interface TaskCreateContext {
  /** 所属项目（必填）。 */
  projectId: number;
  /** 创建人（后端 NOT NULL ⇒ 拿不到就不许建）。 */
  reporterId: number | null;
  /** 类型码（字典真实值）。 */
  typeCode: string;
  /** 状态码（字典真实值）。 */
  statusCode: string;
  /** 优先级码（字典真实值）。 */
  priorityCode: string;
}

/** 一条行动项能不能建任务（不行 ⇒ 给出**可读**的原因）。 */
export type TaskPayloadResult =
  | { ok: true; params: TaskCreateParams }
  | { ok: false; reason: string };

/**
 * 一条行动项 ⇒ `pm_task/create` 的入参。
 *
 * ⭐ 必填集与 `TaskModalForm.toCreatePayload` 完全一致
 * （`project_id` / `title` / `type_code` / `status_code` / `priority_code`
 * + 库里 NOT NULL 的三列：`reporter_id` / `sort_order` / `created_via_code`）。
 */
export function buildTaskCreateParams(
  action: SummaryActionItem,
  context: TaskCreateContext,
): TaskPayloadResult {
  const title = action.text.trim();
  if (!title) {
    return { ok: false, reason: '任务标题不能为空' };
  }
  if (context.reporterId == null) {
    return { ok: false, reason: '拿不到当前登录用户（任务创建人必填）' };
  }
  if (!Number.isInteger(context.projectId) || context.projectId <= 0) {
    return { ok: false, reason: '拿不到项目 id' };
  }

  const description = [action.owner ? `负责人（会议记录）：${action.owner}` : '']
    .filter(Boolean)
    .join('\n');

  return {
    ok: true,
    params: {
      project_id: context.projectId,
      title,
      description: description || null,
      type_code: context.typeCode,
      status_code: context.statusCode,
      priority_code: context.priorityCode,
      estimate_hours: null,
      assignee_id: null,
      reporter_id: context.reporterId,
      reviewers: null,
      labels: null,
      start_date: null,
      due_date: null,
      actual_start_date: null,
      actual_end_date: null,
      sort_order: 0,
      // ⭐ 与 `TaskModalForm` 同一口径（字典 `module_pm_task_created_via` 的「手动」）
      created_via_code: 'manual',
    },
  };
}

/** 会议里的 risks 段 ⇒ 可编辑的风险草稿行（与「风险建议」共用骨架）。 */
export function toMeetingRiskRows(
  risks: SummaryRiskItem[],
): RiskDraftRow[] {
  return risks.map((risk, index) => ({
    key: `meeting-risk-${index}-${risk.text}`,
    selected: true,
    title: risk.text,
    description: '',
    rawCategory: risk.category,
    probability: risk.probability,
    impact: risk.impact,
    mitigationPlan: risk.mitigation_plan,
  }));
}

/** 把会议内容拼成给模型的 `message`。 */
export function buildMeetingMessage(context: {
  meetingTitle?: string | null;
  meetingTime?: string | null;
  content: string;
}): string {
  return [
    '请把下面这份会议记录整理成结构化的总结（按 schema 输出）。',
    '',
    '【会议】',
    `会议名称: ${context.meetingTitle ?? '（未命名）'}`,
    `会议时间: ${context.meetingTime ?? '（未知）'}`,
    '',
    '【会议记录原文】',
    context.content.trim(),
    '',
    '要求：actions 段写可执行的动作项；risks 段写聊出来的风险（分类只能取 schedule / scope / quality / resource / compliance，概率与影响是 1..5 的整数）；questions 段写还没定的问题。',
  ].join('\n');
}
