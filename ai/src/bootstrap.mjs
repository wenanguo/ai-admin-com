/**
 * dsh profile 自举（issue #483）。
 *
 * ## 为什么需要「自举」
 *
 * dsh 的 profile 是**一个独立的 pnpm 工程** ⇒ 想让某个插件生效，必须**先把它 `pnpm add` 进 profile**，
 * loader 才认得它 ⇒ 否则**静默不加载**（工具凭空消失、**不报错** ⇒ 坑①）。
 *
 * ⇒ 本模块做三件事，**每一步都失败可读**（不静默）：
 *
 * 1. **建 profile** —— profile 目录不存在 ⇒ 用 dsh 自带的 `sdk` 模板建一个；
 * 2. **装 provider 适配包** —— `@deepseek-ai/dsh-llm-pi-ai` 进 profile（**幂等**：已在且版本对 ⇒ 跳过）；
 * 3. **校验可解析** —— 装完**必须**能解析到该包 ⇒ 解析不到就抛**可读错误**（点名「静默不加载」这个坑）。
 *
 * ## 幂等
 *
 * - 建 profile：**目录在就不建**；
 * - `pnpm add`：**看 profile 的 `package.json` 依赖**（包名 + 精确版本对上了就跳过）⇒ 第二次启动**不重复装**。
 *
 * ## patch 语法（坑②）
 *
 * - **改已有条目**：`- id: llm-pi-ai`（sdk profile 里本来就有这个条目）；
 * - **加新条目**：`- insert: [ { id, name, config } ]`（顶层**没有** `id` ⇒ 追加到根条目树）；
 *   写成 `- id: 新名字` 会被 loader 拒：`patch: entry "xxx" not found`。
 *
 * ⇒ `detectPatchMode()` 先 `--dump-config` **探测** profile 里有没有 `llm-pi-ai` ⇒ 选对应那份 YAML。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { AI_ROOT } from './config.mjs';

/** provider 适配包（dsh 自带的 pi-ai 适配器 ⇒ 我们不自研 provider）。 */
export const PROVIDER_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai';

/** 补丁里要改的条目 id（dsh 的 sdk profile 里本来就有）。 */
export const PATCH_ENTRY_ID = 'llm-pi-ai';

/** pnpm store（磁盘纪律 ⇒ D 盘）。 */
export const DEFAULT_PNPM_STORE = 'D:/pnpm-store';

/**
 * 造一个默认的命令执行器（可注入 ⇒ 便于单测）。
 *
 * @returns {{run: (input: {command: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv}) => Promise<{status: number, stdout: string, stderr: string}>}} 执行器。
 */
export function spawnRunner() {
	return {
		async run({ command, args, cwd, env }) {
			// ⚠️ Windows 上 `pnpm` 是 .cmd ⇒ 只能经 shell 起（Node 的安全限制）。
			//    ⚠️ **node 不能经 shell**（`C:\Program Files\...` 会被 cmd 的空格拆开 ⇒
			//    "'C:\Program' 不是内部或外部命令"）⇒ 只给 pnpm 开 shell。
			if (process.platform === 'win32' && command === 'pnpm') {
				const result = spawnSync(`${command} ${args.join(' ')}`, {
					cwd,
					env: env ?? process.env,
					encoding: 'utf8',
					shell: true,
				});
				return {
					status: result.status ?? 1,
					stdout: result.stdout ?? '',
					stderr: result.stderr ?? '',
				};
			}
			const result = spawnSync(command, args, {
				cwd,
				env: env ?? process.env,
				encoding: 'utf8',
				shell: false,
			});
			return {
				status: result.status ?? 1,
				stdout: result.stdout ?? '',
				stderr: result.stderr ?? '',
			};
		},
	};
}

/**
 * 截一段输出（报错里带 ⇒ 人能看懂）。
 *
 * @param {string} text 文本。
 * @param {number} [limit] 长度上限。
 * @returns {string} 片段。
 */
