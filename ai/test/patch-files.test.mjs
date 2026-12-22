/**
 * 单测 —— provider 路由的 YAML 补丁（issue #483）。
 *
 * 覆盖两个 dsh 的坑：
 * - **改已有条目**用 `- id: llm-pi-ai`（不是 `- id: 新名字` ⇒ 会被 loader 拒：`patch: entry "xxx" not found`）；
 * - **加新条目**用 `- insert: [ { id, name, config } ]`（顶层没有 `id`）。
 *
 * ⛔ 断言里**不许出现 key 字面量**。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const AI_ROOT = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** 读补丁文件。 */
function readPatch(name) {
	return readFileSync(join(AI_ROOT, 'profiles', name), 'utf8');
}

test('provider.patch.yml：改已有条目 llm-pi-ai', () => {
	const yaml = readPatch('provider.patch.yml');
	assert.match(yaml, /^- id: llm-pi-ai$/m, '必须是改已有条目（顶层有 id）');
	assert.match(yaml, /name: '@deepseek-ai\/dsh-llm-pi-ai'/);
	assert.match(yaml, /providers:/);
	assert.match(yaml, /apiKeyEnv: AI_LLM_API_KEY/, 'key 只能走环境变量名');
	assert.match(yaml, /baseURL: !!js process\.env\.AI_LLM_BASE_URL/);
	assert.match(yaml, /api: openai-completions/);
	assert.match(yaml, /id: deepseek-v4-flash/);
});

test('provider.insert.patch.yml：加新条目用 insert 语法', () => {
	const yaml = readPatch('provider.insert.patch.yml');
	assert.match(yaml, /^- insert:$/m, '顶层没有 id ⇒ 用 insert');
	assert.match(yaml, /^\s+- id: llm-pi-ai$/m);
	assert.match(yaml, /name: '@deepseek-ai\/dsh-llm-pi-ai'/);
	assert.match(yaml, /apiKeyEnv: AI_LLM_API_KEY/);
	assert.ok(!/^- id: llm-pi-ai$/m.test(yaml), 'insert 变体里顶层不许出现 id');
});

test('两份补丁都不含 key 字面量', () => {
	for (const name of ['provider.patch.yml', 'provider.insert.patch.yml']) {
		const yaml = readPatch(name);
		assert.ok(!/apiKey:\s*\S/.test(yaml), `${name} 里不许出现 apiKey:`);
		assert.ok(!/sk-[A-Za-z0-9_-]{10,}/.test(yaml), `${name} 里不许出现 key 形态的字符串`);
	}
});
