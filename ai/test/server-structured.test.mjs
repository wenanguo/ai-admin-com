/**
 * 单测 —— `POST /chat/structured` 的 HTTP 契约（issue #521）。
 *
 * ⛔ 核心：**不合规的输出绝不返回** ⇒ `422 invalid_output` 且响应体里**没有** `data`。
 * ⛔ 既有端点（`/chat` · `/health`）**一字不改** ⇒ 本文件也顺带钉住它们没坏。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createServer } from '../src/server.mjs';

/**
 * 起一个临时端口的服务。
 *
 * @param {object} overrides 覆盖（`structured` / `chat` / `health`）。
 * @param {(base: string) => Promise<void>} fn 测试体。
 */
async function withServer(overrides, fn) {
	const structured =
		overrides.structured ??
		(async () => ({
			data: { tasks: [{ title: '写代码' }] },
			model: 'deepseek-v4-flash',
			provider: 'ppu',
			durationMs: 12,
		}));
	const chat =
		overrides.chat ??
		(async (message) => ({
			reply: `回声：${message}`,
			model: 'deepseek-v4-flash',
			provider: 'ppu',
			durationMs: 12,
		}));
	const health =
		overrides.health ??
		(() => ({ ok: true, dshVersion: '0.2.2-rc.5', model: 'deepseek-v4-flash', provider: 'ppu' }));
	const server = createServer({ chat, structured, health });
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	try {
		await fn(`http://127.0.0.1:${port}`);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

/**
 * 发一个 `/chat/structured` 请求。
 *
 * @param {string} base 基地址。
 * @param {unknown} body 请求体。
 * @returns {Promise<{status: number, body: object}>} 响应。
 */
async function post(base, body) {
	const response = await fetch(`${base}/chat/structured`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: typeof body === 'string' ? body : JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
}

test('成功 ⇒ 200 + data + model + provider + durationMs', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '拆一下任务', schema: 'tasks' });
		assert.equal(status, 200);
		assert.equal(body.ok, true);
		assert.deepEqual(body.data, { tasks: [{ title: '写代码' }] });
		assert.equal(body.model, 'deepseek-v4-flash');
		assert.equal(body.provider, 'ppu');
		assert.equal(typeof body.durationMs, 'number');
	});
});

test('内联 schema ⇒ 也走同一条路', async () => {
	let received = null;
	await withServer(
		{
			structured: async (_message, schema) => {
				received = schema;
				return { data: { ok: 1 }, model: 'm', provider: 'p', durationMs: 1 };
			},
		},
		async (base) => {
			const { status } = await post(base, {
				message: '问题',
				schema: { type: 'object', properties: { ok: { type: 'number' } } },
			});
			assert.equal(status, 200);
			assert.equal(received.type, 'object');
		},
	);
});

test('缺 message ⇒ 400 bad_request', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { schema: 'tasks' });
		assert.equal(status, 400);
		assert.equal(body.ok, false);
		assert.equal(body.code, 'bad_request');
		assert.match(body.error, /[一-鿿]/);
	});
});

test('缺 schema ⇒ 400 bad_request', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '问题' });
		assert.equal(status, 400);
		assert.equal(body.code, 'bad_request');
	});
});

test('schema 是数字 ⇒ 400 bad_request', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '问题', schema: 42 });
		assert.equal(status, 400);
		assert.equal(body.code, 'bad_request');
	});
});

test('请求体不是合法 JSON ⇒ 400 bad_request', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, '{ 不是 json');
		assert.equal(status, 400);
		assert.equal(body.code, 'bad_request');
	});
});

test('schema 是空字符串 ⇒ 400 bad_request（等同「缺 schema」）', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '问题', schema: '   ' });
		assert.equal(status, 400);
		assert.equal(body.code, 'bad_request');
	});
});

test('未登记的 schema id ⇒ 404 schema_not_found', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '问题', schema: 'nope' });
		assert.equal(status, 404);
		assert.equal(body.ok, false);
		assert.equal(body.code, 'schema_not_found');
		assert.match(body.error, /[一-鿿]/);
	});
});

test('内联 schema 不合法 ⇒ 400 bad_request', async () => {
	await withServer({}, async (base) => {
		const { status, body } = await post(base, { message: '问题', schema: { type: 'nonsense' } });
		assert.equal(status, 400);
		assert.equal(body.code, 'bad_request');
	});
});

test('模型不可用 ⇒ 502 llm_unavailable', async () => {
	await withServer(
		{
			structured: async () => {
				const error = new Error('模型暂时不可用（调用失败）');
				error.code = 'llm_unavailable';
				throw error;
			},
		},
		async (base) => {
			const { status, body } = await post(base, { message: '问题', schema: 'tasks' });
			assert.equal(status, 502);
			assert.equal(body.code, 'llm_unavailable');
			assert.match(body.error, /[一-鿿]/);
		},
	);
});

test('超时 ⇒ 504 timeout', async () => {
	await withServer(
		{
			structured: async () => {
				const error = new Error('模型响应超时');
				error.code = 'timeout';
				throw error;
			},
		},
		async (base) => {
			const { status, body } = await post(base, { message: '问题', schema: 'tasks' });
			assert.equal(status, 504);
			assert.equal(body.code, 'timeout');
		},
	);
});

test('输出不合规且重试用尽 ⇒ 422 invalid_output ⇒ 响应体里没有 data', async () => {
	await withServer(
		{
			structured: async () => {
				const error = new Error('模型这次没有给出符合要求的结果');
				error.code = 'invalid_output';
				throw error;
			},
		},
		async (base) => {
			const { status, body } = await post(base, { message: '问题', schema: 'tasks' });
			assert.equal(status, 422);
			assert.equal(body.ok, false);
			assert.equal(body.code, 'invalid_output');
			assert.equal(body.data, undefined, '⛔ 不合规的输出绝不返回');
			assert.match(body.error, /[一-鿿]/);
		},
	);
});

test('方法不对 ⇒ 405', async () => {
	await withServer({}, async (base) => {
		assert.equal((await fetch(`${base}/chat/structured`, { method: 'GET' })).status, 405);
	});
});

test('既有端点没坏：/health 仍 200 · /chat 仍按原契约', async () => {
	await withServer({}, async (base) => {
		const health = await fetch(`${base}/health`);
		assert.equal(health.status, 200);
		const healthBody = await health.json();
		assert.equal(healthBody.ok, true);
		assert.equal(healthBody.dshVersion, '0.2.2-rc.5');
		assert.equal(healthBody.model, 'deepseek-v4-flash');
		assert.equal(healthBody.provider, 'ppu');

		const chat = await fetch(`${base}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '你好' }),
		});
		assert.equal(chat.status, 200);
		const chatBody = await chat.json();
		assert.equal(chatBody.ok, true);
		assert.equal(chatBody.reply, '回声：你好');
	});
});