function tail(text, limit = 600) {
	const trimmed = (text || '').trim();
	return trimmed.length > limit ? `${trimmed.slice(0, limit)}…` : trimmed;
}

/**
 * profile 目录的路径。
 *
 * @param {string} dshHome dsh home。
 * @param {string} profile profile 名。
 * @returns {string} 目录路径。
 */
export function profileDirOf(dshHome, profile) {
	return join(resolve(dshHome), 'profiles', profile);
}

/**
 * 确保 profile 的 pnpm 配置就位（`minimumReleaseAge: 0` + `allowBuilds` 全部 false）。
 *
 * @param {string} profileDir profile 目录。
 */
function ensurePnpmWorkspace(profileDir) {
	const file = join(profileDir, 'pnpm-workspace.yaml');
	let content = existsSync(file) ? readFileSync(file, 'utf8') : 'packages:\n  - .\n';

	// 去掉已有的 allowBuilds 块（pnpm 会写成 `set this to true or false` 的占位符 ⇒ 是无效值）。
	const lines = content.split(/\r?\n/);
	const kept = [];
	let inAllowBuilds = false;
	for (const line of lines) {
		if (/^allowBuilds:\s*$/.test(line)) {
			inAllowBuilds = true;
			continue;
		}
		if (inAllowBuilds) {
			if (/^\s+\S/.test(line)) {
				continue;
			}
			inAllowBuilds = false;
		}
		kept.push(line);
	}
	content = kept.join('\n');

	if (!/minimumReleaseAge/.test(content)) {
		content = `${content.trimEnd()}\nminimumReleaseAge: 0\n`;
	}
	// ⚠️ allowBuilds 全部 false ⇒ pnpm 不会因为「忽略了构建脚本」而以非零码退出
	//    （ERR_PNPM_IGNORED_BUILDS）⇒ 我们这些包一个都不需要编译。
	content = `${content.trimEnd()}\nallowBuilds:\n  '@google/genai': false\n  koffi: false\n  node-pty: false\n  protobufjs: false\n`;
	writeFileSync(file, content);
}

/**
 * 读 profile 的 `package.json` 依赖。
 *
 * @param {string} profileDir profile 目录。
 * @returns {Record<string, string>} 依赖表（读不到 ⇒ 空表）。
 */
function readProfileDeps(profileDir) {
	try {
		const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
		return manifest.dependencies ?? {};
	} catch {
		return {};
	}
}

/**
 * 插件能不能被 profile 解析到（**坑①的守门人**）。
 *
 * @param {string} profileDir profile 目录。
 * @param {string} providerPackage 插件包名。
 * @returns {boolean} 能解析到。
 */
export function isProviderResolvable(profileDir, providerPackage) {
	const dir = join(profileDir, 'node_modules', ...providerPackage.split('/'));
	return existsSync(join(dir, 'package.json'));
}

/**
 * 自举 profile（**幂等** · 失败可读）。
 *
 * @param {object} options 选项。
 * @param {string} options.dshHome dsh home（**本模块自己的**）。
 * @param {string} options.profile profile 名。
 * @param {string} options.dshBin dsh 的 `lib/bin.js`。
 * @param {string} [options.providerPackage] 插件包名。
 * @param {string} [options.version] 插件的**精确版本**。
 * @param {string} [options.pnpmStore] pnpm store（D 盘）。
 * @param {Function} [options.run] 命令执行器（可注入）。
 * @returns {Promise<{profileDir: string, created: boolean, installed: boolean}>} 自举结果。
 */
