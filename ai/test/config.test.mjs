/**
 * 单测 —— 配置与纪律（issue #483）。
 *
 * 覆盖：端口纪律（禁占端口 · 不许 0.0.0.0）· DSH_HOME 纪律（必须显式 · 不许碰主人 dsh home）·
 * 模型路由的缺省值。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { FORBIDDEN_PORTS, REPO_ROOT, loadConfig } from '../src/config.mjs';

test('默认：只监听 127.0.0.1:3100', () => {
	const config = loadConfig({});
	assert.equal(config.host, '127.0.0.1');
	assert.equal(config.port, 3100);
});

test('AI_PORT 可配', () => {
	assert.equal(loadConfig({ AI_PORT: '3131' }).port, 3131);
});

test('⛔ 禁占的端口直接拒绝（8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514）', () => {
	for (const port of [8010, 8011, 8001, 3000, 3200, 3400, 3800, 3514]) {
		assert.throws(
			() => loadConfig({ AI_PORT: String(port) }),
			/端口/,
			`端口 ${port} 应当被拒绝`,
		);
	}
	assert.deepEqual(
		[...FORBIDDEN_PORTS].sort((a, b) => a - b),
		[3000, 3200, 3400, 3514, 3800, 8001, 8010, 8011],
	);
});

test('⛔ 不许监听 0.0.0.0', () => {
	assert.throws(() => loadConfig({ AI_HOST: '0.0.0.0' }), /0\.0\.0\.0/);
	assert.throws(() => loadConfig({ AI_HOST: '::' }), /0\.0\.0\.0|::/);
});

test('端口必须是合法数字', () => {
	assert.throws(() => loadConfig({ AI_PORT: 'abc' }), /端口/);
	assert.throws(() => loadConfig({ AI_PORT: '70000' }), /端口/);
});

test('⭐ DSH_HOME 必须显式（缺省落在 D 盘 · 不是 dsh 的默认 home）', () => {
	const config = loadConfig({});
	assert.ok(config.dshHome, 'dshHome 必须有值');
	assert.notEqual(
		config.dshHome.toLowerCase(),
		join(homedir(), '.dsh').toLowerCase(),
		'不许落在主人的 dsh home',
	);
});

test('AI_DSH_HOME 可配', () => {
	assert.equal(loadConfig({ AI_DSH_HOME: 'D:/dsh-ai-home' }).dshHome, resolve('D:/dsh-ai-home'));
});

test('⛔ DSH_HOME 不许指向主人的 ~/.dsh', () => {
	assert.throws(
		() => loadConfig({ AI_DSH_HOME: join(homedir(), '.dsh') }),
		/主人|dsh home/,
	);
});

test('⛔ DSH_HOME 不许指向派活链路的 .scratch/dispatch/dsh-home', () => {
	assert.throws(
		() => loadConfig({ AI_DSH_HOME: join(REPO_ROOT, '.scratch', 'dispatch', 'dsh-home') }),
		/派活|dispatch/,
	);
});

test('模型路由的缺省值', () => {
	const config = loadConfig({});
	assert.equal(config.model, 'deepseek-v4.1-flash');
	assert.equal(config.provider, 'ppu');
	assert.equal(config.profile, 'sdk');
	assert.equal(config.apiKeyEnv, 'AI_LLM_API_KEY');
	assert.equal(config.baseUrlEnv, 'AI_LLM_BASE_URL');
});

test('AI_MODEL 可配（切清单里的另一个模型）', () => {
	assert.equal(loadConfig({ AI_MODEL: 'glm-5.2' }).model, 'glm-5.2');
});
