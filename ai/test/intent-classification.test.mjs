/**
 * 单测 —— **意图分类的整条链路**（issue #524）。
 *
 * ## 它钉死什么
 *
 * 1. **前端只传 schema id**（`'intent'`）⇒ 服务端从**登记册**里取 schema
 *    ⇒ ⇒ 前端**不许**自己内联一份；
 * 2. **一句项目相关的话 ⇒ 能识别出一个意图**（枚举 10 类里的一个）
 *    ⇒ ⇒ 至少 5 类意图有单测记录（这里**覆盖全部 10 类**）；
 * 3. **返回值合规**：`need` 只含词表里的 4 个词 · `query` 是归一化后的问题；
 * 4. ⛔ **模型输出不在枚举里 ⇒ 绝不返回给调用方**（HTTP 422 `invalid_output`）；
 * 5. ⛔ **不认识的 schema id ⇒ 404**（不许悄悄拿一个宽松 schema 上）。
 *
 * ## ⚠️ 关于「模型」：这里是**假模型**（不是真模型实测）
 *
 * 真模型实测需要**凭据**（`DISPATCH_API_KEY` / `DEEPSEEK_API_KEY`）
 * ⇒ 本仓的 CI 与普通开发机**没有凭据** ⇒ **不能**把「模型答得对不对」写成断言。
 *
 * ⇒ 所以这里把「**模型该看到什么**」与「**模型答完之后服务端怎么把关**」拆开：
 * - 「模型该看到什么」⇒ 断言**提示词里带着 10 个意图的名字**（少了 ⇒ 模型只能猜）；
 * - 「模型答完之后怎么把关」⇒ 用**按关键词作答的假模型**跑完整链路
 *   ⇒ ⇒ 登记册 / 提示词 / 解析 / 校验 / HTTP 契约**每一步都被验到**。
 *
 * ⛔ **真模型实测没做**（见 issue #524 的交接文档）⇒ 别把本文件说成「模型准确率测试」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createServer } from '../src/server.mjs';
import { createStructured } from '../src/structured.mjs';
import {
	ASSISTANT_INTENTS,
	CONTEXT_NEEDS,
	SUPPORTED_INTENT_IDS,
} from '../src/schemas/intent.mjs';

/**
 * ⭐ **句子 → 意图**的对照表（**覆盖全部 10 类**）。
 *
 * ⚠️ 这张表**模拟**的是「一个听话的模型」⇒ 用途是**验链路**，不是**测模型**。
 */
const CASES = [
	{ sentence: '这个项目做到哪一步了？', intent: 'progress_query', need: ['project', 'tasks', 'milestones'] },
	{ sentence: '这个任务是谁负责的？', intent: 'owner_query', need: ['project', 'tasks'] },
	{ sentence: '这个项目有哪些风险？', intent: 'risk_query', need: ['project', 'risks'] },
	{ sentence: '每个人手上各有多少任务？', intent: 'workload_query', need: ['project', 'tasks'] },
	{ sentence: '这些任务之间有依赖吗？', intent: 'dependency_query', need: ['tasks'] },
	{ sentence: '这个项目过去改过什么？', intent: 'history_query', need: ['tasks'] },
	{ sentence: '整体情况汇总一下', intent: 'summary_query', need: ['project', 'tasks', 'milestones', 'risks'] },
	{ sentence: '哪些任务已经逾期了？', intent: 'sla_query', need: ['project', 'tasks'] },
	{ sentence: '项目文档里写了什么？', intent: 'document_query', need: ['project'] },
	{ sentence: '接下来该做什么？给点建议', intent: 'suggestion_query', need: ['project', 'tasks', 'milestones', 'risks'] },
];

/**
 * 造一个「按对照表作答」的假模型。
 *
 * @param {string} reply 固定回复（不给 ⇒ 按对照表答）。
 * @returns {{chat: Function, prompts: string[]}} 假模型与它收到的提示词。
 */
function fakeModel(reply) {
	const prompts = [];
	return {
		prompts,
		chat: async (prompt) => {
			prompts.push(prompt);
			if (reply !== undefined) {
				return { reply, model: 'deepseek-v4-flash', provider: 'ppu', durationMs: 1 };
			}
			// 提示词的最后一段是「用户的话：\n<原话>」⇒ 从这里取回那句话。
			const sentence = prompt.split('用户的话：').pop()?.trim() ?? '';
			const hit = CASES.find((item) => item.sentence === sentence);
			assert.ok(hit, `假模型不认识这句话：${sentence}`);
			return {
				reply: JSON.stringify({
					intent: hit.intent,
					need: hit.need,
					query: sentence,
				}),
				model: 'deepseek-v4-flash',
				provider: 'ppu',
				durationMs: 1,
			};
		},
	};
}