export async function ensureProfile(options) {
	const {
		dshHome,
		profile,
		dshBin,
		providerPackage = PROVIDER_PACKAGE,
		version,
		pnpmStore = DEFAULT_PNPM_STORE,
		run,
	} = options;

	const runner = run ? { run } : spawnRunner();
	const profileDir = profileDirOf(dshHome, profile);
	const childEnv = { ...process.env, DSH_HOME: resolve(dshHome) };

	// ① 建 profile（目录在就不建 ⇒ 幂等）。
	let created = false;
	if (!existsSync(profileDir)) {
		const result = await runner.run({
			command: process.execPath,
			args: [dshBin, '--profile', profile, '--dump-config'],
			cwd: resolve(dshHome),
			env: childEnv,
		});
		if (result.status !== 0) {
			throw new Error(
				`创建 dsh profile 失败（profile="${profile}" · home=${resolve(dshHome)}）\n` +
					`dsh 输出：${tail(result.stderr || result.stdout) || '(空)'}`,
			);
		}
		created = true;
	}

	if (!existsSync(profileDir)) {
		throw new Error(
			`创建 dsh profile 失败：命令跑完了但目录不存在（${profileDir}）⇒ 换个 AI_DSH_HOME 试试`,
		);
	}

	// ② 装 provider 适配包（**幂等**：依赖表里已是那个精确版本 ⇒ 跳过）。
	ensurePnpmWorkspace(profileDir);
	const deps = readProfileDeps(profileDir);
	let installed = false;
	if (deps[providerPackage] !== version) {
		const result = await runner.run({
			command: 'pnpm',
			args: ['add', `${providerPackage}@${version}`],
			cwd: profileDir,
			env: {
				...process.env,
				npm_config_store_dir: pnpmStore,
				// pnpm 11 的供应链策略会拦「刚发布不到一天」的 rc 包 ⇒ 版本已精确锁死 ⇒ 放开。
				npm_config_minimum_release_age: '0',
			},
		});
		if (result.status !== 0) {
			throw new Error(
				`往 profile 里装 ${providerPackage} 失败（profile="${profile}"）\n` +
					`pnpm 输出：${tail(result.stderr || result.stdout) || '(空)'}\n` +
					'⚠️ 不装它 ⇒ dsh 会**静默不加载**这个 provider 适配器（坑①）',
			);
		}
		installed = true;
	}

	// ③ 校验可解析（**静默不加载**的守门人 ⇒ 解析不到就抛可读错误）。
	if (!isProviderResolvable(profileDir, providerPackage)) {
		throw new Error(
			`profile 里解析不到 ${providerPackage}（profile="${profile}" · ${profileDir}）\n` +
				'⚠️ dsh 的插件必须能被 profile 解析到 ⇒ 否则它会**静默不加载**（不报错、模型路由丢失）\n' +
				`修法：在 ${profileDir} 里手动跑 \`pnpm add ${providerPackage}@${version}\``,
		);
	}

	return { profileDir, created, installed };
}

/**
 * 探测该用哪份 patch（**坑②**）。
 *
 * @param {object} options 选项（同 `ensureProfile`）。
 * @returns {Promise<'modify' | 'insert'>} patch 模式。
 */
export async function detectPatchMode(options) {
	const { dshHome, profile, dshBin, run } = options;
	const runner = run ? { run } : spawnRunner();
	const result = await runner.run({
		command: process.execPath,
		args: [dshBin, '--profile', profile, '--dump-config'],
		cwd: resolve(dshHome),
		env: { ...process.env, DSH_HOME: resolve(dshHome) },
	});
	const stdout = result.stdout || '';
	const pattern = new RegExp(`^\\s*- id: ${PATCH_ENTRY_ID}\\s*$`, 'm');
	return pattern.test(stdout) ? 'modify' : 'insert';
}

/**
 * 按模式选补丁文件（**声明式 ⇒ 可评审**）。
 *
 * @param {'modify' | 'insert'} mode 模式。
 * @returns {string} 补丁文件的绝对路径。
 */
export function pickPatchFile(mode) {
	const name = mode === 'modify' ? 'provider.patch.yml' : 'provider.insert.patch.yml';
	return join(AI_ROOT, 'profiles', name);
}

/**
 * 确保 dsh home 目录存在。
 *
 * @param {string} dshHome dsh home。
 */
export function ensureDshHome(dshHome) {
	mkdirSync(resolve(dshHome), { recursive: true });
}
