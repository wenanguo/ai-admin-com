/**
 * 单测 —— 模型清单（issue #635）。
 *
 * 覆盖：
 * - 解析 provider 补丁 YAML 里的 `models:` 段（id / contextWindow / maxTokens）；
 * - **两份补丁的清单必须逐条一致**（改一份忘了另一份 ⇒ 红）；
 * - **缺省的 `AI_MODEL` 必须在清单里**（默认模型漂移出清单 ⇒ 红 ⇒ 启动会失败）；
 * - 选了清单外的模型 ⇒ **启动即失败**（可读错误 + 列出清单）。
 *
 * ⛔ 断言里**不许出现 key 字面量**。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { DEFAULTS } from '../src/config.mjs';
import {
	assertModelDeclared,
	formatModelIds,
	parseDeclaredModels,
	readDeclaredModels,
} from '../src/models.mjs';

const AI_ROOT = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** 读补丁文件。 */
function readPatch(name) {
	return readFileSync(join(AI_ROOT, 'profiles', name), 'utf8');
}

test('解析 `models:` 段 ⇒ 得到 id / contextWindow / maxTokens', () => {
	const declared = parseDeclaredModels(readPatch('provider.patch.yml'));
	assert.ok(declared.length >= 2, '至少要声明两个模型（多模型才能自由切）');
	for (const model of declared) {
		assert.match(model.id, /^[A-Za-z0-9._-]+$/, `模型 id 不合法：${model.id}`);
		assert.equal(typeof model.contextWindow, 'number', `${model.id} 缺 contextWindow`);
		assert.equal(typeof model.maxTokens, 'number', `${model.id} 缺 maxTokens`);
	}
});

test('两份补丁的模型清单逐条一致（改一份忘了另一份 ⇒ 红）', () => {
	const modify = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.patch.yml'));
	const insert = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.insert.patch.yml'));
	assert.deepEqual(
		modify.map((m) => m.id),
		insert.map((m) => m.id),
		'provider.patch.yml 与 provider.insert.patch.yml 的模型清单必须一样',
	);
});

test('缺省的 AI_MODEL 在模型清单里（默认模型漂移 ⇒ 启动就失败 ⇒ 这里先红）', () => {
	const declared = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.patch.yml'));
	assert.ok(
		declared.some((model) => model.id === DEFAULTS.model),
		`缺省模型 ${DEFAULTS.model} 不在清单里（清单：${formatModelIds(declared)}）`,
	);
});

test('清单里的模型都能被选中（断言不抛）', () => {
	const declared = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.patch.yml'));
	for (const model of declared) {
		assert.doesNotThrow(() => assertModelDeclared(declared, model.id, 'provider.patch.yml'));
	}
});

test('选了清单外的模型 ⇒ 启动即失败（错误里带模型名 + 清单）', () => {
	const declared = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.patch.yml'));
	assert.throws(
		() => assertModelDeclared(declared, 'no-such-model', 'provider.patch.yml'),
		/no-such-model/,
	);
	assert.throws(
		() => assertModelDeclared(declared, 'no-such-model', 'provider.patch.yml'),
		new RegExp(formatModelIds(declared).split(' / ')[0]),
		'错误里要列出清单',
	);
	assert.throws(
		() => assertModelDeclared(declared, 'no-such-model', 'provider.patch.yml'),
		/provider\.patch\.yml/,
		'错误里要指出清单在哪个文件',
	);
});

test('清单是空的 ⇒ 照样抛可读错误（不许静默放行）', () => {
	assert.throws(() => assertModelDeclared([], 'any', 'provider.patch.yml'), /清单是空的/);
});

test('没有 models: 段的 YAML ⇒ 解析出空清单', () => {
	assert.deepEqual(parseDeclaredModels('providers:\n  ppu:\n    api: openai-completions\n'), []);
});

test('解析器不把别的键当成模型（只认 `- id:` 开头的条目）', () => {
	const declared = parseDeclaredModels(
		['models:', '  - id: a', '    contextWindow: 10', '  - notAnId: b', '  - id: c'].join('\n'),
	);
	assert.deepEqual(
		declared.map((m) => m.id),
		['a', 'c'],
	);
});
