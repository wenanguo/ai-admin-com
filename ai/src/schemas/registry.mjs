/**
 * schema 登记表（issue #521）—— **唯一登记表**。
 *
 * ## 规则
 *
 * - 请求里传**字符串 id** 时 ⇒ 只从这里取 ⇒ 前端只许传 id（不许自己另写一份 schema）；
 * - 每个条目都要写清**它对应哪个能力**（`capability`）与**归属的单**（`issue`）
 *   ⇒ 前端不许猜「哪个 id 是干啥的」；
 * - ⛔ **一个能力一个 schema** ⇒ 不许搞「通用大 schema」（太松的 schema 等于没挡）；
 * - ⛔ 不许把 schema 定义写到 `ai/src/schemas/` 之外（守卫 `scripts/e2e/ai-structured-schema.static.cjs` 盯着）。
 */

import { INTENT_SCHEMA } from './intent.mjs';
import { MEETING_SUMMARY_SCHEMA } from './meeting_summary.mjs';
import { RISK_SUGGEST_SCHEMA } from './risk_suggest.mjs';
import { TASKS_SCHEMA } from './tasks.mjs';

/**
 * @typedef {object} SchemaEntry
 * @property {object} schema JSON Schema。
 * @property {string} capability 这个 schema 服务哪个能力（中文说明）。
 * @property {string} issue 归属的 issue（`#NN`）。
 */

/** @type {Record<string, SchemaEntry>} */
export const SCHEMA_REGISTRY = Object.freeze({
	tasks: {
		schema: TASKS_SCHEMA,
		capability: 'NL 建 / 拆任务（PRD §7.1 的 tasks[]）',
		issue: '#522',
	},
	risk_suggest: {
		schema: RISK_SUGGEST_SCHEMA,
		capability: 'AI 风险建议（PRD §6.5 / §7.3 的 suggestions[]）',
		issue: '#523',
	},
	meeting_summary: {
		schema: MEETING_SUMMARY_SCHEMA,
		capability: '会议纪要总结（PRD §7.5 的 decisions/actions/risks/questions）',
		issue: '#523',
	},
	intent: {
		schema: INTENT_SCHEMA,
		capability: '意图分类（PRD §7.4 的 ③）⇒ 出 {intent, need, query}',
		issue: '#524',
	},
});

/**
 * 按 id 取 schema。
 *
 * @param {string} id schema id。
 * @returns {object|undefined} schema（未登记 ⇒ `undefined`）。
 */
export function getSchema(id) {
	return SCHEMA_REGISTRY[id]?.schema;
}

/**
 * 列出全部已登记的 id。
 *
 * @returns {string[]} id 列表。
 */
export function listSchemaIds() {
	return Object.keys(SCHEMA_REGISTRY);
}

/** 我们认识的 JSON Schema `type`（子集）。 */
const KNOWN_TYPES = new Set([
	'string',
	'number',
	'integer',
	'boolean',
	'object',
	'array',
	'null',
]);

/**
 * 一个内联 schema 能不能用（**最基本的形状检查** ⇒ 挡住“完全不是 schema”的东西）。
 *
 * ⛔ 内联 schema 只给后端/脚本场景（**前端不许用** ⇒ 前端只许传 id）。
 *
 * @param {unknown} schema 内联 schema。
 * @returns {boolean} 能不能用。
 */
export function isUsableSchema(schema) {
	if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
		return false;
	}
	if (schema.type === undefined) {
		// 没有 `type` ⇒ 至少得有 `properties` / `items` / `enum` 之一。
		return (
			(typeof schema.properties === 'object' && schema.properties !== null) ||
			(typeof schema.items === 'object' && schema.items !== null) ||
			Array.isArray(schema.enum)
		);
	}
	if (typeof schema.type === 'string') {
		return KNOWN_TYPES.has(schema.type);
	}
	if (Array.isArray(schema.type)) {
		return schema.type.length > 0 && schema.type.every((item) => KNOWN_TYPES.has(item));
	}
	return false;
}