/**
 * 起一个临时端口的服务（测试**不占 3100**）。
 *
 * @param {object} options 选项。
 * @param {Function} options.chat 注入的假模型。
 * @param {Function} fn 回调（拿到 base url）。
 * @returns {Promise<void>} 结束。
 */
async function withServer(chat, fn) {
	const structured = createStructured({
		config: { model: 'deepseek-v4-flash', provider: 'ppu' },
		chat,
	});
	const server = createServer({
		chat,
		health: () => ({ ok: true, dshVersion: '0.2.2-rc.5', model: 'deepseek-v4-flash', provider: 'ppu' }),
		structured,
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	try {
		await fn(`http://127.0.0.1:${port}`);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

/**
 * 问一次意图分类。
 *
 * @param {string} base 服务地址。
 * @param {string} message 用户那句话。
 * @returns {Promise<{status: number, body: object}>} 状态码与响应体。
 */
async function classify(base, message) {
	const response = await fetch(`${base}/chat/structured`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ message, schema: 'intent' }),
	});
	return { status: response.status, body: await response.json() };
}

test('一句项目相关的话 ⇒ 能识别出一个意图（10 类全覆盖 ⇒ 远超「至少 5 类」）', async () => {
	const { chat } = fakeModel();
	await withServer(chat, async (base) => {
		for (const item of CASES) {
			const { status, body } = await classify(base, item.sentence);
			assert.equal(status, 200, `${item.sentence} ⇒ 应当成功`);
			assert.equal(body.ok, true);
			assert.equal(body.data.intent, item.intent, `${item.sentence} ⇒ 意图识别不对`);
			// need 只许含词表里的 4 个词
			for (const need of body.data.need) {
				assert.ok(
					CONTEXT_NEEDS.includes(need),
					`${item.sentence} ⇒ need 里有词表外的词：${need}`,
				);
			}
			// query 是归一化后的问题（不许是空的）
			assert.equal(typeof body.data.query, 'string');
			assert.ok(body.data.query.length > 0, `${item.sentence} ⇒ query 是空的`);
		}
	});
});

test('⭐ 识别出的意图必在枚举里（10 类）⇒ 且其中 7 类第一版可用', async () => {
	const { chat } = fakeModel();
	await withServer(chat, async (base) => {
		const seen = new Set();
		for (const item of CASES) {
			const { body } = await classify(base, item.sentence);
			assert.ok(
				ASSISTANT_INTENTS.includes(body.data.intent),
				`不在枚举里：${body.data.intent}`,
			);
			seen.add(body.data.intent);
		}
		// 10 类都被走到了
		assert.equal(seen.size, ASSISTANT_INTENTS.length);
		// 可用的 7 类
		assert.equal(SUPPORTED_INTENT_IDS.length, 7);
	});
});

test('⭐ 提示词里带着全部 10 个意图的名字（模型看得懂每个意图是啥）', async () => {
	const { chat, prompts } = fakeModel();
	await withServer(chat, async (base) => {
		await classify(base, CASES[0].sentence);
		const prompt = prompts[0];
		for (const intent of ASSISTANT_INTENTS) {
			assert.ok(prompt.includes(intent), `提示词里缺意图 ${intent}`);
		}
		// 词表也在
		for (const need of CONTEXT_NEEDS) {
			assert.ok(prompt.includes(need), `提示词里缺上下文词 ${need}`);
		}
	});
});

test('⛔ 模型输出不在枚举里 ⇒ 422 invalid_output（绝不返回给调用方）', async () => {
	const { chat } = fakeModel('{"intent":"totally_made_up","need":[],"query":"x"}');
	await withServer(chat, async (base) => {
		const { status, body } = await classify(base, '随便问问');
		assert.equal(status, 422);
		assert.equal(body.ok, false);
		assert.equal(body.code, 'invalid_output');
		assert.equal(body.data, undefined);
	});
});

test('⛔ need 里有词表外的词 ⇒ 422（不许拼出一个不存在的端点）', async () => {
	const { chat } = fakeModel(
		'{"intent":"progress_query","need":["tasks","meetings"],"query":"进度"}',
	);
	await withServer(chat, async (base) => {
		const { status, body } = await classify(base, '进度');
		assert.equal(status, 422);
		assert.equal(body.code, 'invalid_output');
	});
});

test('⛔ 不认识的 schema id ⇒ 404（前端只许传登记册里的 id）', async () => {
	const { chat } = fakeModel();
	await withServer(chat, async (base) => {
		const response = await fetch(`${base}/chat/structured`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '进度', schema: 'not_registered' }),
		});
		assert.equal(response.status, 404);
		const body = await response.json();
		assert.equal(body.ok, false);
		assert.equal(body.code, 'schema_not_found');
	});
});
