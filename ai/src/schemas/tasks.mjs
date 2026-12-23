/**
 * `tasks` schema —— 能力：**NL 建 / 拆任务**（PRD §7.1「③ 输出（强制 JSON schema）」）。
 *
 * ## 字段（PRD §7.1 的 `tasks[]`）
 *
 * `title` · `description` · `type` · `priority` · `estimate_hours` · `labels` ·
 * `assignee_hint` · `dependencies`
 *
 * ## 纪律
 *
 * - ⛔ **一个能力一个 schema**（不许搞「通用大 schema」）⇒ 字段含义不许互相污染；
 * - ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外（守卫盯着）；
 * - ⛔ 本单**不实现** #522–#525 各自的 schema（那是别的单）⇒ 登记表能直接加。
 */

/** 这个 schema 的 id（前端只许传这个 id）。 */
export const TASKS_SCHEMA_ID = 'tasks';

/** `tasks` 的 JSON Schema。 */
export const TASKS_SCHEMA = Object.freeze({
	type: 'object',
	additionalProperties: false,
	required: ['tasks'],
	properties: {
		tasks: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['title', 'description', 'type'],
				properties: {
					title: { type: 'string' },
					description: { type: 'string' },
					type: { type: 'string' },
					priority: { type: 'string', enum: ['low', 'medium', 'high'] },
					estimate_hours: { type: 'number', nullable: true, minimum: 0 },
					labels: { type: 'array', items: { type: 'string' } },
					assignee_hint: { type: 'string', nullable: true },
					dependencies: { type: 'array', items: { type: 'string' } },
				},
			},
		},
	},
});
