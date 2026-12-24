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
 * | `intent` | 识别出的意图（**PRD 的 10 类**枚举） |
 * | `need` | **需要的上下文清单**（4 个词的枚举 ⇒ 与前端的取数函数一一对应） |
 * | `query` | **归一化后的问题**（去掉口语、保留实体词） |
 *
 * ## ⭐ 10 类枚举 + 7 类可用（需求人员 2026-12-23 的口径裁定）
 *
 * **枚举按 PRD §7.4 一次建全 10 类**（⛔ 不许砍成 7 个）⇒
 * 缺的 3 类（依赖 / 历史 / 文档）用 **`supported: false`** 标出来 ⇒
 * ⇒ **后端补上端点时只翻这个开关** ⇒ **枚举不变 · 文案不变 · 前端的清单不变**。
 *
 * | 意图 | 可用 | 数据源 |
 * | ---- | ---- | ------ |
 * | `progress_query` 进度查询 | ✅ | task + milestone |
 * | `owner_query` 负责人查询 | ✅ | task.assignee_id |
 * | `risk_query` 风险查询 | ✅ | risk |
 * | `workload_query` 负载查询 | ✅ | task（按 assignee 分组） |
 * | `dependency_query` 依赖查询 | ❌ | `module_pm_task_dependency`（**端点不存在**） |
 * | `history_query` 历史查询 | ❌ | `ai_action_log`（**不存在**） |
 * | `summary_query` 总结查询 | ✅ | 跨表聚合 |
 * | `sla_query` SLA 查询 | ✅ | task.due_date vs now |
 * | `document_query` 文档查询 | ❌ | PRD 标 v2 |
 * | `suggestion_query` 建议查询 | ✅ | 综合多源 |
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
 * 意图清单（**PRD §7.4 的 10 类**，顺序 = PRD 表格的顺序）。
 *
 * ⚠️ **前端有一份同名的清单**（`frontend/src/components/pm/assistant/intents.ts`）
 * ⇒ ⇒ 静态守卫 `scripts/e2e/project-assistant.static.cjs` 逐字比对两份
 * ⇒ ⇒ **改一处必须改另一处**。
 *
 * @typedef {object} IntentMeta
 * @property {string} id 枚举值（PRD 原名 · 蛇形）。
 * @property {string} label **界面文案**（中文；`owner` 的界面文案是「负责人查询」）。
 * @property {boolean} supported 第一版**能不能用**（数据源在本仓 ⇒ 才有 true）。
 */

/** @type {readonly IntentMeta[]} */
export const ASSISTANT_INTENT_META = Object.freeze([
	{
		id: 'progress_query',
		label: '进度查询',
		supported: true,
	},
	{
		id: 'owner_query',
		label: '负责人查询',
		supported: true,
	},
	{
		id: 'risk_query',
		label: '风险查询',
		supported: true,
	},
	{
		id: 'workload_query',
		label: '负载查询',
		supported: true,
	},
	{
		id: 'dependency_query',
		label: '依赖查询',
		supported: false,
	},
	{
		id: 'history_query',
		label: '历史查询',
		supported: false,
	},
	{
		id: 'summary_query',
		label: '总结查询',
		supported: true,
	},
	{
		id: 'sla_query',
		label: 'SLA 查询',
		supported: true,
	},
	{
		id: 'document_query',
		label: '文档查询',
		supported: false,
	},
	{
		id: 'suggestion_query',
		label: '建议查询',
		supported: true,
	},
]);

/** 意图枚举值（**10 个** ⇒ 与 PRD §7.4 对齐）。 */
export const ASSISTANT_INTENTS = Object.freeze(
	ASSISTANT_INTENT_META.map((item) => item.id),
);

/** 第一版**可用**的意图（**7 个**）⇒ 降级下拉只列这些。 */
export const SUPPORTED_INTENT_IDS = Object.freeze(
	ASSISTANT_INTENT_META.filter((item) => item.supported).map((item) => item.id),
);

/**
 * 上下文词表（**4 个**）—— **与前端取数函数一一对应**。
 *
 * | 词 | 前端取什么 |
 * | -- | ---------- |
 * | `project` | 项目本身的信息 |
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
			 * ⇒ ⇒ 没有它，模型只能靠 `progress_query` / `sla_query` 这些词猜。
			 *
			 * ⛔ `description` 是 JSON Schema 的**注解关键字**
			 *   ⇒ 自研校验器**忽略**它 ⇒ 不影响校验结果。
			 */
			description: [
				'用户这句话的意图分类（只能选一个）：',
				'progress_query = 进度查询（这个项目做到哪了 / 完成率 / 里程碑达成情况）；',
				'owner_query = 负责人查询（某件事的负责人是谁、某人负责哪些事）；',
				'risk_query = 风险查询（有哪些风险、风险等级与负责人）；',
				'workload_query = 负载查询（每个人手上各有多少任务）；',
				'dependency_query = 依赖查询（任务之间谁依赖谁）；',
				'history_query = 历史查询（过去发生过什么操作与变更）；',
				'summary_query = 总结查询（这个项目的整体情况汇总）；',
				'sla_query = SLA 查询（哪些任务已经逾期 / 快到截止日期）；',
				'document_query = 文档查询（项目文档里写了什么）；',
				'suggestion_query = 建议查询（该项目接下来该做什么、有什么风险要处理）。',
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
