/**
 * 单测 —— dsh profile 自举（issue #483）。
 *
 * 覆盖验收里的硬骨头：
 * - **幂等** ⇒ 第二次启动**不重复** `pnpm add`、**不重复**建 profile；
 * - **失败可读** ⇒ 建 profile 失败 / `pnpm add` 失败 / 插件装完仍解析不到 ⇒ 都是**能看懂**的错误；
 * - **插件静默不加载**（坑①）⇒ 装完必须**校验可解析**。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { detectPatchMode, ensureProfile } from '../src/bootstrap.mjs';

const PROVIDER_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai';
const VERSION = '0.2.2-rc.5';

/**
 * 造一个假的命令执行器：模拟 dsh 建 profile 与 pnpm add 的副作用。
 *
 * @param {object} options 开关：`failPnpm`（pnpm add 失败）· `failCreate`（建 profile 失败）· `noInstall`（装完不落盘）。
 */
function fakeRunner(options = {}) {
	const calls = [];
	return {
		calls,
		async run({ command, args, cwd }) {
			calls.push({ command, args, cwd });
			if (args.includes('--dump-config')) {
				if (options.failCreate) {
					return { status: 1, stdout: '', stderr: 'dsh: 炸了' };
				}
				mkdirSync(join(cwd, 'profiles', 'sdk'), { recursive: true });
				writeFileSync(
					join(cwd, 'profiles', 'sdk', 'package.json'),
					JSON.stringify({ name: 'dsh-profile-sdk', private: true, dependencies: {} }, null, 2),
				);
				return { status: 0, stdout: '- id: llm-pi-ai\n', stderr: '' };
			}
			if (args[0] === 'add') {
				if (options.failPnpm) {
					return { status: 1, stdout: '', stderr: 'pnpm: ERR_PNPM 装不上' };
				}
				if (options.noInstall) {
					return { status: 0, stdout: '', stderr: '' };
				}
				const profileDir = cwd;
				const pkg = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
				pkg.dependencies = { ...pkg.dependencies, [PROVIDER_PACKAGE]: VERSION };
				writeFileSync(join(profileDir, 'package.json'), JSON.stringify(pkg, null, 2));
				mkdirSync(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai'), {
					recursive: true,
				});
				writeFileSync(
					join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai', 'package.json'),
					JSON.stringify({ name: PROVIDER_PACKAGE, version: VERSION }),
				);
				return { status: 0, stdout: 'done', stderr: '' };
			}
			return { status: 0, stdout: '', stderr: '' };
		},
	};
}

/** 造一个临时 dsh home。 */
function tempHome() {
	return mkdtempSync(join(tmpdir(), 'ai-dsh-home-'));
}

test('首次自举：建 profile + pnpm add 适配包', async () => {
	const dshHome = tempHome();
	const runner = fakeRunner();
	const result = await ensureProfile({
		dshHome,
		profile: 'sdk',
		dshBin: '/fake/dsh/lib/bin.js',
		providerPackage: PROVIDER_PACKAGE,
		version: VERSION,
		run: runner.run,
	});
	assert.equal(result.created, true);
	assert.equal(result.installed, true);
	assert.ok(existsSync(join(dshHome, 'profiles', 'sdk', 'package.json')));
	const pnpmCalls = runner.calls.filter((call) => call.args[0] === 'add');
	assert.equal(pnpmCalls.length, 1, '应当只 pnpm add 一次');
	assert.ok(
		pnpmCalls[0].args.includes(`${PROVIDER_PACKAGE}@${VERSION}`),
		'pnpm add 必须是精确版本',
	);
});

test('⭐ 幂等：第二次启动不重复建 profile、不重复 pnpm add', async () => {
	const dshHome = tempHome();
	const runner = fakeRunner();
	const first = await ensureProfile({
		dshHome,
		profile: 'sdk',
		dshBin: '/fake/dsh/lib/bin.js',
		providerPackage: PROVIDER_PACKAGE,
		version: VERSION,
		run: runner.run,
	});
	assert.equal(first.installed, true);

	const second = await ensureProfile({
		dshHome,
		profile: 'sdk',
		dshBin: '/fake/dsh/lib/bin.js',
		providerPackage: PROVIDER_PACKAGE,
		version: VERSION,
		run: runner.run,
	});
	assert.equal(second.created, false, '第二次不许重建 profile');
	assert.equal(second.installed, false, '第二次不许重复 pnpm add');
	assert.equal(
		runner.calls.filter((call) => call.args[0] === 'add').length,
		1,
		'整个过程只 pnpm add 一次',
	);
});

test('建 profile 失败 ⇒ 可读报错', async () => {
	const runner = fakeRunner({ failCreate: true });
	await assert.rejects(
		() =>
			ensureProfile({
				dshHome: tempHome(),
				profile: 'sdk',
				dshBin: '/fake/dsh/lib/bin.js',
				providerPackage: PROVIDER_PACKAGE,
				version: VERSION,
				run: runner.run,
			}),
		/profile[\s\S]*炸了/,
	);
});

test('pnpm add 失败 ⇒ 可读报错（带 stderr）', async () => {
	const runner = fakeRunner({ failPnpm: true });
	await assert.rejects(
		() =>
			ensureProfile({
				dshHome: tempHome(),
				profile: 'sdk',
				dshBin: '/fake/dsh/lib/bin.js',
				providerPackage: PROVIDER_PACKAGE,
				version: VERSION,
				run: runner.run,
			}),
		/pnpm[\s\S]*ERR_PNPM/,
	);
});

test('⭐ 插件装完仍解析不到 ⇒ 报错要说明「静默不加载」（坑①）', async () => {
	const runner = fakeRunner({ noInstall: true });
	await assert.rejects(
		() =>
			ensureProfile({
				dshHome: tempHome(),
				profile: 'sdk',
				dshBin: '/fake/dsh/lib/bin.js',
				providerPackage: PROVIDER_PACKAGE,
				version: VERSION,
				run: runner.run,
			}),
		/静默不加载/,
	);
});

test('patch 模式探测：profile 里有 llm-pi-ai ⇒ 改已有条目；没有 ⇒ insert', async () => {
	const runner = fakeRunner();
	const home = tempHome();
	assert.equal(
		await detectPatchMode({
			dshHome: home,
			profile: 'sdk',
			dshBin: '/fake/dsh/lib/bin.js',
			run: runner.run,
		}),
		'modify',
	);

	const noEntry = {
		async run() {
			return { status: 0, stdout: '- id: llm\n  name: "@deepseek-ai/dsh-llm"\n', stderr: '' };
		},
	};
	assert.equal(
		await detectPatchMode({
			dshHome: home,
			profile: 'sdk',
			dshBin: '/fake/dsh/lib/bin.js',
			run: noEntry.run,
		}),
		'insert',
	);
});
