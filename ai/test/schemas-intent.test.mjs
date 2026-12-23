/**
 * 单测 —— 意图分类的 schema（issue #524）。
 *
 * 这些是「**前端不许猜**」的出处：
 * 「有哪些意图」·「哪些第一版可用」·「有哪些上下文词」·「意图分类走哪个 schema id」四件事都必须能查出来。
 *
 * ⭐ 口径（需求人员 2026-12-23 裁定）：**枚举按 PRD 建全 10 类**，
 * 其中**第一版可用 7 类**（缺的 3 类标 `supported: false`）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ERROR_CODES } from '../src/schemas/errors.mjs';
import {
	ASSISTANT_INTENT_META,
	ASSISTANT_INTENTS,
	CONTEXT_NEEDS,
	INTENT_SCHEMA,
	INTENT_SCHEMA_ID,
	SUPPORTED_INTENT_IDS,
} from '../src/schemas/intent.mjs';
import { getSchema, listSchemaIds } from '../src/schemas/registry.mjs';

test('登记表：intent 已登记（前端只许传这个 id）', () => {
	assert.equal(INTENT_SCHEMA_ID, 'intent');
	assert.ok(listSchemaIds().includes('intent'), 'intent 必须在登记表里');
	assert.deepEqual(getSchema('intent'), INTENT_SCHEMA);
});

test('意图枚举：PRD §7.4 的 10 类一次建全（不许砍成 7 个）', () => {
	assert.deepEqual(ASSISTANT_INTENTS, [
		'progress_query',
		'owner_query',
		'risk_query',
		'workload_query',
		'dependency_query',
		'history_query',
		'summary_query',
		'sla_query',
		'document_query',
		'suggestion_query',
	]);
});

test('第一版可用 7 类（缺的 3 类数据源不在本仓）', () => {
	assert.deepEqual(SUPPORTED_INTENT_IDS, [
		'progress_query',
		'owner_query',
		'risk_query',
		'workload_query',
		'summary_query',
		'sla_query',
		'suggestion_query',
	]);
	// 不可用的三类：依赖 / 历史 / 文档
	const unsupported = ASSISTANT_INTENT_META.filter((item) => !item.supported);
	assert.deepEqual(
		unsupported.map((item) => item.id),
		['dependency_query', 'history_query', 'document_query'],
	);
});

test('每个意图都有中文界面文案（owner 的界面文案是「负责人查询」）', () => {
	for (const item of ASSISTANT_INTENT_META) {
		assert.equal(typeof item.label, 'string');
		assert.ok(item.label.length > 0, `${item.id} 缺文案`);
		assert.match(item.label, /[一-鿿]/, `${item.id} 的文案不是中文`);
	}
	const owner = ASSISTANT_INTENT_META.find((item) => item.id === 'owner_query');
	assert.equal(owner?.label, '负责人查询');
});

test('上下文词表：4 个（与前端取数函数一一对应）', () => {
	assert.deepEqual(CONTEXT_NEEDS, ['project', 'tasks', 'milestones', 'risks']);
});

test('intent schema：三个字段与契约一致', () => {
	assert.deepEqual(INTENT_SCHEMA.required, ['intent', 'need', 'query']);
	assert.equal(INTENT_SCHEMA.additionalProperties, false);

	const properties = INTENT_SCHEMA.properties;
	assert.equal(properties.intent.type, 'string');
	assert.equal(properties.query.type, 'string');
	assert.equal(properties.need.type, 'array');
});

test('intent schema：枚举与词表逐字一致（不许漂移）', () => {
	assert.deepEqual(
		INTENT_SCHEMA.properties.intent.enum,
		ASSISTANT_INTENTS,
		'intent 的 enum 必须与 ASSISTANT_INTENTS 一致',
	);
	assert.deepEqual(
		INTENT_SCHEMA.properties.need.items.enum,
		CONTEXT_NEEDS,
		'need 的 enum 必须与 CONTEXT_NEEDS 一致',
	);
});

test('intent schema：带 description（模型要看得懂每个意图是什么意思）', () => {
	const description = INTENT_SCHEMA.properties.intent.description;
	assert.equal(typeof description, 'string');
	assert.ok(description.length > 0, 'intent 的 description 不能是空的');
	// 每个意图都要在描述里出现（否则模型只能猜）
	for (const intent of ASSISTANT_INTENTS) {
		assert.ok(description.includes(intent), `description 里缺意图 ${intent}`);
	}
});

test('错误码：意图分类失败会用到的码都存在', () => {
	for (const code of ['invalid_output', 'llm_unavailable', 'bad_request']) {
		assert.ok(ERROR_CODES[code], `缺错误码 ${code}`);
	}
});
