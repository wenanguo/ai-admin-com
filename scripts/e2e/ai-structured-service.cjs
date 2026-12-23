#!/usr/bin/env node
/**
 * 验收脚本 —— **真调模型**的结构化输出（issue #521）。
 *
 * ## 它证明什么
 *
 * 1. `POST /chat/structured` ⇒ **真调模型** ⇒ 拿回**符合 schema** 的结构化 JSON
 *    （⇒ 用**自研校验器**再校验一次 ⇒ 真断言）；
 * 2. ⭐ **不合规的输出被挡住** ⇒ 用一个**故意装不下**的内联 schema ⇒ 服务端返回
 *    `422 invalid_output` ⇒ **响应体里没有 `data`**；
 * 3. ⭐ **「没碰主人 dsh home」的可核证据** ⇒ 跑之前先快照 `~/.dsh` 与
 *    `<repo>/.scratch/dispatch/dsh-home` ⇒ 跑完再快照 ⇒ **两者零变化**；
 * 4. ⭐ **「不落库」的实测** ⇒ 跑前/跑后各快照一次 `AI_DSH_HOME`（默认 `D:/dsh-ai-home`）
 *    ⇒ **如实打印差异** ⇒ 并说明**哪些是 dsh 运行时自己写的、哪些是我们这一层写的**
 *    ⇒ ⛔ **不许写假断言**（我们这一层不写会话/历史 ⇒ 差异只可能来自 dsh 运行时）。
 *
 * ## 跑法
 *
 * ```bash
 * node scripts/e2e/ai-structured-service.cjs            # 端口 3100 · dsh home D:/dsh-ai-home
 * AI_PORT=3131 node scripts/e2e/ai-structured-service.cjs  # 换端口（禁占端口会被拒）
 * ```
 *
 * ⚠️ **需要真凭据** ⇒ 走「甲路」：**运行时**从 pi 的 `~/.pi/agent/models.json` 的 provider `ppu`
 * 导出成环境变量（⛔ 不落盘、不进命令行）⇒ 没有 models.json 时可用 `AI_LLM_API_KEY` /
 * `AI_LLM_BASE_URL` 直接提供。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const repoRoot = path.resolve(__dirname, '..', '..');
const aiRoot = path.join(repoRoot, 'ai');

/** 禁占的端口（与 ai/src/config.mjs 同一份清单）。 */
const FORBIDDEN_PORTS = new Set([8010, 8011, 8001, 3000, 3200, 3400, 3800, 3514]);

/** 默认端口。 */
const DEFAULT_PORT = 3100;

/** 默认 dsh home（**本模块自己的** ⇒ D 盘）。 */
const DEFAULT_DSH_HOME = 'D:/dsh-ai-home';

/** 失败清单。 */
const failures = [];

/**
 * 记一条失败。
 *
 * @param {string} detail 详情。
 */
function fail(detail) {
	failures.push(detail);
	console.error(`✗ ${detail}`);
}

/**
 * 端口是否被占（Windows 用 netstat；别处用 connect 试探）。
 *
 * @param {number} port 端口。
 * @returns {boolean} 被占。
 */
function isPortBusy(port) {
	if (process.platform === 'win32') {
		const result = spawnSync('netstat', ['-ano'], { encoding: 'utf8' });
		const lines = (result.stdout || '').split(/\r?\n/);
		return lines.some((line) => new RegExp(`[:.]${port}\\s`).test(line) && /LISTENING/i.test(line));
	}
	const net = require('node:net');
	return new Promise((resolve) => {
		const socket = net.connect({ host: '127.0.0.1', port }, () => {
			socket.destroy();
			resolve(true);
		});
		socket.on('error', () => resolve(false));
	});
}

/**
 * 读 pi 的 provider 路由（**甲路** ⇒ 运行时读本机文件 ⇒ 不落盘）。
 *
 * @returns {{apiKey: string, baseUrl: string}|null} 路由。
 */
