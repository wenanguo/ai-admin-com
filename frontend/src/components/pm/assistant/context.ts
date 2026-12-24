/**
 * 项目助理的**取数 + 上下文组装**（issue #524）。
 *
 * ## 它是什么
 *
 * 意图分类（`ai/` 侧）给出 `{intent, need, query}` ⇒
 * 本文件**按意图取数** ⇒ 把取到的数据组装成
 * **「人可读的一段 + 结构化的一段」** ⇒ 喂给 `ai/` 回答 ⇒ 顺带产出**引用清单**。
 *
 * ## ⭐ 三条铁律
 *
 * 1. ⛔ **只用现有的 list 端点**（`pm_task/list` · `pm_milestone/list` · `pm_risk/list`）
 *    ⇒ **前端不新增任何后端 API 路径**；
 * 2. ⭐ **取不到就如实说「查不到」** ⇒ 空列表 / 接口报错 ⇒ 两种都**明说查不到**
 *    ⇒ ⇒ **模型没有可编的素材** ⇒ ⛔ 不许出现编造的项目名 / 任务名；
 * 3. ⭐ **回答带引用** ⇒ `buildCitations` 产出「数据来自哪个项目 / 哪些任务」。
 *
 * ## 纯函数 vs 有网络的部分
 *
 * - `formatAssistantContext` / `intentSummary` / `buildAssistantPrompt` / `buildCitations`
 *   ⇒ **纯函数**（不碰网络）⇒ 单测直接喂假数据；
 * - `fetchAssistantContext` ⇒ **唯一**碰网络的地方（⇒ 单测里 `vi.mock('@umijs/max')`）。
 */
import {
  computeEffortCompletion,
  computeHealth,
  computeMilestoneAchievement,
  computeTaskCompletion,
  currentDateISO,
  daysBetween,
  toDateKey,
} from '@/components/pm/progress/health';
import { listMilestones } from '@/services/api/pm/milestone';
import { getProjectDetail } from '@/services/api/pm/project';
import { listRisks } from '@/services/api/pm/risk';
import type { TaskOut } from '@/services/api/pm/task';
import { listTasks } from '@/services/api/pm/task';

import type { AssistantContext, AssistantIntent, ContextNeed } from './intents';

/** 一次取数最多拿多少条（超出部分在上下文里写明「只取了前 N 条」）。 */
export const CONTEXT_PAGE_SIZE = 200;

/** 「查不到」的统一说法（**上下文与界面共用一个词** ⇒ 人与模型看到的是同一句）。 */
export const NOT_FOUND_TEXT = '查不到';

/**
 * 一条引用（数据来自哪儿）。
 */
export interface Citation {
  /** 对象的种类。 */
  kind: 'project' | 'task' | 'milestone' | 'risk';
  /** 对象的 id（**人能拿它回查**）。 */
  id: number;
  /** 人能读的标题。 */
  label: string;
}

