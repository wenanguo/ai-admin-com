/**
 * **AI 风险建议的草稿骨架**（issue #523）—— **风险建议**与**会议纪要里的 risks 段**
 * 共用这一份（⇒ 两件同构的事 ⇒ 共用一套骨架）。
 *
 * ## 它负责三件事
 *
 * 1. **解析**模型给的结果（不合规 ⇒ 抛异常 ⇒ **零落库**）；
 * 2. **映射**分类（英文名/中文名 ⇒ 字典真实值，见 `./riskCategory`）；
 * 3. **组装** `pm_risk/create` 的入参（`score` 按概率 × 影响算好送进去 ——
 *    ⚠️ 后端 `ModulePmRiskCreateSchema.score` 目前必填且列 NOT NULL ⇒ 不传会 422；
 *    PRD §6.5 / INV-08 写的是后端算 ⇒ 两者矛盾已作为范围外发现写进 note）。
 *
 * ## ⭐ 失败不落半截
 *
 * `buildRiskCreateParams` 对**每一行**先校验（标题非空 / 分类能映射 / 概率影响合法 /
 * 拿得到负责人）⇒ 调用方先把**所有勾选行**都过一遍
 * ⇒ ⇒ **任何一行不合规 ⇒ 一条都不建**（单测钉着）。
 */
import type { DictOption } from '@/components/pm/useDictOptions';
import type { RiskCreateParams } from '@/services/api/pm/risk';
import { mapRiskCategory, normalizeScale } from './riskCategory';

/** 模型给的一条风险建议（**只校验、不信任**）。 */
export interface AiRiskSuggestion {
  title: string;
  description: string;
  /** 模型给的分类（**未映射**）。 */
  category: string;
  probability: number;
  impact: number;
  mitigation_plan: string;
}

/** 一行可编辑的风险草稿（弹窗里的状态）。 */
export interface RiskDraftRow {
  /** 行 key（React key / 测试定位）。 */
  key: string;
  /** 是否勾选（默认勾选；只有勾选的会建风险）。 */
  selected: boolean;
  title: string;
  description: string;
  /** 模型给的分类（**未映射**）。 */
  rawCategory: string;
  /** 用户在行内**手选**的字典线上码（undefined ⇒ 跟随 AI 映射）。 */
  categoryCode?: string;
  probability: number;
  impact: number;
  mitigationPlan: string;
}

/** 建风险时用到的上下文。 */
export interface RiskCreateContext {
  /** 所属项目（必填）。 */
  projectId: number;
  /** 风险负责人（后端 NOT NULL ⇒ 拿不到就不许建）。 */
  ownerId: number | null;
  /** 状态码（字典真实值）。 */
  statusCode: string;
  /** 分类字典选项（`module_pm_risk_category`）。 */
  categoryOptions: DictOption[];
}

/**
 * 校验并解析模型给的风险建议。
 *
 * @param data 服务端返回的 `data`。
 * @returns 解析后的建议数组。
 * @throws {Error} 结构不合规（⇒ 调用方**什么都不做**）。
 */
export function parseRiskSuggestions(data: unknown): AiRiskSuggestion[] {
  const suggestions = (data as { suggestions?: unknown } | null | undefined)
    ?.suggestions;
  if (!Array.isArray(suggestions)) {
    throw new Error('AI 返回格式不合规（缺少 suggestions 数组）');
  }
  return suggestions.map((raw, index) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error(`AI 返回的第 ${index + 1} 条风险建议格式不合规`);
    }
    const item = raw as Record<string, unknown>;
    if (typeof item.title !== 'string' || item.title.trim() === '') {
      throw new Error(`AI 返回的第 ${index + 1} 条风险建议缺少标题`);
    }
    if (typeof item.category !== 'string' || item.category.trim() === '') {
      throw new Error(`AI 返回的第 ${index + 1} 条风险建议缺少分类`);
    }
    if (typeof item.probability !== 'number') {
      throw new Error(
        `AI 返回的第 ${index + 1} 条风险建议的概率不是数字`,
      );
    }
    if (typeof item.impact !== 'number') {
      throw new Error(`AI 返回的第 ${index + 1} 条风险建议的影响不是数字`);
    }
    return {
      title: item.title.trim(),
      description:
        typeof item.description === 'string' ? item.description.trim() : '',
      category: item.category.trim(),
      probability: item.probability,
      impact: item.impact,
      mitigation_plan:
        typeof item.mitigation_plan === 'string' ? item.mitigation_plan.trim() : '',
    };
  });
}

/** 模型给的建议 ⇒ 可编辑的草稿行（默认全勾选）。 */
export function toRiskDraftRows(items: AiRiskSuggestion[]): RiskDraftRow[] {
  return items.map((item, index) => ({
    key: `risk-suggest-${index}-${item.title}`,
    selected: true,
    title: item.title,
    description: item.description,
    rawCategory: item.category,
    probability: item.probability,
    impact: item.impact,
    mitigationPlan: item.mitigation_plan,
  }));
}

/**
 * 这一行**当前**该用的分类线上码。
 *
 * @param row 草稿行。
 * @param options 分类字典选项。
 * @returns 字典线上码；映射不到 ⇒ `null`。
 */
export function resolveRowCategoryCode(
  row: RiskDraftRow,
  options: DictOption[],
): string | null {
  return row.categoryCode ?? mapRiskCategory(row.rawCategory, options);
}

