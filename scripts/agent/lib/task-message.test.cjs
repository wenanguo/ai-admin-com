/**
 * `scripts/agent/lib/task-message.cjs` 的单元测试（node:test，零依赖、不联网）。
 *
 * ## 为什么要有它
 *
 * 任务消息里的「⛔ 不许」是**踩坑换来的**（子代理连删 7 次 `docs/pm/log.md`、
 * 顺手删掉一整组既有测试）⇒ 这些规矩**必须被测住** ⇒
 * 谁改了它们 ⇒ 这里红 ⇒ 改之前先想清楚。
 *
 * ## 跑法
 *
 * ```bash
 * node --test scripts/agent/*.test.cjs scripts/agent/lib/*.test.cjs
 * ```
 */
const test = require('node:test');
const assert = require('node:assert');

const { FORBIDDEN_RULES, buildTaskMessage } = require('./task-message.cjs');

test('任务消息带上 issue 号', () => {
	const message = buildTaskMessage({ issueNumber: 196, noMerge: false, note: undefined });
	assert.match(message, /issue #196/);
});

test('只开 PR 不合并的措辞在；默认是「CI 绿后合并」', () => {
	const noMerge = buildTaskMessage({ issueNumber: 1, noMerge: true, note: undefined });
	assert.match(noMerge, /只开 PR，不要合并/);
	const auto = buildTaskMessage({ issueNumber: 1, noMerge: false, note: undefined });
	assert.match(auto, /CI 绿后按流程合并/);
	assert.doesNotMatch(auto, /不要合并/);
});

test('⛔ 三条「不许」都在，且各自说清了为什么', () => {
	const message = buildTaskMessage({ issueNumber: 1, noMerge: false, note: undefined });
	assert.match(message, /⛔ \*\*不许动 `docs\/pm\/log\.md`\*\*/);
	assert.match(message, /⛔ \*\*不许删既有测试\*\*/);
	assert.match(message, /⛔ \*\*不许超范围\*\*/);
	// 每条都要带「为什么」⇒ 否则模型会当成空话 ⇒ 断言里有实测痕迹
	assert.match(message, /连删 7 次/);
	assert.match(message, /净丢覆盖/);
	assert.match(message, /范围外的发现/);
});

test('不许动 log.md 那条要说明 log 是 PM 的账本', () => {
	const message = buildTaskMessage({ issueNumber: 1, noMerge: false, note: undefined });
	assert.match(message, /PM 的账本/);
});

test('FORBIDDEN_RULES 恰好三条，且每条非空', () => {
	assert.strictEqual(FORBIDDEN_RULES.length, 3);
	for (const rule of FORBIDDEN_RULES) {
		assert.ok(rule.trim().length > 0);
		assert.match(rule, /不许/);
	}
});

test('给了 note 就附在最后', () => {
	const message = buildTaskMessage({
		issueNumber: 7,
		noMerge: true,
		note: '【本次的具体指令】\n做这三件事',
	});
	assert.match(message, /【本次的具体指令】/);
	assert.match(message, /做这三件事/);
});

test('没给 note 就不会出现那一段', () => {
	const message = buildTaskMessage({ issueNumber: 7, noMerge: false, note: undefined });
	assert.doesNotMatch(message, /【本次的具体指令】/);
});
