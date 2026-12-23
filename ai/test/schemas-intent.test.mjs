/**
 * 单测 —— 意图分类的 schema（issue #524）。
 *
 * 这些是「**前端不许猜**」的出处：
 * 「有哪些意图」·「有哪些上下文词」·「意图分类走哪个 schema id」三件事都必须能查出来。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ERROR_CODES } from '../src/schemas/errors.mjs';
import {
	ASSISTANT_INTENTS,
	CONTEXT_NEEDS,
	INTENT_SCHEMA,
	INTENT_SCHEMA_ID,
} from '../src/schemas/intent.mjs';
import { getSchema, listSchemaIds } from '../src/schemas/registry.mjs';

test('登记表：intent 已登记（前端只许传这个 id）', () => {
	assert.equal(INTENT_SCHEMA_ID, 'intent');
	assert.ok(listSchemaIds().includes('intent'), 'intent 必须在登记表里');
	assert.deepEqual(getSchema('intent'), INTENT_SCHEMA);
});

test('意图词表：7 类（PRD §7.4 的 10 类里，依赖 / 历史 / 文档三类本单不做）', () => {
	assert.deepEqual(ASSISTANT_INTENTS, [
		'progress',
		'owner',
		'risk',
		'workload',
		'summary',
		'sla',
		'suggestion',
	]);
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
	// 每个意图的中文释义都要在描述里出现（否则模型只能猜）
	for (const intent of ASSISTANT_INTENTS) {
		assert.ok(description.includes(intent), `description 里缺意图 ${intent}`);
	}
});

test('错误码：意图分类失败会用到的码都存在', () => {
	for (const code of ['invalid_output', 'llm_unavailable', 'bad_request']) {
		assert.ok(ERROR_CODES[code], `缺错误码 ${code}`);
	}
});