/** 一行能不能建风险（不行 ⇒ 给出**可读**的原因）。 */
export type RiskPayloadResult =
  | { ok: true; params: RiskCreateParams }
  | { ok: false; reason: string };

/**
 * 一行草稿 ⇒ `pm_risk/create` 的入参。
 *
 * @param row 草稿行。
 * @param context 上下文（项目 / 负责人 / 状态码 / 分类字典）。
 * @returns 成功 ⇒ 入参；失败 ⇒ 原因（⇒ 调用方整批不建）。
 */
export function buildRiskCreateParams(
  row: RiskDraftRow,
  context: RiskCreateContext,
): RiskPayloadResult {
  const title = row.title.trim();
  if (!title) {
    return { ok: false, reason: '风险标题不能为空' };
  }
  const categoryCode = resolveRowCategoryCode(row, context.categoryOptions);
  if (!categoryCode) {
    return {
      ok: false,
      reason: `分类「${row.rawCategory}」映射不到字典里的真实值`,
    };
  }
  const probability = normalizeScale(row.probability);
  const impact = normalizeScale(row.impact);
  if (probability == null) {
    return { ok: false, reason: '概率必须是 1..5 的整数' };
  }
  if (impact == null) {
    return { ok: false, reason: '影响必须是 1..5 的整数' };
  }
  if (context.ownerId == null) {
    return { ok: false, reason: '拿不到当前登录用户（风险负责人必填）' };
  }
  if (!Number.isInteger(context.projectId) || context.projectId <= 0) {
    return { ok: false, reason: '拿不到项目 id' };
  }

  return {
    ok: true,
    params: {
      project_id: context.projectId,
      title,
      description: row.description.trim() || null,
      category_code: categoryCode,
      probability,
      impact,
      // ⭐ 后端 `pm_risk/create` 的 `score` 目前**必填且 NOT NULL**（实测不传会 422）
      //    ⇒ 前端按 `probability × impact` 算好送进去；PRD §6.5 / INV-08 写的是后端算
      //    ⇒ 对齐问题作为范围外发现写进 note/PR（不在本单改后端仓）
      score: probability * impact,
      status_code: context.statusCode,
      owner_id: context.ownerId,
      mitigation_plan: row.mitigationPlan.trim() || null,
      contingency_plan: null,
      due_date: null,
      trigger_date: null,
      // ⭐ 来源 = AI 建议（PRD §6.5 的 `created_via` 枚举：manual / ai_suggested）
      created_via_code: 'ai_suggested',
      ai_suggestion: {
        source: 'ai_risk_suggestion',
        category: row.rawCategory,
        probability,
        impact,
        mitigation_plan: row.mitigationPlan.trim(),
      },
    },
  };
}

/** 给模型看的**项目上下文**里的一段（风险列表）。 */
export interface RiskContextRisk {
  title?: string | null;
  category_code?: string | null;
  probability?: number | null;
  impact?: number | null;
  status_code?: string | null;
}

/** 给模型看的**项目上下文**里的一段（里程碑）。 */
export interface RiskContextMilestone {
  name?: string | null;
  status_code?: string | null;
  due_date?: string | null;
}

/** 给模型看的**项目上下文**里的一段（任务）。 */
export interface RiskContextTask {
  title?: string | null;
  status_code?: string | null;
  due_date?: string | null;
}

/**
 * 把项目上下文拼成给模型的 `message`。
 *
 * ⚠️ 只带**项目相关**的事实（已有的风险 / 里程碑 / 任务的到期情况）
 * ⇒ ⇒ 模型看得到「现在有什么」，才谈得上「还可能有什么风险」。
 */
export function buildRiskContextMessage(context: {
  projectId: number;
  projectName?: string | null;
  risks: RiskContextRisk[];
  milestones: RiskContextMilestone[];
  tasks: RiskContextTask[];
}): string {
  const lines: string[] = [
    '请基于下面这个项目的现状，给出风险建议（按 schema 输出）。',
    '',
    '【项目】',
    `project_id: ${context.projectId}`,
    `项目名称: ${context.projectName ?? '（未知）'}`,
    '',
    '【已有风险】',
  ];
  if (context.risks.length === 0) {
    lines.push('（暂无）');
  } else {
    for (const risk of context.risks) {
      lines.push(
        `- ${risk.title ?? '（无标题）'}｜分类=${risk.category_code ?? '-'}｜概率=${risk.probability ?? '-'}｜影响=${risk.impact ?? '-'}｜状态=${risk.status_code ?? '-'}`,
      );
    }
  }
  lines.push('', '【里程碑】');
  if (context.milestones.length === 0) {
    lines.push('（暂无）');
  } else {
    for (const milestone of context.milestones) {
      lines.push(
        `- ${milestone.name ?? '（无名称）'}｜状态=${milestone.status_code ?? '-'}｜截止=${milestone.due_date ?? '-'}`,
      );
    }
  }
  lines.push('', '【任务（截止情况）】');
  if (context.tasks.length === 0) {
    lines.push('（暂无）');
  } else {
    for (const task of context.tasks) {
      lines.push(
        `- ${task.title ?? '（无标题）'}｜状态=${task.status_code ?? '-'}｜截止=${task.due_date ?? '-'}`,
      );
    }
  }
  lines.push(
    '',
    '要求：概率与影响都是 1..5 的整数；分类只能取 schedule / scope / quality / resource / compliance。',
  );
  return lines.join('\n');
}