/** 把 0-1 的比率写成百分比文本。 */
function percentText(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** 取名（没有名字时给个占位符 ⇒ 界面与上下文都不出现「null」）。 */
function nameOrFallback(
  value?: string | null,
  fallback = '（未命名）',
): string {
  const text = (value ?? '').trim();
  return text.length > 0 ? text : fallback;
}

/**
 * 按负责人把任务分组（**负载查询 / 负责人查询**共用这一份口径）。
 *
 * @param tasks 任务列表。
 * @returns 分组（按任务数从多到少；同名合并；没有负责人的归到「未分配」）。
 */
function groupTasksByAssignee(
  tasks: TaskOut[],
): { name: string; tasks: TaskOut[] }[] {
  const buckets = new Map<string, TaskOut[]>();
  for (const task of tasks) {
    const name = nameOrFallback(task.assignee_by?.name, '未分配');
    const list = buckets.get(name);
    if (list) {
      list.push(task);
    } else {
      buckets.set(name, [task]);
    }
  }
  return [...buckets.entries()]
    .map(([name, list]) => ({ name, tasks: list }))
    .sort((a, b) => b.tasks.length - a.tasks.length);
}

/** 任务是不是已完成。 */
function isTaskDone(task: TaskOut): boolean {
  return task.status_code === 'done';
}

/**
 * ⭐ **按意图给出一段「摘要」** —— 每个意图有自己的看法（⇒ 这就是「各自的取数逻辑」）。
 *
 * ⚠️ 摘要**只描述真实取到的数据** ⇒ 数据为空 ⇒ 明说「查不到」⇒ ⛔ 不许编造。
 *
 * @param ctx 上下文。
 * @returns 摘要文本（一行）。
 */
export function intentSummary(ctx: AssistantContext): string {
  const today = currentDateISO();
  const tasks = ctx.tasks;
  const doneCount = tasks.filter(isTaskDone).length;

  switch (ctx.intent) {
    case 'progress_query': {
      const completion = computeTaskCompletion(tasks.length, doneCount);
      const achievement = computeMilestoneAchievement(ctx.milestones, today);
      const health = computeHealth(ctx.milestones, today);
      const effort = computeEffortCompletion(tasks);
      return [
        `任务完成 ${completion.done}/${completion.total}（${percentText(completion.rate)}）`,
        `里程碑达成 ${achievement.done}/${achievement.due}（${percentText(achievement.rate)}）`,
        `健康度=${health.level}${health.noSchedule ? '（无排期）' : ''}`,
        effort.rate === null
          ? '估时完成率=无值'
          : `估时完成率=${percentText(effort.rate)}`,
      ].join('；');
    }
    case 'owner_query': {
      if (tasks.length === 0) {
        return `${NOT_FOUND_TEXT}：该项目的任务列表为空（0 条）⇒ 没有负责人可查`;
      }
      const groups = groupTasksByAssignee(tasks);
      return groups
        .map(
          (group) =>
            `${group.name}：${group.tasks.length} 个任务（${group.tasks
              .map((task) => `#${task.id} ${nameOrFallback(task.title)}`)
              .join(' · ')}）`,
        )
        .join('；');
    }
    case 'workload_query': {
      if (tasks.length === 0) {
        return `${NOT_FOUND_TEXT}：该项目的任务列表为空（0 条）⇒ 没有负载可查`;
      }
      const groups = groupTasksByAssignee(tasks);
      return groups
        .map((group) => `${group.name}：${group.tasks.length} 个任务`)
        .join('；');
    }
    case 'risk_query': {
      if (ctx.risks.length === 0) {
        return `${NOT_FOUND_TEXT}：该项目的风险列表为空（0 条）`;
      }
      const maxScore = ctx.risks.reduce(
        (max, risk) => Math.max(max, risk.score ?? 0),
        0,
      );
      const top = ctx.risks.find((risk) => (risk.score ?? 0) === maxScore);
      return `共 ${ctx.risks.length} 条风险；最高分 ${maxScore}${
        top ? `（#${top.id} ${nameOrFallback(top.title)}）` : ''
      }`;
    }
    case 'sla_query': {
      const overdue = tasks.filter((task) => {
        if (isTaskDone(task)) return false;
        const due = toDateKey(task.due_date);
        if (!due) return false;
        const days = daysBetween(due, today);
        return !Number.isNaN(days) && days > 0;
      });
      if (tasks.length === 0) {
        return `${NOT_FOUND_TEXT}：该项目的任务列表为空（0 条）⇒ 没有 SLA 可查`;
      }
      const detail = overdue
        .map((task) => {
          const due = toDateKey(task.due_date) ?? '';
          const days = daysBetween(due, today);
          return `#${task.id} ${nameOrFallback(task.title)}（逾期 ${Math.max(
            0,
            days,
          )} 天）`;
        })
        .join(' · ');
      return `已逾期 ${overdue.length} 个${detail ? `：${detail}` : ''}`;
    }
    case 'summary_query': {
      const completion = computeTaskCompletion(tasks.length, doneCount);
      const owners = new Set(
        tasks
          .map((task) => task.assignee_by?.name)
          .filter((name): name is string => Boolean(name)),
      );
      return [
        `任务 ${tasks.length} 个（完成 ${completion.done} · 完成率 ${percentText(
          completion.rate,
        )}）`,
        `里程碑 ${ctx.milestones.length} 个`,
        `风险 ${ctx.risks.length} 条`,
        `参与负责人 ${owners.size} 人`,
      ].join('；');
    }
    case 'suggestion_query': {
      const completion = computeTaskCompletion(tasks.length, doneCount);
      const pending = tasks.length - completion.done;
      const overdue = tasks.filter((task) => {
        if (isTaskDone(task)) return false;
        const due = toDateKey(task.due_date);
        if (!due) return false;
        const days = daysBetween(due, today);
        return !Number.isNaN(days) && days > 0;
      });
      return [
        `任务完成率 ${percentText(completion.rate)}（还有 ${pending} 个未完成）`,
        `风险 ${ctx.risks.length} 条`,
        `已逾期 ${overdue.length} 个任务`,
      ].join('；');
    }
    default:
      // ⛔ 不该走到这里（不可用的意图前端根本不去取数）⇒ 兜底说查不到。
      return `${NOT_FOUND_TEXT}：这个意图本版不支持`;
  }
}

/**
 * ⭐ **把上下文写成「人可读的一段」**（喂给模型的第一段）。
 *
 * ## 「查不到」有三种
 *
 * | 情况 | 写法 |
 * | ---- | ---- |
 * | 这次**没取**这一类 | **整段不出现**（不占模型的注意力） |
 * | 取到了但**是空的** | `【任务】查不到：该项目的任务列表为空（0 条）` |
 * | **接口报错** | `【任务】查不到：取数失败（<错误>）` |
 *
 * @param ctx 上下文。
 * @returns 文本。
 */
export function formatAssistantContext(ctx: AssistantContext): string {
  const lines: string[] = [];
  const needs = new Set(ctx.needs);

  // 意图摘要（每个意图自己的看法）
  lines.push(`【意图摘要】${intentSummary(ctx)}`);

  if (needs.has('project')) {
    if (ctx.projectError) {
      lines.push(`【项目】${NOT_FOUND_TEXT}：取数失败（${ctx.projectError}）`);
    } else if (!ctx.project) {
      lines.push(`【项目】${NOT_FOUND_TEXT}：没有取到项目详情`);
    } else {
      lines.push(
        `【项目】${nameOrFallback(ctx.project.name)}（编码 ${nameOrFallback(
          ctx.project.code,
          '（无）',
        )} · id=${ctx.project.id ?? ctx.projectId}）`,
      );
    }
  }

  if (needs.has('tasks')) {
    if (ctx.tasksError) {
      lines.push(`【任务】${NOT_FOUND_TEXT}：取数失败（${ctx.tasksError}）`);
    } else if (ctx.tasks.length === 0) {
      lines.push(`【任务】${NOT_FOUND_TEXT}：该项目的任务列表为空（0 条）`);
    } else {
      lines.push(
        `【任务】共 ${ctx.tasksTotal} 条（本次取到 ${ctx.tasks.length} 条）`,
      );
      for (const task of ctx.tasks) {
        lines.push(
          `  - #${task.id} ${nameOrFallback(task.title)}（负责人=${nameOrFallback(
            task.assignee_by?.name,
            '未分配',
          )} · 状态=${nameOrFallback(task.status_code, '未知')} · 截止=${nameOrFallback(
            task.due_date,
            '未排期',
          )}）`,
        );
      }
    }
  }

  if (needs.has('milestones')) {
    if (ctx.milestonesError) {
      lines.push(
        `【里程碑】${NOT_FOUND_TEXT}：取数失败（${ctx.milestonesError}）`,
      );
    } else if (ctx.milestones.length === 0) {
      lines.push(`【里程碑】${NOT_FOUND_TEXT}：该项目的里程碑列表为空（0 条）`);
    } else {
      lines.push(
        `【里程碑】共 ${ctx.milestonesTotal} 条（本次取到 ${ctx.milestones.length} 条）`,
      );
      for (const milestone of ctx.milestones) {
        lines.push(
          `  - #${milestone.id} ${nameOrFallback(milestone.name)}（进度=${
            milestone.progress ?? '未知'
          } · 截止=${nameOrFallback(milestone.due_date, '未排期')} · 状态=${nameOrFallback(
            milestone.status_code,
            '未知',
          )}）`,
        );
      }
    }
  }

  if (needs.has('risks')) {
    if (ctx.risksError) {
      lines.push(`【风险】${NOT_FOUND_TEXT}：取数失败（${ctx.risksError}）`);
    } else if (ctx.risks.length === 0) {
      lines.push(`【风险】${NOT_FOUND_TEXT}：该项目的风险列表为空（0 条）`);
    } else {
      lines.push(
        `【风险】共 ${ctx.risksTotal} 条（本次取到 ${ctx.risks.length} 条）`,
      );
      for (const risk of ctx.risks) {
        lines.push(
          `  - #${risk.id} ${nameOrFallback(risk.title)}（负责人=${nameOrFallback(
            risk.owner_by?.name,
            '未分配',
          )} · 等级=${nameOrFallback(risk.status_code, '未知')} · 分数=${
            risk.score ?? '未知'
          }）`,
        );
      }
    }
  }

  return lines.join('\n');
}

/**
 * ⭐ **引用清单**（回答里「数据来自哪个项目 / 哪些任务」）。
 *
 * ⚠️ **取不到就不给条目** ⇒ ⇒ 回答里不会出现编造的对象。
 *
 * @param ctx 上下文。
 * @returns 引用列表。
 */
export function buildCitations(ctx: AssistantContext): Citation[] {
  const out: Citation[] = [];
  const needs = new Set(ctx.needs);

  if (needs.has('project') && ctx.project) {
    out.push({
      kind: 'project',
      id: ctx.project.id ?? ctx.projectId,
      label: nameOrFallback(ctx.project.name),
    });
  }
  if (needs.has('tasks')) {
    for (const task of ctx.tasks) {
      out.push({
        kind: 'task',
        id: task.id ?? 0,
        label: nameOrFallback(task.title),
      });
    }
  }
  if (needs.has('milestones')) {
    for (const milestone of ctx.milestones) {
      out.push({
        kind: 'milestone',
        id: milestone.id ?? 0,
        label: nameOrFallback(milestone.name),
      });
    }
  }
  if (needs.has('risks')) {
    for (const risk of ctx.risks) {
      out.push({
        kind: 'risk',
        id: risk.id ?? 0,
        label: nameOrFallback(risk.title),
      });
    }
  }
  return out;
}

/**
 * ⭐ **组装喂给模型的那段话**（人可读 + 结构化 + 硬约束）。
 *
 * ## 为什么要有「硬约束」这一段
 *
 * ⇒ 「查不到」必须**被模型说出来**，而不是模型自己脑补
 * ⇒ ⇒ 用**明确的禁止句**告诉它：上下文里没有的东西 ⇒ 一律说「这个我查不到」。
 *
 * @param params 参数。
 * @param params.question 用户的原话。
 * @param params.query 归一化后的问题（`ai/` 分类时给的）。
 * @param params.ctx 上下文。
 * @returns 喂给 `/chat` 的那段话。
 */
export function buildAssistantPrompt(params: {
  question: string;
  query?: string;
  ctx: AssistantContext;
}): string {
  const { question, query, ctx } = params;
  const structured = {
    project: ctx.project
      ? {
          id: ctx.project.id ?? ctx.projectId,
          name: ctx.project.name ?? null,
          code: ctx.project.code ?? null,
          status_code: ctx.project.status_code ?? null,
        }
      : null,
    tasks: ctx.tasks.map((task) => ({
      id: task.id ?? null,
      title: task.title ?? null,
      status_code: task.status_code ?? null,
      assignee: task.assignee_by?.name ?? null,
      due_date: task.due_date ?? null,
    })),
    milestones: ctx.milestones.map((milestone) => ({
      id: milestone.id ?? null,
      name: milestone.name ?? null,
      status_code: milestone.status_code ?? null,
      progress: milestone.progress ?? null,
      due_date: milestone.due_date ?? null,
    })),
    risks: ctx.risks.map((risk) => ({
      id: risk.id ?? null,
      title: risk.title ?? null,
      status_code: risk.status_code ?? null,
      score: risk.score ?? null,
      owner: risk.owner_by?.name ?? null,
    })),
  };

  return [
    '你是项目助理。下面是前端按你的意图从项目管理系统里取来的**真实数据**（「项目上下文」）。',
    '',
    '【用户的原话】',
    question,
    '',
    '【归一化后的问题】',
    query && query.trim().length > 0 ? query.trim() : question,
    '',
    '【项目上下文】',
    formatAssistantContext(ctx),
    '',
    '【项目上下文（结构化）】',
    JSON.stringify(structured),
    '',
    '【硬约束】',
    '1. 只能依据上面的「项目上下文」回答；上下文里没有的信息 ⇒ 一律回答「这个我查不到」。',
    `2. 上下文里标了「${NOT_FOUND_TEXT}」的部分 ⇒ 必须明确说「这个我查不到」，`,
    '   ⛔ 禁止编造任何项目名 / 任务名 / 里程碑名 / 风险名 / 人名 / 数字。',
    '3. 必须标注数据来源：用到项目时写项目名；用到任务 / 里程碑 / 风险时写上它的标题与 ID。',
    '4. 用中文回答，简洁，不要写与问题无关的内容。',
  ].join('\n');
}

/**
 * ⭐ **按意图取数**（**唯一**碰网络的地方）。
 *
 * ## 失败的口径
 *
 * - 单个端点失败 ⇒ **不抛** ⇒ 只把错误记进 `*Error` ⇒
 *   ⇒ 其它数据照常 ⇒ ⇒ 上下文里那一段写「查不到：取数失败（…）」；
 * - 全部失败 ⇒ 也**不抛** ⇒ 上下文里全是「查不到」⇒ ⇒ 模型如实说查不到。
 *
 * @param params 参数。
 * @param params.projectId 项目 id。
 * @param params.intent 意图（**必须第一版可用**）。
 * @param params.needs 要取哪几类。
 * @returns 上下文。
 */
export async function fetchAssistantContext(params: {
  projectId: number;
  intent: AssistantIntent;
  needs: ContextNeed[];
}): Promise<AssistantContext> {
  const { projectId, intent, needs } = params;
  const wanted = new Set(needs);

  const ctx: AssistantContext = {
    projectId,
    intent,
    needs: [...needs],
    project: null,
    projectError: null,
    tasks: [],
    tasksError: null,
    tasksTotal: 0,
    milestones: [],
    milestonesError: null,
    milestonesTotal: 0,
    risks: [],
    risksError: null,
    risksTotal: 0,
  };

  if (wanted.has('project')) {
    try {
      const res = await getProjectDetail(projectId, { skipErrorHandler: true });
      ctx.project = res?.data ?? null;
      if (!ctx.project) {
        ctx.projectError = '没有取到项目详情';
      }
    } catch (error) {
      ctx.projectError = (error as Error)?.message ?? String(error);
    }
  }

  if (wanted.has('tasks')) {
    try {
      const res = await listTasks({
        project_id: projectId,
        page_no: 1,
        page_size: CONTEXT_PAGE_SIZE,
      });
      ctx.tasks = res?.data?.items ?? [];
      ctx.tasksTotal = res?.data?.total ?? ctx.tasks.length;
    } catch (error) {
      ctx.tasksError = (error as Error)?.message ?? String(error);
    }
  }

  if (wanted.has('milestones')) {
    try {
      const res = await listMilestones({
        project_id: projectId,
        page_no: 1,
        page_size: CONTEXT_PAGE_SIZE,
      });
      ctx.milestones = res?.data?.items ?? [];
      ctx.milestonesTotal = res?.data?.total ?? ctx.milestones.length;
    } catch (error) {
      ctx.milestonesError = (error as Error)?.message ?? String(error);
    }
  }

  if (wanted.has('risks')) {
    try {
      const res = await listRisks({
        project_id: projectId,
        page_no: 1,
        page_size: CONTEXT_PAGE_SIZE,
      });
      ctx.risks = res?.data?.items ?? [];
      ctx.risksTotal = res?.data?.total ?? ctx.risks.length;
    } catch (error) {
      ctx.risksError = (error as Error)?.message ?? String(error);
    }
  }

  return ctx;
}
