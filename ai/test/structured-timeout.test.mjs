/**
 * 回归测试 —— 超时**必须**真的触发（issue #521）。
 *
 * ## 为什么要有这条
 *
 * 曾经的实现给超时定时器调了 `timer.unref()` ⇒ 当进程里**只剩**那个永不 resolve 的
 * 模型调用 promise 时 ⇒ **事件循环里没有活着的 handle** ⇒ Node 会**直接退出**
 * （`unsettled top-level await` · 退出码 13）⇒ **超时永远不会触发** ⇒
 * 拿不到 `timeout` 这个错误码。
 *
 * ⇒ 这条测试在**独立子进程**里跑（因为它验的正是「进程会不会提前退出」）。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const AI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('超时 ⇒ 进程不会提前退出 · 真的抛出 timeout', () => {
	const script = `
import { createStructured } from ${JSON.stringify(pathToFileURL(resolve(AI_ROOT, 'src', 'structured.mjs')).href)};
const structured = createStructured({
	config: { model: 'm', provider: 'p' },
	chat: () => new Promise(() => {}),
	timeoutMs: 50,
});
try {
	await structured('q', { type: 'object' });
	console.log('NO_ERROR');
} catch (error) {
	console.log('CODE=' + error.code);
}
`;
	const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
		encoding: 'utf8',
		timeout: 30_000,
	});
	assert.equal(result.status, 0, `子进程提前退出了（退出码 ${result.status}）⇒ 超时没触发`);
	assert.match(result.stdout, /CODE=timeout/, `子进程输出：${result.stdout} / ${result.stderr}`);
});
