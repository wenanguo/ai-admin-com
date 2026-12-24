/**
 * 项目助理的**意图清单 + 取数配方**（issue #524）。
 *
 * ## 它是什么
 *
 * 一句话 ⇒ `ai/` 分类出**意图** ⇒ 本文件告诉前端「**这个意图要去取哪几类数据**」
 * ⇒ ⇒ 取到的数据喂回 `ai/` ⇒ 拿到带引用的回答。
 *
 * ## ⭐ 10 类枚举 + 7 类可用（需求人员 2026-12-23 的口径裁定）
 *
 * - **枚举按 PRD §7.4 一次建全 10 类**（⛔ 不许砍成 7 个）
 *   ⇒ 后端补上端点时**只翻 `supported` 开关** ⇒ **枚举不变 · 文案不变**；
 * - **第一版可用 7 类**（进度 / 负责人 / 风险 / 负载 / 总结 / SLA / 建议）
 *   ⇒ 缺的 3 类（依赖 / 历史 / 文档）数据源**不在本仓**；
 * - **降级下拉只列可用的 7 类**（⛔ 依赖 / 历史 / 文档不许出现）；
 * - 用户问到那 3 类 ⇒ ⇒ **如实说「这个我现在查不到」**（⛔ 不许瞎编）。
 *
 * ## ⚠️ 与 `ai/` 那份清单的关系
 *
 * `ai/src/schemas/intent.mjs` 有一份**同样的清单**（枚举值的**唯一出处**）
 * ⇒ ⇒ 静态守卫 `scripts/e2e/project-assistant.static.cjs` **逐字比对两份**
 * ⇒ ⇒ **改一处必须改另一处**（守卫会红）。
 *
 * ## 纯函数
 *
 * ⛔ **不依赖 React**（可在任意环境里 import）⇒ 单测好写。
 */
import type { MilestoneOut } from '@/services/api/pm/milestone';
import type { ProjectOut } from '@/services/api/pm/project';
import type { RiskOut } from '@/services/api/pm/risk';
import type { TaskOut } from '@/services/api/pm/task';

/**
 * 意图 id（**10 个** ⇒ 与 PRD §7.4 对齐）。
 *
 * ⚠️ 枚举值用 **PRD 原名**（蛇形）⇒ 界面文案另说（`owner_query` 的界面文案是「负责人查询」）。
 */
export type AssistantIntent =
  | 'progress_query'
  | 'owner_query'
  | 'risk_query'
  | 'workload_query'
  | 'dependency_query'
  | 'history_query'
  | 'summary_query'
  | 'sla_query'
  | 'document_query'
  | 'suggestion_query';

/** 一个意图的元信息。 */
export interface AssistantIntentMeta {
  /** 枚举值。 */
  value: AssistantIntent;
  /** **界面文案**（中文）。 */
  label: string;
  /** 第一版**能不能用**（数据源在本仓 ⇒ 才有 true）。 */
  supported: boolean;
}

/**
 * 意图清单（**10 个** ⇒ 顺序 = PRD §7.4 的表格行序）。
 *
 * ⚠️ **与 `ai/src/schemas/intent.mjs` 的 `ASSISTANT_INTENT_META` 逐字一致**
 * ⇒ 静态守卫盯着。
 */
export const ASSISTANT_INTENTS: readonly AssistantIntentMeta[] = [
  { value: 'progress_query', label: '进度查询', supported: true },
  { value: 'owner_query', label: '负责人查询', supported: true },
  { value: 'risk_query', label: '风险查询', supported: true },
  { value: 'workload_query', label: '负载查询', supported: true },
  { value: 'dependency_query', label: '依赖查询', supported: false },
  { value: 'history_query', label: '历史查询', supported: false },
  { value: 'summary_query', label: '总结查询', supported: true },
  { value: 'sla_query', label: 'SLA 查询', supported: true },
  { value: 'document_query', label: '文档查询', supported: false },
  { value: 'suggestion_query', label: '建议查询', supported: true },
];

/** 第一版**可用**的意图（**7 个**）⇒ 降级下拉只列这些。 */
export const SUPPORTED_INTENTS: readonly AssistantIntentMeta[] =
  ASSISTANT_INTENTS.filter((item) => item.supported);

/** 第一版可用的意图 id 集合。 */
export const SUPPORTED_INTENT_IDS: readonly AssistantIntent[] =
  SUPPORTED_INTENTS.map((item) => item.value);

/**
 * 上下文词表（**4 个**）—— **与取数函数一一对应**。
 *
 * | 词 | 取什么 |
 * | -- | ------ |
 * | `project` | 项目本身的信息 |
 * | `tasks` | 任务列表 |
 * | `milestones` | 里程碑列表 |
 * | `risks` | 风险列表 |
 */
export type ContextNeed = 'project' | 'tasks' | 'milestones' | 'risks';

/** 上下文词表（带中文标签，供界面显示）。 */
export const CONTEXT_NEEDS: readonly { value: ContextNeed; label: string }[] = [
  { value: 'project', label: '项目' },
  { value: 'tasks', label: '任务' },
  { value: 'milestones', label: '里程碑' },
  { value: 'risks', label: '风险' },
];

