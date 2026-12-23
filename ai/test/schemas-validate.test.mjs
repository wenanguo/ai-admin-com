/**
 * 单测 —— 自研 JSON Schema 子集校验器（issue #521）。
 *
 * ## 为什么要交叉验证
 *
 * 校验器是**自己写的** ⇒ 「不合规的输出被挡住」这件事本身需要一个**外部基准**
 * ⇒ 用 `ajv`（**只进 devDependencies** ⇒ 运行时零依赖）喂**同一组测试向量**
 * ⇒ 断言两者判定**一致**。
 *
 * ⚠️ 这组向量固化在仓里（`ai/test/fixtures/json-schema-vectors.json`）⇒ 不许只在本地跑过就算数。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { validateAgainstSchema } from '../src/schemas/validate.mjs';

/** 向量文件（固化在仓里）。 */
const VECTORS = JSON.parse(
	readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'json-schema-vectors.json'), 'utf8'),
);

/**
 * ajv（**开发期专用** ⇒ 运行时不许 import）。
 *
 * @returns {{compile: Function}} ajv 实例。
 */
function createAjv() {
	// ⚠️ 动态 require ⇒ ESM 里 import 会把 ajv 拖进模块图（这里只是开发期测试 ⇒ 无妨）。
	const require = createRequire(import.meta.url);
	const Ajv = require('ajv');
	return new Ajv({ allErrors: true, strict: false });
}

test('校验器：合规对象通过', () => {
	const result = validateAgainstSchema({ title: '写代码', count: 3 }, {
		type: 'object',
		additionalProperties: false,
		required: ['title', 'count'],
		properties: { title: { type: 'string' }, count: { type: 'integer', minimum: 0 } },
	});
	assert.equal(result.ok, true);
	assert.deepEqual(result.errors, []);
});

test('校验器：缺字段 ⇒ 报错且说清哪里缺了', () => {
	const result = validateAgainstSchema({ title: '写代码' }, {
		type: 'object',
		required: ['title', 'count'],
		properties: { title: { type: 'string' }, count: { type: 'integer' } },
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors.length, 1);
	assert.match(result.errors[0], /count/);
	assert.match(result.errors[0], /缺/);
});

test('校验器：类型错 ⇒ 报错里有字段路径与期望类型', () => {
	const result = validateAgainstSchema(
		{ tasks: [{ title: 'a', estimate_hours: '2' }] },
		{
			type: 'object',
			properties: {
				tasks: {
					type: 'array',
					items: {
						type: 'object',
						properties: { estimate_hours: { type: 'number' } },
					},
				},
			},
		},
	);
	assert.equal(result.ok, false);
	assert.equal(result.errors.length, 1);
	assert.match(result.errors[0], /tasks\[0\]\.estimate_hours/);
	assert.match(result.errors[0], /期望 number/);
	assert.match(result.errors[0], /实际是 string/);
});

test('校验器：多余字段 ⇒ 被 additionalProperties:false 挡住', () => {
	const result = validateAgainstSchema({ title: 'a', foo: 1 }, {
		type: 'object',
		additionalProperties: false,
		properties: { title: { type: 'string' } },
	});
	assert.equal(result.ok, false);
	assert.match(result.errors[0], /多了字段/);
	assert.match(result.errors[0], /foo/);
});

test('校验器：枚举越界 ⇒ 列出可选值', () => {
	const result = validateAgainstSchema({ priority: 'urgent' }, {
		type: 'object',
		properties: { priority: { type: 'string', enum: ['low', 'medium', 'high'] } },
	});
	assert.equal(result.ok, false);
	assert.match(result.errors[0], /priority/);
	assert.match(result.errors[0], /可选/);
});

test('校验器：nullable ⇒ null 合法 / 类型错仍被拒', () => {
	const schema = {
		type: 'object',
		required: ['estimate_hours'],
		properties: { estimate_hours: { type: 'number', nullable: true } },
	};
	assert.equal(validateAgainstSchema({ estimate_hours: null }, schema).ok, true);
	assert.equal(validateAgainstSchema({ estimate_hours: 2.5 }, schema).ok, true);
	assert.equal(validateAgainstSchema({ estimate_hours: '2.5' }, schema).ok, false);
});

test('校验器：minimum / maximum', () => {
	const schema = {
		type: 'object',
		properties: { count: { type: 'number', minimum: 0, maximum: 10 } },
	};
	assert.equal(validateAgainstSchema({ count: 5 }, schema).ok, true);
	assert.equal(validateAgainstSchema({ count: -1 }, schema).ok, false);
	assert.equal(validateAgainstSchema({ count: 11 }, schema).ok, false);
});

test('校验器：integer 不接受小数', () => {
	const schema = { type: 'object', properties: { count: { type: 'integer' } } };
	assert.equal(validateAgainstSchema({ count: 3 }, schema).ok, true);
	assert.equal(validateAgainstSchema({ count: 3.5 }, schema).ok, false);
});

test('校验器：boolean / null 类型', () => {
	const schema = {
		type: 'object',
		properties: { flag: { type: 'boolean' }, nothing: { type: 'null' } },
	};
	assert.equal(validateAgainstSchema({ flag: true, nothing: null }, schema).ok, true);
	assert.equal(validateAgainstSchema({ flag: 'true', nothing: null }, schema).ok, false);
	assert.equal(validateAgainstSchema({ flag: true, nothing: 0 }, schema).ok, false);
});

// ── ⭐ 交叉验证（自研 vs ajv）────────────────────────────────────────────

test('⭐ 交叉验证：同一组向量 ⇒ 自研校验器与 ajv 判定一致', () => {
	const ajv = createAjv();
	assert.ok(Array.isArray(VECTORS.vectors) && VECTORS.vectors.length > 0, '向量文件不能是空的');

	for (const vector of VECTORS.vectors) {
		const mine = validateAgainstSchema(vector.value, vector.schema);
		const validate = ajv.compile(vector.schema);
		const ajvOk = validate(vector.value);
		assert.equal(
			mine.ok,
			ajvOk,
			`判定不一致（向量「${vector.name}」）：自研 ${mine.ok} ≠ ajv ${ajvOk}（ajv 报错：${JSON.stringify(validate.errors)}）`,
		);
		// 向量自身声明的期望也要被满足（向量文件本身不许写错）。
		assert.equal(mine.ok, vector.valid, `向量「${vector.name}」的 valid 标注与自研判定不符`);
	}
});
