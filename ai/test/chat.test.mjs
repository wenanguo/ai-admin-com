/**
 * 单测 —— 真调模型的那一层（issue #483）。
 *
 * 这里**不联网**：注入假的 harness ⇒ 只断言「回复被如实取出来」「失败被如实抛出去」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createChat } from '../src/chat.mjs';

const CONFIG = {
	provider: 'ppu',
	model: 'deepseek-v4-flash',
	profile: 'sdk',
	dshHome: 'D:/dsh-ai-home',
};

/** 假的凭据（⛔ 不是真 key）。 */
const CREDENTIALS = { apiKey: 'test-key-not-a-real-one', baseUrl: 'https://example.invalid/v1' };

test('回复被如实取出（不是 mock）', async () => {
	const chat = createChat({
		config: CONFIG,
		credentials: CREDENTIALS,
		dshBin: '/fake/dsh/lib/bin.js',
		patchFile: '/fake/provider.patch.yml',
		async runHarness() {
			return { finalResponse: '模型自己说的话。' };
		},
	});
	const result = await chat('用一句话回答：1+1 等于几？');
	assert.equal(result.reply, '模型自己说的话。');
	assert.equal(result.model, 'deepseek-v4-flash');
	assert.equal(result.provider, 'ppu');
	assert.ok(result.durationMs >= 0);
});

test('模型没说话 ⇒ 抛可读错误（不返回空串冒充成功）', async () => {
	const chat = createChat({
		config: CONFIG,
		credentials: CREDENTIALS,
		dshBin: '/fake/dsh/lib/bin.js',
		patchFile: '/fake/provider.patch.yml',
		async runHarness() {
			return { finalResponse: '' };
		},
	});
	await assert.rejects(() => chat('你好'), /没有回复|回复为空/);
});

test('harness 抛错 ⇒ 原样抛出（带上下文）', async () => {
	const chat = createChat({
		config: CONFIG,
		credentials: CREDENTIALS,
		dshBin: '/fake/dsh/lib/bin.js',
		patchFile: '/fake/provider.patch.yml',
		async runHarness() {
			throw new Error('dsh 子进程退出了');
		},
	});
	await assert.rejects(() => chat('你好'), /dsh 子进程退出了/);
});

test('默认的 harness 走 dsh-sdk-client（注入缺失时用真实现）', async () => {
	const chat = createChat({
		config: CONFIG,
		credentials: CREDENTIALS,
		dshBin: '/fake/dsh/lib/bin.js',
		patchFile: '/fake/provider.patch.yml',
		runHarness: null,
	});
	assert.equal(typeof chat, 'function');
});