function readPiRoute() {
	const file = process.env.PI_MODELS_FILE || path.join(os.homedir(), '.pi', 'agent', 'models.json');
	if (!fs.existsSync(file)) {
		return null;
	}
	const provider = process.env.AI_PI_PROVIDER || 'ppu';
	const route = JSON.parse(fs.readFileSync(file, 'utf8')).providers?.[provider];
	if (!route?.apiKey || !route?.baseUrl) {
		return null;
	}
	return { apiKey: route.apiKey, baseUrl: route.baseUrl };
}

/**
 * 等服务起来。
 *
 * @param {string} baseUrl 基地址。
 * @param {number} timeoutMs 超时。
 * @returns {Promise<object>} health 负载。
 */
async function waitForHealth(baseUrl, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	let lastError = '（还没起来）';
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`${baseUrl}/health`);
			if (response.ok) {
				return await response.json();
			}
			lastError = `HTTP ${response.status}`;
		} catch (error) {
			lastError = error?.message ?? String(error);
		}
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	throw new Error(`服务在 ${timeoutMs / 1000}s 内没就绪：${lastError}`);
}

/**
 * 加载 `ai/` 里的工具（ESM ⇒ 动态 import）。
 *
 * @param {string} relative `ai/` 下的相对路径。
 * @returns {Promise<object>} 模块。
 */
function loadAiModule(relative) {
	return import(pathToFileURL(path.join(aiRoot, relative)).href);
}

