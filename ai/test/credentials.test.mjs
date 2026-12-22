/**
 * 单测 —— 凭据只走环境变量（issue #483）。
 *
 * ⛔ 断言里**不许出现任何 key 字面量** ⇒ 这里的 key 全是测试自己造的假值。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveCredentials } from '../src/credentials.mjs';

test('凭据只从环境变量读', () => {
	const creds = resolveCredentials({
		AI_LLM_API_KEY: 'test-key-not-a-real-one',
		AI_LLM_BASE_URL: 'https://example.invalid/v1',
	});
	assert.equal(creds.apiKey, 'test-key-not-a-real-one');
	assert.equal(creds.baseUrl, 'https://example.invalid/v1');
});

test('缺 key ⇒ 可读报错（点名环境变量 · 不带 key 值）', () => {
	assert.throws(
		() => resolveCredentials({ AI_LLM_BASE_URL: 'https://example.invalid/v1' }),
		/AI_LLM_API_KEY/,
	);
});

test('缺 base url ⇒ 可读报错', () => {
	assert.throws(
		() => resolveCredentials({ AI_LLM_API_KEY: 'test-key-not-a-real-one' }),
		/AI_LLM_BASE_URL/,
	);
});

test('环境变量名可配', () => {
	const creds = resolveCredentials({
		AI_MODEL_KEY: 'test-key-not-a-real-one',
		AI_MODEL_BASE: 'https://example.invalid/v1',
		AI_LLM_API_KEY_ENV: 'AI_MODEL_KEY',
		AI_LLM_BASE_URL_ENV: 'AI_MODEL_BASE',
	});
	assert.equal(creds.apiKey, 'test-key-not-a-real-one');
	assert.equal(creds.baseUrl, 'https://example.invalid/v1');
});

test('报错文本里不含 key 值', () => {
	try {
		resolveCredentials({ AI_LLM_BASE_URL: 'https://example.invalid/v1' });
		assert.fail('应当抛错');
	} catch (error) {
		assert.ok(!/sk-|Bearer\s/i.test(error.message), '报错里不许出现 key 形态的文本');
	}
});
