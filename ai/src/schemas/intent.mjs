/**
 * `intent` schema —— 能力：**意图分类**（PRD §7.4 的「③ 意图分类（10 类）」）。
 *
 * ## 它是什么
 *
 * 一句话进 ⇒ **出「意图 + 需要哪些上下文 + 归一化后的问题」** ⇒
 * ⇒ 前端拿着 `{intent, need, query}` 去**取数** ⇒ ⇒ 再把取到的数据喂回来问答案。
 *
 * ## 三个字段（issue #524 的契约）
 *
 * | 字段 | 含义 |
 * | ---- | ---- |
 * | `intent` | 识别出的意图（**7 类**的枚举） |
 * | `need` | **需要的上下文清单**（4 个词的枚举 ⇒ 与前端的取数函数一一对应） |
 * | `query` | **归一化后的问题**（去掉口语、保留实体词） |
 *
 * ## ⭐ 为什么只有 7 类（不是 PRD 的 10 类）
 *
 * PRD §7.4 列了 10 类，但其中 3 类的数据源**不在本仓**：
 *
 * - **依赖查询** ⇒ 要 `module_pm_task_dependency`（**端点没有**）；
 * - **历史查询** ⇒ 要 `ai_action_log`（**没有**）；
 * - **文档查询** ⇒ PRD 自己标了 v2。
 *
 * ⇒ ⇒ 第一版只做**进度 / Owner / 风险 / 负载 / 总结 / SLA / 建议**这 7 类。
 *
 * ## 纪律
 *
 * - ⛔ **一个能力一个 schema**（不许搞「通用大 schema」）⇒ 字段含义不许互相污染；
 * - ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外（守卫盯着）；
 * - ⛔ **前端只许传 id**（`intent`）⇒ 不许内联传 schema（登记册的规矩）。
 */

/** 这个 schema 的 id（前端只许传这个 id）。 */
export const INTENT_SCHEMA_ID = 'intent';

/**
 * 意图词表（**7 类**）。
 *
 * ⚠️ **前端有一份同名的清单**（`frontend/src/components/pm/assistant/intents.ts`）
 * ⇒ ⇒ 静态守卫 `scripts/e2e/project-assistant.static.cjs` 逐字比对两份
 * ⇒ ⇒ **改一处必须改另一处**。
 */
export const ASSISTANT_INTENTS = Object.freeze([
	'progress',
	'owner',
	'risk',
	'workload',
	'summary',
	'sla',
	'suggestion',
]);

/**
 * 上下文词表（**4 个**）—— **与前端取数函数一一对应**。
 *
 * | 词 | 前端取什么 |
 * | -- | ---------- |
 * | `project` | 项目详情 |
 * | `tasks` | 任务列表（按 project_id 过滤） |
 * | `milestones` | 里程碑列表（按 project_id 过滤） |
 * | `risks` | 风险列表（按 project_id 过滤） |
 */
export const CONTEXT_NEEDS = Object.freeze([
	'project',
	'tasks',
	'milestones',
	'risks',
]);

/** `intent` 的 JSON Schema。 */
export const INTENT_SCHEMA = Object.freeze({
	type: 'object',
	additionalProperties: false,
	required: ['intent', 'need', 'query'],
	properties: {
		intent: {
			type: 'string',
			enum: ASSISTANT_INTENTS,
			/*
			 * ⚠️ **description 是给模型看的**（`structured.mjs` 会把整个 schema
			 *   拼进提示词 ⇒ 这段中文释义会原样进模型的眼睛）
			 * ⇒ ⇒ 没有它，模型只能靠 `progress` / `sla` 这些英文词猜。
			 *
			 * ⛔ `description` 是 JSON Schema 的**注解关键字**
			 *   ⇒ 自研校验器**忽略**它 ⇒ 不影响校验结果。
			 */
			description: [
				'用户这句话的意图分类（只能选一个）：',
				'progress = 进度查询（这个项目做到哪了 / 完成率 / 里程碑达成情况）；',
				'owner = Owner 查询（某个任务/里程碑的负责人是谁、某人负责哪些事）；',
				'risk = 风险查询（有哪些风险、风险等级与负责人）；',
				'workload = 负载查询（每个人手上各有多少任务）；',
				'summary = 总结查询（这个项目的整体情况汇总）；',
				'sla = SLA 查询（哪些任务已经逾期 / 快到截止日期）；',
				'suggestion = 建议查询（该项目接下来该做什么、有什么风险要处理）。',
			].join(''),
		},
		need: {
			type: 'array',
			description: [
				'回答这句话需要哪些上下文（只能从这四个词里选）：',
				'project = 项目本身的信息；',
				'tasks = 任务列表；',
				'milestones = 里程碑列表；',
				'risks = 风险列表。',
			].join(''),
			items: {
				type: 'string',
				enum: CONTEXT_NEEDS,
			},
		},
		query: {
			type: 'string',
			description:
				'把用户那句话归一化后的查询（去掉「帮我看看」「现在」这类口语，保留实体词；拿不准就原样返回用户那句话）。',
		},
	},
});
