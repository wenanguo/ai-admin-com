/**
 * `risk_suggest` schema —— 能力：**AI 风险建议**（issue #523 · PRD §6.5 / §7.3）。
 *
 * ## 字段（PRD §6.5 的风险字段，减去「后端/前端自己算」的那几个）
 *
 * `title` · `description` · `category` · `probability` · `impact` · `mitigation_plan`
 *
 * ## ⭐ 为什么 `category` 是**枚举**而不是自由字符串
 *
 * PRD §6.5 的 `category` 只有五个合法值（`schedule` / `scope` / `quality` /
 * `resource` / `compliance`）⇒ 模型给别的值 ⇒ 建出来的风险**字典不认**
 * ⇒ ⇒ 这里用 `enum` 卡死 ⇒ 不合规 ⇒ 服务端**重试** ⇒ 仍不合规 ⇒ `422`
 * ⇒ ⇒ **前端拿到的永远是五个合法值之一**（前端还会再映射一次字典，见
 * `frontend/src/components/pm/risk/riskAiMapping.ts`）。
 *
 * ## ⭐ `probability` / `impact` 是 **1..5 的整数**
 *
 * PRD §6.5 的校验是 `1..5` ⇒ 这里用 `integer` + `minimum` / `maximum`
 * ⇒ 模型给 `0` / `7` / `3.5` 一律不合规 ⇒ 重试 ⇒ `422`。
 *
 * ## 纪律
 *
 * - ⛔ **一个能力一个 schema**（不许搞「通用大 schema」）；
 * - ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外（守卫盯着）；
 * - ⛔ 本 schema **不产出** `score`（后端算不了？—— 准确说：**`score` 由前端按
 *   概率 × 影响算好送进去**，后端只存不算 ⇒ 建模在这里是错的）。
 */

/** 这个 schema 的 id（前端只许传这个 id）。 */
export const RISK_SUGGEST_SCHEMA_ID = 'risk_suggest';

/** 风险的五个合法分类（PRD §6.5）。 */
export const RISK_CATEGORY_VALUES = Object.freeze([
	'schedule',
	'scope',
	'quality',
	'resource',
	'compliance',
]);

/** `risk_suggest` 的 JSON Schema。 */
export const RISK_SUGGEST_SCHEMA = Object.freeze({
	type: 'object',
	additionalProperties: false,
	required: ['suggestions'],
	properties: {
		suggestions: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: [
					'title',
					'category',
					'probability',
					'impact',
					'mitigation_plan',
				],
				properties: {
					title: { type: 'string' },
					description: { type: 'string' },
					category: { type: 'string', enum: [...RISK_CATEGORY_VALUES] },
					probability: { type: 'integer', minimum: 1, maximum: 5 },
					impact: { type: 'integer', minimum: 1, maximum: 5 },
					mitigation_plan: { type: 'string' },
				},
			},
		},
	},
});
