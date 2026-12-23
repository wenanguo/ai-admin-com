/**
 * 单测 —— `risk_suggest` / `meeting_summary` 两个 schema（issue #523）。
 *
 * 钉死四件事：
 * 1. 两个 id 都**登记**进登记表（前端不许猜 ⇒ 登记表是唯一出处）；
 * 2. `category` 只有 PRD §6.5 的五个合法值（枚举）⇒ 建出来的风险字典不认的值进不来；
 * 3. `probability` / `impact` 是 1..5 的整数（`0` / `7` / `3.5` 一律不合规）；
 * 4. **不合规 ⇒ 校验器判红**（⇒ 服务端重试 ⇒ 仍不合规就 422 ⇒ 前端零落库）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ERROR_CODES } from '../src/schemas/errors.mjs';
import { MEETING_SUMMARY_SCHEMA, MEETING_SUMMARY_SCHEMA_ID } from '../src/schemas/meeting_summary.mjs';
import { RISK_CATEGORY_VALUES, RISK_SUGGEST_SCHEMA, RISK_SUGGEST_SCHEMA_ID } from '../src/schemas/risk_suggest.mjs';
import { SCHEMA_REGISTRY, getSchema, listSchemaIds } from '../src/schemas/registry.mjs';
import { validateAgainstSchema } from '../src/schemas/validate.mjs';

test('登记表：risk_suggest / meeting_summary 都已登记', () => {
	assert.equal(RISK_SUGGEST_SCHEMA_ID, 'risk_suggest');
	assert.equal(MEETING_SUMMARY_SCHEMA_ID, 'meeting_summary');
	assert.ok(SCHEMA_REGISTRY.risk_suggest, 'risk_suggest 必须在登记表里');
	assert.ok(SCHEMA_REGISTRY.meeting_summary, 'meeting_summary 必须在登记表里');
	assert.deepEqual(getSchema('risk_suggest'), RISK_SUGGEST_SCHEMA);
	assert.deepEqual(getSchema('meeting_summary'), MEETING_SUMMARY_SCHEMA);
	assert.ok(listSchemaIds().includes('risk_suggest'));
	assert.ok(listSchemaIds().includes('meeting_summary'));
});

test('登记表：#523 的两个条目写清能力与归属', () => {
	assert.equal(SCHEMA_REGISTRY.risk_suggest.issue, '#523');
	assert.equal(SCHEMA_REGISTRY.meeting_summary.issue, '#523');
	assert.ok(SCHEMA_REGISTRY.risk_suggest.capability.length > 0);
	assert.ok(SCHEMA_REGISTRY.meeting_summary.capability.length > 0);
});

test('risk_suggest：字段与 PRD §6.5 一致 · category 是五值枚举', () => {
	const item = RISK_SUGGEST_SCHEMA.properties.suggestions.items;
	const fields = Object.keys(item.properties);
	for (const field of [
		'title',
		'description',
		'category',
		'probability',
		'impact',
		'mitigation_plan',
	]) {
		assert.ok(fields.includes(field), `risk_suggest 缺字段 ${field}`);
	}
	for (const field of ['title', 'category', 'probability', 'impact', 'mitigation_plan']) {
		assert.ok(item.required.includes(field), `${field} 应当是必填`);
	}
	assert.equal(item.additionalProperties, false);
	assert.deepEqual(item.properties.category.enum, [...RISK_CATEGORY_VALUES]);
	assert.equal(item.properties.probability.minimum, 1);
	assert.equal(item.properties.probability.maximum, 5);
	assert.equal(item.properties.impact.minimum, 1);
	assert.equal(item.properties.impact.maximum, 5);
});

test('risk_suggest：合规的建议过 · 不合规的判红', () => {
	const ok = validateAgainstSchema(
		{
			suggestions: [
				{
					title: '第三方接口可能延期',
					description: '供应商说要多两周',
					category: 'schedule',
					probability: 4,
					impact: 3,
					mitigation_plan: '先做降级方案',
				},
			],
		},
		RISK_SUGGEST_SCHEMA,
	);
	assert.equal(ok.ok, true, JSON.stringify(ok.errors));

	// 分类不在五个合法值里 ⇒ 判红（前端拿不到 ⇒ 建不出字典不认的风险）
	const badCategory = validateAgainstSchema(
		{
			suggestions: [
				{
					title: 'x',
					category: '进度',
					probability: 3,
					impact: 3,
					mitigation_plan: 'y',
				},
			],
		},
		RISK_SUGGEST_SCHEMA,
	);
	assert.equal(badCategory.ok, false);

	// 概率越界 ⇒ 判红
	const badScale = validateAgainstSchema(
		{
			suggestions: [
				{
					title: 'x',
					category: 'schedule',
					probability: 7,
					impact: 3,
					mitigation_plan: 'y',
				},
			],
		},
		RISK_SUGGEST_SCHEMA,
	);
	assert.equal(badScale.ok, false);

	// 小数不是整数 ⇒ 判红
	const badFraction = validateAgainstSchema(
		{
			suggestions: [
				{
					title: 'x',
					category: 'schedule',
					probability: 3.5,
					impact: 3,
					mitigation_plan: 'y',
				},
			],
		},
		RISK_SUGGEST_SCHEMA,
	);
	assert.equal(badFraction.ok, false);
});

test('meeting_summary：四段齐全 · 缺一段就判红', () => {
	for (const segment of ['decisions', 'actions', 'risks', 'questions']) {
		assert.ok(
			MEETING_SUMMARY_SCHEMA.properties[segment],
			`meeting_summary 缺 ${segment} 段`,
		);
		assert.ok(
			MEETING_SUMMARY_SCHEMA.required.includes(segment),
			`${segment} 应当是必填`,
		);
	}
	assert.equal(MEETING_SUMMARY_SCHEMA.additionalProperties, false);

	const ok = validateAgainstSchema(
		{
			decisions: [{ text: '先做灰度', owner: '张三', due: '下周五' }],
			actions: [{ text: '补一份压测报告', owner: '李四', priority: 'P1' }],
			risks: [
				{
					text: '灰度期间可能影响老用户',
					category: 'compliance',
					probability: 2,
					impact: 4,
					mitigation_plan: '加开关',
				},
			],
			questions: [{ text: '灰度比例定多少？' }],
		},
		MEETING_SUMMARY_SCHEMA,
	);
	assert.equal(ok.ok, true, JSON.stringify(ok.errors));

	const missing = validateAgainstSchema(
		{ decisions: [], actions: [], risks: [] },
		MEETING_SUMMARY_SCHEMA,
	);
	assert.equal(missing.ok, false);
});

test('meeting_summary：risks 段的分类与概率也卡死', () => {
	const bad = validateAgainstSchema(
		{
			decisions: [],
			actions: [],
			risks: [
				{
					text: 'x',
					category: 'unknown-kind',
					probability: 3,
					impact: 3,
				},
			],
			questions: [],
		},
		MEETING_SUMMARY_SCHEMA,
	);
	assert.equal(bad.ok, false);
});

test('错误码：不合法输出走 invalid_output（前端据此零落库）', () => {
	assert.equal(ERROR_CODES.invalid_output, 'invalid_output');
});
