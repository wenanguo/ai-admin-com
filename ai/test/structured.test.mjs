/**
 * 单测 —— 结构化输出那一层（issue #521）。
 *
 * 流程：**提示词约束 → 剥围栏 → 解析 → 校验 → 有限重试**。
 *
 * ⛔ 关键性质：**不合规的输出绝不返回给调用方** ⇒ 一直不合规 ⇒ 抛 `invalid_output`。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StructuredError, createStructured } from '../src/structured.mjs';

/** 一份能用的 schema（测试用 ⇒ 简化版）。 */
const SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['answer'],
	properties: { answer: { type: 'string' } },
};

/**
 * 造一个 `chat` 假身：按次序返回给定的回复。
 *
 * @param {string[]} replies 依次返回的回复。
 * @returns {{chat: Function, prompts: string[]}} 假身与收到的提示词。
 */
function fakeChat(replies) {
	const prompts = [];
	let index = 0;
	return {
		prompts,
		chat: async (message) => {
			prompts.push(message);
			const reply = replies[Math.min(index, replies.length - 1)];
			index += 1;
			return { reply, model: 'deepseek-v4-flash', provider: 'ppu', durationMs: 1 };
		},
	};
}

/** 造一个 structured 服务（注入假 chat）。 */
function makeStructured(replies, options = {}) {
	const { chat, prompts } = fakeChat(replies);
	const structured = createStructured({
		config: { model: 'deepseek-v4-flash', provider: 'ppu' },
		chat,
		...options,
	});
	return { structured, prompts };
}

test('合法输出 ⇒ 返回 data', async () => {
	const { structured } = makeStructured(['{"answer":"42"}']);
	const result = await structured('问题', SCHEMA);
	assert.deepEqual(result.data, { answer: '42' });
	assert.equal(result.model, 'deepseek-v4-flash');
	assert.equal(result.provider, 'ppu');
	assert.equal(typeof result.durationMs, 'number');
});

test('输出带 ```json 围栏 ⇒ 剥掉后解析成功', async () => {
	const { structured } = makeStructured(['```json\n{"answer":"42"}\n```']);
	const result = await structured('问题', SCHEMA);
	assert.deepEqual(result.data, { answer: '42' });
});

test('输出带裸 ``` 围栏 ⇒ 剥掉后解析成功', async () => {
	const { structured } = makeStructured(['```\n{"answer":"42"}\n```']);
	const result = await structured('问题', SCHEMA);
	assert.deepEqual(result.data, { answer: '42' });
});

test('输出前后有多余空白 ⇒ 照样解析成功', async () => {
	const { structured } = makeStructured(['  \n {"answer":"42"}  \n ']);
	const result = await structured('问题', SCHEMA);
	assert.deepEqual(result.data, { answer: '42' });
});

test('输出完全不是 JSON ⇒ invalid_output', async () => {
	const { structured } = makeStructured(['今天天气不错。']);
	await assert.rejects(
		() => structured('问题', SCHEMA),
		(error) => {
			assert.ok(error instanceof StructuredError);
			assert.equal(error.code, 'invalid_output');
			return true;
		},
	);
});

test('输出是 JSON 但不合 schema ⇒ invalid_output（绝不返回不合规数据）', async () => {
	const { structured } = makeStructured(['{"answer": 42}']);
	await assert.rejects(
		() => structured('问题', SCHEMA),
		(error) => {
			assert.equal(error.code, 'invalid_output');
			// ⛔ 用户文案只给可读中文 ⇒ 细节在 detail（只进日志）。
			assert.doesNotMatch(error.message, /answer/);
			assert.match(error.detail, /answer/);
			return true;
		},
	);
});

test('第一次不合规、第二次合规 ⇒ 成功，且第二次的提示词带着上次的错误', async () => {
	const { structured, prompts } = makeStructured(['{"answer": 42}', '{"answer":"42"}']);
	const result = await structured('问题', SCHEMA);
	assert.deepEqual(result.data, { answer: '42' });
	assert.equal(prompts.length, 2);
	assert.match(prompts[1], /answer/);
	assert.match(prompts[1], /期望 string/);
});

test('一直不合规 ⇒ 重试到用尽 ⇒ invalid_output（默认 3 次尝试）', async () => {
	const { structured, prompts } = makeStructured(['{"answer": 42}']);
	await assert.rejects(
		() => structured('问题', SCHEMA),
		(error) => {
			assert.equal(error.code, 'invalid_output');
			return true;
		},
	);
	assert.equal(prompts.length, 3, '默认应重试 2 次 ⇒ 共 3 次尝试');
});

test('maxRetries: 0 ⇒ 只调 1 次', async () => {
	const { structured, prompts } = makeStructured(['{"answer": 42}'], { maxRetries: 0 });
	await assert.rejects(() => structured('问题', SCHEMA));
	assert.equal(prompts.length, 1);
});

test('模型不可用（chat 抛错）⇒ llm_unavailable', async () => {
	const structured = createStructured({
		config: { model: 'deepseek-v4-flash', provider: 'ppu' },
		chat: async () => {
			throw new Error('dsh 子进程退出了');
		},
	});
	await assert.rejects(
		() => structured('问题', SCHEMA),
		(error) => {
			assert.equal(error.code, 'llm_unavailable');
			return true;
		},
	);
});

test('超时 ⇒ timeout', async () => {
	const structured = createStructured({
		config: { model: 'deepseek-v4-flash', provider: 'ppu' },
		chat: () => new Promise(() => {}),
		timeoutMs: 30,
	});
	await assert.rejects(
		() => structured('问题', SCHEMA),
		(error) => {
			assert.equal(error.code, 'timeout');
			return true;
		},
	);
});

test('提示词里带上了 schema ⇒ 模型知道要按什么形状回', async () => {
	const { structured, prompts } = makeStructured(['{"answer":"42"}']);
	await structured('问题', SCHEMA);
	assert.match(prompts[0], /answer/);
	assert.match(prompts[0], /JSON/);
});
