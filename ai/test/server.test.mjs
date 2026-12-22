/**
 * 单测 —— HTTP 契约（issue #483）。
 *
 * `GET /health` ⇒ `{ ok, dshVersion, model, provider }`
 * `POST /chat` ⇒ `{ ok, reply, model, provider, durationMs }`（回复来自**真模型**，这里注入假的）
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createServer } from '../src/server.mjs';

/** 起一个临时端口的服务（测试不占 3100）。 */
async function withServer(overrides = {}, fn) {
	const chat =
		overrides.chat ??
		(async (message) => ({
			reply: `回声：${message}`,
			model: 'deepseek-v4-flash',
			provider: 'ppu',
			durationMs: 12,
		}));
	const health =
		overrides.health ?? (() => ({ ok: true, dshVersion: '0.2.2-rc.5', model: 'deepseek-v4-flash', provider: 'ppu' }));
	const server = createServer({ chat, health });
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	try {
		await fn(`http://127.0.0.1:${port}`);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

test('GET /health ⇒ 四个字段齐全', async () => {
	await withServer({}, async (base) => {
		const response = await fetch(`${base}/health`);
		assert.equal(response.status, 200);
		const body = await response.json();
		assert.equal(body.ok, true);
		assert.equal(body.dshVersion, '0.2.2-rc.5');
		assert.equal(body.model, 'deepseek-v4-flash');
		assert.equal(body.provider, 'ppu');
	});
});

test('POST /chat ⇒ 返回回复', async () => {
	await withServer({}, async (base) => {
		const response = await fetch(`${base}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '你好' }),
		});
		assert.equal(response.status, 200);
		const body = await response.json();
		assert.equal(body.ok, true);
		assert.equal(body.reply, '回声：你好');
		assert.equal(body.model, 'deepseek-v4-flash');
	});
});

test('POST /chat 缺 message ⇒ 400', async () => {
	await withServer({}, async (base) => {
		const response = await fetch(`${base}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({}),
		});
		assert.equal(response.status, 400);
		const body = await response.json();
		assert.equal(body.ok, false);
		assert.match(body.error, /message/);
	});
});

test('POST /chat 空 message ⇒ 400', async () => {
	await withServer({}, async (base) => {
		const response = await fetch(`${base}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '   ' }),
		});
		assert.equal(response.status, 400);
	});
});

test('POST /chat 非法 JSON ⇒ 400', async () => {
	await withServer({}, async (base) => {
		const response = await fetch(`${base}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{ 不是 json',
		});
		assert.equal(response.status, 400);
	});
});

test('模型失败 ⇒ 502（错误可读）', async () => {
	await withServer(
		{
			chat: async () => {
				throw new Error('dsh 子进程退出了');
			},
		},
		async (base) => {
			const response = await fetch(`${base}/chat`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ message: '你好' }),
			});
			assert.equal(response.status, 502);
			const body = await response.json();
			assert.equal(body.ok, false);
			assert.match(body.error, /dsh 子进程退出了/);
		},
	);
});

test('未知路径 ⇒ 404 · 方法不对 ⇒ 405', async () => {
	await withServer({}, async (base) => {
		assert.equal((await fetch(`${base}/nope`)).status, 404);
		assert.equal((await fetch(`${base}/health`, { method: 'POST' })).status, 405);
		assert.equal(
			(await fetch(`${base}/chat`, { method: 'GET' })).status,
			405,
		);
	});
});
