/**
 * `meeting_summary` schema —— 能力：**会议纪要总结**（issue #523 · PRD §7.5）。
 *
 * ## 字段（PRD §7.5 的四段）
 *
 * `decisions`（决策）· `actions`（行动项）· `risks`（风险）· `questions`（待决问题）
 *
 * ## ⭐ 为什么是**四段**而不是 PRD 里的 `summary_short` / `summary_long`
 *
 * PRD §7.5 的输出里还有 `summary_short` / `summary_long`（两段摘要）
 * ⇒ 但 issue #523 的验收标准写的是「**四段**：`decisions` / `actions` / `risks` /
 * `questions`」⇒ ⇒ 本单只出这四段 ⇒ 摘要另起一单（或后端那两个端点做）。
 *
 * ## ⭐ `risks` 段沿用风险那五个分类
 *
 * `risks[]` 的每一项都能**一键落成风险**（`pm_risk/create`）⇒ ⇒ 它的
 * `category` 必须是 PRD §6.5 的五个合法值（枚举）⇒ 与 `risk_suggest` 同一口径。
 *
 * ## 纪律
 *
 * - ⛔ **一个能力一个 schema**（不许搞「通用大 schema」）；
 * - ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外（守卫盯着）。
 */

import { RISK_CATEGORY_VALUES } from './risk_suggest.mjs';

/** 这个 schema 的 id（前端只许传这个 id）。 */
export const MEETING_SUMMARY_SCHEMA_ID = 'meeting_summary';

/**
 * `text` + `owner` + `due` —— 决策 / 行动项 / 待决问题三段共用形状。
 *
 * ⚠️ `owner` 与 `due` 只是**文本**（模型给的可能是名字或日期字符串）
 * ⇒ ⇒ 前端只把它们当**线索**（显示 + 可编辑）⇒ ⛔ 绝不直接当用户 id / 日期入库。
 */
const TEXT_ITEM = Object.freeze({
	type: 'object',
	additionalProperties: false,
	required: ['text'],
	properties: {
		text: { type: 'string' },
		owner: { type: 'string' },
		due: { type: 'string' },
	},
});

/** `meeting_summary` 的 JSON Schema。 */
export const MEETING_SUMMARY_SCHEMA = Object.freeze({
	type: 'object',
	additionalProperties: false,
	required: ['decisions', 'actions', 'risks', 'questions'],
	properties: {
		decisions: { type: 'array', items: TEXT_ITEM },
		actions: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['text'],
				properties: {
					text: { type: 'string' },
					owner: { type: 'string' },
					priority: { type: 'string' },
				},
			},
		},
		risks: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['text', 'category', 'probability', 'impact'],
				properties: {
					text: { type: 'string' },
					category: { type: 'string', enum: [...RISK_CATEGORY_VALUES] },
					probability: { type: 'integer', minimum: 1, maximum: 5 },
					impact: { type: 'integer', minimum: 1, maximum: 5 },
					mitigation_plan: { type: 'string' },
				},
			},
		},
		questions: { type: 'array', items: TEXT_ITEM },
	},
});
