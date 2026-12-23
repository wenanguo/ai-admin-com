/**
 * 单测 —— schema 登记表 / `tasks` schema / 错误码常量（issue #521）。
 *
 * 这些是「**前端不许猜**」的出处 ⇒ 登记表必须能回答：
 * 「哪个能力用哪个 id」+「这个 id 的 schema 长什么样」+「错误码有哪些」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ERROR_CODES, errorText } from '../src/schemas/errors.mjs';
import { SCHEMA_REGISTRY, getSchema, listSchemaIds } from '../src/schemas/registry.mjs';
import { TASKS_SCHEMA, TASKS_SCHEMA_ID } from '../src/schemas/tasks.mjs';

test('登记表：tasks 已登记 · 未登记的 id 取不到', () => {
	assert.equal(TASKS_SCHEMA_ID, 'tasks');
	assert.ok(SCHEMA_REGISTRY.tasks, 'tasks 必须在登记表里');
	assert.deepEqual(getSchema('tasks'), TASKS_SCHEMA);
	assert.equal(getSchema('nope'), undefined);
	assert.ok(listSchemaIds().includes('tasks'));
});

test('登记表：每个 id 写清它对应哪个能力（前端不许猜）', () => {
	for (const [id, entry] of Object.entries(SCHEMA_REGISTRY)) {
		assert.equal(typeof entry.capability, 'string', `${id} 缺 capability`);
		assert.ok(entry.capability.length > 0, `${id} 的 capability 是空的`);
		assert.match(entry.issue, /^#\d+$/, `${id} 的 issue 必须是 #NN 的形状`);
		assert.ok(entry.schema, `${id} 缺 schema`);
	}
});

test('tasks schema：字段与 PRD §7.1 一致', () => {
	const item = TASKS_SCHEMA.properties.tasks.items;
	const fields = Object.keys(item.properties);
	for (const field of [
		'title',
		'description',
		'type',
		'priority',
		'estimate_hours',
		'labels',
		'assignee_hint',
		'dependencies',
	]) {
		assert.ok(fields.includes(field), `tasks schema 缺字段 ${field}`);
	}
	assert.ok(item.required.includes('title'));
	assert.ok(item.required.includes('description'));
	assert.equal(item.additionalProperties, false);
	assert.equal(TASKS_SCHEMA.properties.tasks.type, 'array');
});

test('错误码：五个码齐全 · 每个都有可读中文', () => {
	const expected = [
		'bad_request',
		'schema_not_found',
		'invalid_output',
		'llm_unavailable',
		'timeout',
	];
	for (const code of expected) {
		assert.ok(ERROR_CODES[code], `缺错误码 ${code}`);
		const text = errorText(code);
		assert.equal(typeof text, 'string');
		assert.ok(text.length > 0, `${code} 没有文案`);
		// 中文文案 ⇒ 至少含一个非 ASCII 的中文字符。
		assert.match(text, /[一-鿿]/, `${code} 的文案不是中文`);
	}
});