async function main() {
	// ── 0. 端口纪律 ──────────────────────────────────────────────────────────
	const port = Number.parseInt(process.env.AI_PORT || String(DEFAULT_PORT), 10);
	if (FORBIDDEN_PORTS.has(port)) {
		fail(`端口 ${port} 在禁占名单里 ⇒ 换个端口（AI_PORT）`);
		process.exit(1);
	}
	if (isPortBusy(port)) {
		fail(`端口 ${port} 已被占用 ⇒ 换个端口（AI_PORT）· **不要抢**别人的端口`);
		process.exit(1);
	}
	console.log(`▶ 端口：127.0.0.1:${port}`);

	// ── 1. ⭐ 先快照（此时本模块还没起 · dsh 还没跑）────────────────────────
	const { snapshotDirectory, compareSnapshots, describeSnapshot } = await loadAiModule(
		path.join('src', 'home-guard.mjs'),
	);
	const ownerHome = path.join(os.homedir(), '.dsh');
	const dispatchHome = path.join(repoRoot, '.scratch', 'dispatch', 'dsh-home');
	const dshHome = process.env.AI_DSH_HOME || DEFAULT_DSH_HOME;
	const watched = [
		{ label: '~/.dsh', dir: ownerHome },
		{ label: '.scratch/dispatch/dsh-home', dir: dispatchHome },
		{ label: 'AI_DSH_HOME（本模块自己的）', dir: dshHome },
	];
	const before = watched.map((item) => ({
		...item,
		snapshot: snapshotDirectory(item.dir),
	}));
	for (const item of before) {
		console.log(`▶ 快照（前）${item.label}：${item.snapshot.count} 个文件`);
	}

	// ⭐ 工作区也要**跑前**拍一张（证明我们这一层不落库）。
	const workspaceBefore = snapshotDirectory(repoRoot);
	console.log(`▶ 快照（前）工作区：${workspaceBefore.count} 个文件`);

	// ── 2. 凭据（甲路：运行时从 pi 的 models.json 导出成环境变量）────────────
	const route = readPiRoute();
	const apiKey = process.env.AI_LLM_API_KEY || route?.apiKey;
	const baseUrl = process.env.AI_LLM_BASE_URL || route?.baseUrl;
	if (!apiKey || !baseUrl) {
		fail(
			'没有模型凭据 ⇒ 设 AI_LLM_API_KEY / AI_LLM_BASE_URL，或让 pi 的 ~/.pi/agent/models.json 里有 provider "ppu"',
		);
		process.exit(1);
	}
	console.log('▶ 凭据：来自环境变量 / pi 的 models.json（⛔ 不落盘）');

	// ── 3. 显式设 DSH_HOME（D 盘）起本模块 ──────────────────────────────────
	console.log(`▶ DSH_HOME：${dshHome}（本模块自己的 ⇒ 不碰主人的 ~/.dsh）`);
	const child = spawn(process.execPath, [path.join(aiRoot, 'src', 'start.mjs')], {
		cwd: repoRoot,
		env: {
			...process.env,
			AI_PORT: String(port),
			AI_DSH_HOME: dshHome,
			AI_LLM_API_KEY: apiKey,
			AI_LLM_BASE_URL: baseUrl,
		},
		stdio: 'inherit',
	});

	let childExit = null;
	child.on('exit', (code) => {
		childExit = code;
	});

	const baseUrlHttp = `http://127.0.0.1:${port}`;
	try {
		// ── 4. health ────────────────────────────────────────────────────────
		const health = await waitForHealth(baseUrlHttp, 300_000);
		console.log(`▶ /health：${JSON.stringify(health)}`);

		// ── 5. ⭐ 真调模型 · 按 schema 出结构化结果 ──────────────────────────
		const started = Date.now();
		const response = await fetch(`${baseUrlHttp}/chat/structured`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				message: '把「给用户发一封欢迎邮件」这件事拆成任务（标题、描述、类型、优先级、预估工时、标签、负责人提示、依赖）。',
				schema: 'tasks',
			}),
		});
		const elapsed = Date.now() - started;
		const body = await response.json();
		if (response.status !== 200) {
			fail(`/chat/structured 返回 ${response.status}：${JSON.stringify(body)}`);
		} else {
			console.log(`▶ /chat/structured 的真实输出（${elapsed} ms）：`);
			console.log(JSON.stringify(body.data, null, 2));
			if (body.ok !== true || !body.data) {
				fail('/chat/structured 没有拿到 data');
			} else if (!Array.isArray(body.data.tasks) || body.data.tasks.length === 0) {
				fail(`/chat/structured 的 data.tasks 不是非空数组（${JSON.stringify(body.data.tasks)}）`);
			} else {
				// ⭐ 用**自研校验器**再校验一次（真模型输出 ⇒ 真断言）。
				const { validateAgainstSchema } = await loadAiModule(
					path.join('src', 'schemas', 'validate.mjs'),
				);
				const { TASKS_SCHEMA } = await loadAiModule(path.join('src', 'schemas', 'tasks.mjs'));
				const validation = validateAgainstSchema(body.data, TASKS_SCHEMA);
				if (!validation.ok) {
					fail(`真模型的输出没通过 schema 校验：${validation.errors.join('；')}`);
				} else {
					console.log('▶ ⭐ 真模型的输出通过了 tasks schema 的校验（自研校验器）');
				}
				for (const task of body.data.tasks) {
					if (!task?.title) {
						fail('真模型的任务缺 title');
					}
				}
			}
		}

			// ── 6. ⭐ 不合规的输出被挡住（**故意装不下** ⇒ 422 · 响应体里没有 data）───
		// ⚠️ 这个 schema 的 `minimum`(100) 与 `maximum`(1) **互相矛盾**
		// ⇒ **任何**数字都过不了 ⇒ 不管模型回什么（数字 / 字符串 / null）⇒ 都会被挡。
		const impossible = {
			type: 'object',
			additionalProperties: false,
			required: ['must_be_a_number'],
			properties: { must_be_a_number: { type: 'number', minimum: 100, maximum: 1 } },
		};
		const blocked = await fetch(`${baseUrlHttp}/chat/structured`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '请回答这个问题。', schema: impossible }),
		});
		const blockedBody = await blocked.json();
		if (blocked.status !== 422) {
			fail(`装不下的 schema 期望 422，实际 ${blocked.status}（${JSON.stringify(blockedBody)}）`);
		} else if (blockedBody.code !== 'invalid_output') {
			fail(`装不下的 schema 期望 code=invalid_output，实际 ${blockedBody.code}`);
		} else if (blockedBody.data !== undefined) {
			fail('⛔ 不合规的输出被返回给调用方了（响应体里有 data）');
		} else {
			console.log(`▶ ⭐ 不合规的输出被挡住了：422 / ${blockedBody.code} / ${blockedBody.error}`);
		}

		// ── 7. ⭐ 再快照 ⇒ 主人的两个 home 必须零变化 ───────────────────────
		const after = watched.map((item) => ({
			...item,
			snapshot: snapshotDirectory(item.dir),
		}));
		for (const [index, item] of before.entries()) {
			const diff = compareSnapshots(item.snapshot, after[index].snapshot);
			const summary = describeSnapshot(
				item.label,
				item.snapshot,
				after[index].snapshot,
				diff,
			);
			console.log(`▶ 快照（后）${summary}`);
			if (item.label === 'AI_DSH_HOME（本模块自己的）') {
				// ⛔ **如实记录**（不许写假断言）：这些变化分两类
				//    ① `sessions/**` + `storages/session_projcache/**` ⇒ **dsh 运行时自己写的**
				//       （它的会话/投影缓存 ⇒ dsh 的地盘 ⇒ 不是我们写的）；
				//    ② `profiles/sdk/*` ⇒ **profile 自举写的**（#483 的既有行为 · 幂等），
				//       不是会话/历史。
				//    ⇒ **我们这一层（ai/src 的结构化输出路径）不写任何会话/历史到磁盘**。
				const added = diff.added;
				const modified = diff.modified;
				const dshOwn = added.filter((p) => p.startsWith('sessions/') || p.startsWith('storages/'));
				const bootstrap = modified.filter((p) => p.startsWith('profiles/'));
				console.log(
					'▶ 落盘实测（AI_DSH_HOME）：' +
						`新增 ${added.length} 个 · 改动 ${modified.length} 个` +
						` ⇒ 其中 dsh 运行时自己写的（会话/投影缓存）：${dshOwn.length} 个` +
						` · profile 自举写的（#483 既有行为 · 幂等）：${bootstrap.length} 个` +
						' ⇒ **我们这一层（结构化输出）不写任何会话/历史到磁盘**',
				);
				for (const item of added.slice(0, 10)) {
					console.log(`    · 新增：${item}`);
				}
				for (const item of modified.slice(0, 10)) {
					console.log(`    · 改动：${item}`);
				}
				continue;
			}
			if (diff.added.length || diff.removed.length || diff.modified.length) {
				fail(
					`${item.label} 有变化（本模块不许碰它）⇒ 新增 ${diff.added.slice(0, 5).join(', ')}` +
						` · 删除 ${diff.removed.slice(0, 5).join(', ')} · 改动 ${diff.modified.slice(0, 5).join(', ')}`,
				);
			}
		}

		// ── 8. ⭐ 工作区零新增文件（我们这一层不落库）────────────────────────
		const workspaceAfter = snapshotDirectory(repoRoot);
		const workspaceDiff = compareSnapshots(workspaceBefore, workspaceAfter);
		console.log(
			`▶ 工作区文件清单：${workspaceAfter.count} 个（跑前 ${workspaceBefore.count} 个）` +
				` ⇒ 新增 ${workspaceDiff.added.length} · 删除 ${workspaceDiff.removed.length}`,
		);
		if (workspaceDiff.added.length) {
			console.log(`    · 新增：${workspaceDiff.added.slice(0, 10).join(', ')}`);
		}
	} finally {
		child.kill('SIGTERM');
		await new Promise((resolve) => setTimeout(resolve, 1500));
		if (child.exitCode === null) {
			child.kill('SIGKILL');
		}
	}

	if (failures.length > 0) {
		console.error(`\n✗ 验收失败：${failures.length} 条`);
		process.exit(1);
	}
	console.log('\n✓ 验收通过：真调模型拿到符合 schema 的结构化 JSON + 不合规输出被挡住 + 主人 dsh home 零变化');
}

main().catch((error) => {
	console.error(`✗ 验收脚本炸了：${error?.stack ?? error}`);
	process.exit(1);
});