/**
 * ⭐ **意图 → 取数配方**（每个意图有自己的一份）。
 *
 * ⚠️ **只给第一版可用的 7 个意图**⇒ `supported: false` 的 3 类**没有配方**
 * ⇒ ⇒ 前端遇到它们 ⇒ **直接如实说「这个我现在查不到」** ⇒ 不取数、不调模型。
 *
 * ⭐ **加一类 = 加一条映射 +（必要时）一个取数函数** ⇒ 别处不动。
 */
export const INTENT_RECIPES: Record<
  Extract<
    AssistantIntent,
    | 'progress_query'
    | 'owner_query'
    | 'risk_query'
    | 'workload_query'
    | 'summary_query'
    | 'sla_query'
    | 'suggestion_query'
  >,
  ContextNeed[]
> = {
  progress_query: ['project', 'tasks', 'milestones'],
  owner_query: ['project', 'tasks'],
  risk_query: ['project', 'risks'],
  workload_query: ['project', 'tasks'],
  summary_query: ['project', 'tasks', 'milestones', 'risks'],
  sla_query: ['project', 'tasks'],
  suggestion_query: ['project', 'tasks', 'milestones', 'risks'],
};

/**
 * 这个意图第一版能不能用。
 *
 * @param value 意图 id。
 * @returns 可用 ⇒ true。
 */
export function isSupportedIntent(value: unknown): value is AssistantIntent {
  return SUPPORTED_INTENT_IDS.includes(value as AssistantIntent);
}

/**
 * 这个值是不是一个合法的意图 id（**10 个**里任意一个）。
 *
 * @param value 值。
 * @returns 是 ⇒ true。
 */
export function isAssistantIntent(value: unknown): value is AssistantIntent {
  return ASSISTANT_INTENTS.some((item) => item.value === value);
}

/**
 * 这个值是不是一个合法的上下文词。
 *
 * @param value 值。
 * @returns 是 ⇒ true。
 */
export function isContextNeed(value: unknown): value is ContextNeed {
  return CONTEXT_NEEDS.some((item) => item.value === value);
}

/**
 * 意图的界面文案。
 *
 * @param value 意图 id。
 * @returns 文案（找不到 ⇒ 原样返回 id）。
 */
export function intentLabel(value: AssistantIntent): string {
  return ASSISTANT_INTENTS.find((item) => item.value === value)?.label ?? value;
}

/**
 * ⭐ **实际要取哪几类数据** = 配方 **∪** 模型给的 `need`（词表内的）。
 *
 * ## 为什么取并集
 *
 * - **配方是下界** ⇒ 模型只能**加**不能减 ⇒ 行为确定、可测；
 * - 模型给的词若**不在词表**（幻觉 / 旧版本）⇒ **丢掉**（不许拼出一个不存在的端点）。
 *
 * @param intent 意图（**必须第一版可用**）。
 * @param modelNeed 模型给的 `need`（可能为空 / 有非法项）。
 * @returns 要取的上下文词（**不重复** · 顺序 = 配方在前、模型追加在后）。
 */
export function resolveNeeds(
  intent: AssistantIntent,
  modelNeed: readonly unknown[] = [],
): ContextNeed[] {
  const recipe = INTENT_RECIPES[intent as keyof typeof INTENT_RECIPES] ?? [];
  const out: ContextNeed[] = [...recipe];
  for (const item of modelNeed) {
    if (isContextNeed(item) && !out.includes(item)) {
      out.push(item);
    }
  }
  return out;
}

/**
 * 上下文里装的东西（**取数的结果**）。
 *
 * ⚠️ 每一类都有 `total` 与 `error` ⇒ ⇒ **「取不到」有两种**：
 * - `total === 0` ⇒ **取到了，但是空的**；
 * - `error` 非空 ⇒ **接口报错**。
 * ⇒ 两种在喂给模型的上下文里**都明说「查不到」**（见 `formatAssistantContext`）。
 */
export interface AssistantContext {
  /** 项目 id。 */
  projectId: number;
  /** 这次是哪个意图。 */
  intent: AssistantIntent;
  /** 实际取了哪几类。 */
  needs: ContextNeed[];
  /** 项目详情（`null` ⇒ 没取到）。 */
  project: ProjectOut | null;
  /** 项目详情的错误信息（`null` ⇒ 没报错）。 */
  projectError: string | null;
  /** 任务列表。 */
  tasks: TaskOut[];
  /** 任务的错误信息。 */
  tasksError: string | null;
  /** 任务总数（后端说的总数 · 不等于取到的条数）。 */
  tasksTotal: number;
  /** 里程碑列表。 */
  milestones: MilestoneOut[];
  /** 里程碑的错误信息。 */
  milestonesError: string | null;
  /** 里程碑总数。 */
  milestonesTotal: number;
  /** 风险列表。 */
  risks: RiskOut[];
  /** 风险的错误信息。 */
  risksError: string | null;
  /** 风险总数。 */
  risksTotal: number;
}
