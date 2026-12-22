#!/usr/bin/env node
/**
 * 验收脚本 —— **真调模型**（issue #483）。
 *
 * ## 它证明什么
 *
 * 1. `ai/` 能**独立**装依赖并启动（**不依赖 `frontend/node_modules`** ⇒ 自己的 `node_modules`）；
 * 2. `POST /chat` 发一句话 ⇒ 返回**模型的真实回复**（**不是 mock**）⇒ ⇒ 断言用**真模型的输出**；
 * 3. `GET /health` ⇒ `{ ok, dshVersion, model, provider }`；
 * 4. ⭐ **「没碰主人 dsh home」的可核证据**：**在本模块启动之前**先快照 `~/.dsh` 与
 *    `<repo>/.scratch/dispatch/dsh-home`（文件清单 / 数量 / mtime）⇒ 跑完真调模型**再快照一次**
 *    ⇒ **两者零变化**。
 *
 * ## 跑法
 *
 * ```bash
 * node scripts/e2e/ai-chat-service.cjs            # 端口 3100 · dsh home D:/dsh-ai-home
 * AI_PORT=3131 node scripts/e2e/ai-chat-service.cjs  # 换端口（禁占端口会被拒）
 * ```
 *
 * ⚠️ **需要真凭据** ⇒ 走「甲路」：**运行时**从 pi 的 `~/.pi/agent/models.json` 的 provider `ppu`
 * 导出成环境变量（⛔ 不落库、不进命令行）⇒ 没有 models.json 时可用 `AI_LLM_API_KEY` /
 * `AI_LLM_BASE_URL` 直接提供。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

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
		// eslint-disable-next-line no-unused-vars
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
 * @returns {{apiKey: string, baseUrl: string}} 路由。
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
	const { snapshotDirectory, compareSnapshots, describeSnapshot } = await import(
		require('node:url').pathToFileURL(path.join(aiRoot, 'src', 'home-guard.mjs')).href
	);
	const ownerHome = path.join(os.homedir(), '.dsh');
	const dispatchHome = path.join(repoRoot, '.scratch', 'dispatch', 'dsh-home');
	const watched = [
		{ label: '~/.dsh', dir: ownerHome },
		{ label: '.scratch/dispatch/dsh-home', dir: dispatchHome },
	];
	const before = watched.map((item) => ({
		...item,
		snapshot: snapshotDirectory(item.dir),
	}));
	for (const item of before) {
		console.log(`▶ 快照（前）${item.label}：${item.snapshot.count} 个文件`);
	}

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
	const dshHome = process.env.AI_DSH_HOME || DEFAULT_DSH_HOME;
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
		for (const field of ['ok', 'dshVersion', 'model', 'provider']) {
			if (health[field] === undefined) {
				fail(`/health 缺字段「${field}」`);
			}
		}
		if (health.ok !== true) {
			fail(`/health 的 ok 不是 true（${health.ok}）`);
		}

		// ── 5. ⭐ 真调模型（断言用真模型的输出 ⇒ 不是 mock）───────────────────
		const started = Date.now();
		const response = await fetch(`${baseUrlHttp}/chat`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: '用一句话回答：1+1 等于几？只回答数字。' }),
		});
		const elapsed = Date.now() - started;
		const body = await response.json();
		if (response.status !== 200) {
			fail(`/chat 返回 ${response.status}：${JSON.stringify(body)}`);
		} else {
			console.log(`▶ /chat 的真实回复（${elapsed} ms）：${body.reply}`);
			if (!body.reply || typeof body.reply !== 'string') {
				fail('/chat 没有回复');
			} else if (!/2/.test(body.reply)) {
				fail(`/chat 的回复里没有「2」⇒ 断言用真模型的输出（拿到的是：${body.reply}）`);
			}
		}

		// ── 6. ⭐ 再快照 ⇒ 必须零变化 ───────────────────────────────────────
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
			if (diff.added.length || diff.removed.length || diff.modified.length) {
				fail(
					`${item.label} 有变化（本模块不许碰它）⇒ 新增 ${diff.added.slice(0, 5).join(', ')}` +
						` · 删除 ${diff.removed.slice(0, 5).join(', ')} · 改动 ${diff.modified.slice(0, 5).join(', ')}`,
				);
			}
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
	console.log('\n✓ 验收通过：真调模型 + health 字段齐全 + 主人 dsh home 零变化');
}

main().catch((error) => {
	console.error(`✗ 验收脚本炸了：${error?.stack ?? error}`);
	process.exit(1);
});
