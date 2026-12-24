#!/usr/bin/env node
/**
 * 验收脚本 —— **浏览器不许直连后端端口**（issue #484）。
 * （只读 · 不装任何东西 · 不联网 · 不需要浏览器 · 不需要模型凭据）
 *
 * ## 为什么要有它
 *
 * AI 服务（独立包 `ai/`）**自身不做鉴权**（第一版既定口径：有意为之）
 * ⇒ ⇒ 它唯一的门就是「**只绑回环 + 前端代理**」
 * ⇒ ⇒ 一旦浏览器侧代码里出现一个**后端地址**（`127.0.0.1:3100` 这种），
 *   那道门就**形同虚设**（浏览器直连 ⇒ 绕过代理 ⇒ 任何本机进程/扩展都能打）。
 *
 * ⇒ 这个脚本把「**只有一道门**」钉成**机器可查**的断言。
 *
 * ## 它断言什么（负向 + 正向，缺一不可）
 *
 * | 方向 | 断言 |
 * | ---- | ---- |
 * | **正向 ①** | `frontend/config/proxy.ts` 里**存在** `/ai-api/` 映射 ⇒ 且它的 target 指向**回环地址 + 端口**（不许指向公网或别的服务） |
 * | **正向 ②** | 该 target **必须可被环境变量覆盖**（`AI_PROXY_TARGET` / `AI_PORT`）⇒ ⇒ **不许纯写死一个端口** ⇒ ⇒ 换端口时前端不用改代码 |
 * | **正向 ③** | 该规则带 `pathRewrite`（`/ai-api/chat` ⇒ `/chat` ⇒ AI 服务才认） |
 * | **负向 ①** | `frontend/src/` 下（**只扫 `.ts` / `.tsx`**）**不许**出现「回环/本机 + 端口」这类**直连字面量** |
 * | **负向 ②** | AI 页面（`frontend/src/pages/ai/`）**及其请求代码所在目录**（`frontend/src/components/pm/assistant/` —— issue #524 起请求搬到了那里）的请求**走相对路径** `/ai-api/…` ⇒ 且**不许**出现任何绝对地址（`http://` / `https://`） |

 * ⭐ **为什么必须「正向 + 负向」合起来**
 *
 * 只有负向的话：把 `frontend/config/proxy.ts` 里的 `/ai-api/` 映射**整个删掉**
 * ⇒ 负向断言**照样绿** ⇒ ⇒ **但页面就没门了**（请求 404 / 落到 SPA 的 index.html）
 * ⇒ ⇒ 「没有直连」不等于「有代理」⇒ ⇒ 两个方向都要钉。
 *
 * ## ⚠️ 为什么**只扫 `frontend/src/`**，不扫 `frontend/config/`
 *
 * 1. **`frontend/config/proxy.ts` 里本来就该写回环地址** ⇒ 那就是「代理目标」
 *    ⇒ 那道门**本身** ⇒ 扫它等于**扫掉门**；
 * 2. 同一文件第 8 行附近的注释里有 `PROXY_TARGET=http://127.0.0.1:8001`
 *    （`PROXY_TARGET` 的示例）⇒ 扫它必然**误伤**。
 *
 * ## ⚠️ 为什么**只扫 `.ts` / `.tsx`（排除 `.md`）**
 *
 * `frontend/src/pages/cheatsheet.zh-CN.md` 与 `cheatsheet.en-US.md` 的第 470 行
 * 是 **`config/proxy.ts` 的文档示例**（含 `target: 'http://localhost:8080'`）
 * ⇒ ⇒ 扫所有文件必然在这两个 markdown 上**误红**。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/ai-no-direct-backend.static.cjs
 * ```
 *
 * 退出码：0 = 全过；1 = 有违规（打印每一条）。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 前端源码根（**要扫**的那一侧）。 */
const FRONTEND_SRC = path.join(ROOT, 'frontend', 'src');

/** AI 页面目录（**请求必须走相对路径**的那一侧）。 */
const AI_PAGE_DIR = path.join(FRONTEND_SRC, 'pages', 'ai');

/**
 * ⭐ **AI 页面的请求现在住在哪**（issue #524 起）。
 *
 * #524 把 `/ai` 从「一个聊天页」扩成「项目助理」⇒ ⇒ 请求代码搬到了
 * `components/pm/assistant/`（聊天 UI + 意图分类）⇒ ⇒ 页面文件本身**不再**含端点字面量
 * ⇒ ⇒ **负向 ② 要一起扫这两个目录**（否则 ⇒ 「页面没有相对路径端点」⇒ 假红）。
 *
 * ⚠️ 纪律**没变**：这些文件里的请求**照样只许**打相对路径 `/ai-api/…`。
 */
const AI_PAGE_DIRS = [
	AI_PAGE_DIR,
	path.join(FRONTEND_SRC, 'components', 'pm', 'assistant'),
];

/** 代理配置（**正向断言**的那一侧 · **不扫**）。 */
const PROXY_CONFIG = path.join(ROOT, 'frontend', 'config', 'proxy.ts');

/** 扫描时要跳过的目录（依赖 / 构建产物）。 */
const SKIP_DIRS = new Set([
  '.git',
  '.umi',
  '.umi-production',
  '.umi-test',
  'dist',
  'node_modules',
  'coverage',
  'playwright-report',
  'test-results',
  '.scratch',
]);

/**
 * 「直连字面量」的模式 —— **回环 / 本机 + 端口**。
 *
 * ⚠️ 刻意**不写** `https?://`（那会误伤正常的文档链接）
 * ⇒ ⇒ 只抓「**本机 + 端口**」这一种形状（那才是绕过代理的写法）。
 */
const DIRECT_HOST_PATTERNS = [
  { re: /127\.0\.0\.1\s*:\s*\d{2,5}/, label: '127.0.0.1:<端口>' },
  { re: /localhost\s*:\s*\d{2,5}/, label: 'localhost:<端口>' },
  { re: /0\.0\.0\.0\s*:\s*\d{2,5}/, label: '0.0.0.0:<端口>' },
  { re: /\[::1\]\s*:\s*\d{2,5}/, label: '[::1]:<端口>' },
];

/** AI 服务的默认端口（写成数字片段 ⇒ 避开「`:3100`」这种带冒号的写法）。 */
const AI_DEFAULT_PORT = 3100;

/** 违规清单。 */
const violations = [];

/**
 * 记一条违规。
 *
 * @param {string} where 出处。
 * @param {string} detail 详情。
 */
function report(where, detail) {
	violations.push({ where, detail });
}

/**
 * 读文件（不存在 ⇒ 空串）。
 *
 * @param {string} file 路径。
 * @returns {string} 内容。
 */
function read(file) {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return '';
	}
}

/**
 * 列出目录下的所有文件（跳过依赖与构建产物）。
 *
 * @param {string} dir 目录。
 * @param {string[]} out 收集结果（原地追加）。
 * @returns {string[]} 文件绝对路径。
 */
function walk(dir, out = []) {
	if (!fs.existsSync(dir)) {
		return out;
	}
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (SKIP_DIRS.has(entry.name)) {
				continue;
			}
			walk(full, out);
			continue;
		}
		if (entry.isFile()) {
			out.push(full);
		}
	}
	return out;
}

/* ───────────────────── 负向 ①：`frontend/src/` 不许直连后端端口 ───────────────────── */

const sourceFiles = walk(FRONTEND_SRC).filter(
	(file) => file.endsWith('.ts') || file.endsWith('.tsx'),
);

for (const file of sourceFiles) {
	const relative = path.relative(ROOT, file);
	const text = read(file);
	for (const { re, label } of DIRECT_HOST_PATTERNS) {
		const matched = text.match(re);
		if (matched) {
			report(
				relative,
				`出现了「${label}」这样的直连字面量（"${matched[0]}”）⇒ ` +
					`浏览器不许直连后端端口 ⇒ 请改走相对路径 /ai-api/…（由 dev 代理转发）`,
			);
		}
	}
	// AI 服务的默认端口（`:3100` 这种带冒号的写法）。
	const portMatched = text.match(new RegExp(`:${AI_DEFAULT_PORT}(?!\\d)`));
	if (portMatched) {
		report(
			relative,
			`出现了「:${AI_DEFAULT_PORT}」这样的端口字面量 ⇒ ` +
				`浏览器不许直连后端端口 ⇒ 请改走相对路径 /ai-api/…`,
		);
	}
}

/* ───────────── 负向 ②：AI 页面走相对路径，不许出现绝对地址 ───────────── */

const aiPageFiles = AI_PAGE_DIRS.flatMap((dir) =>
	walk(dir).filter((file) => file.endsWith('.ts') || file.endsWith('.tsx')),
);

/** 测试文件（**不会进浏览器包** ⇒ 不许直连的纪律对它们不适用）。 */
const isTestFile = (file) => /\.test\.tsx?$/.test(file);

if (aiPageFiles.length === 0) {
	report(
		'frontend/src/pages/ai/',
		'目录不存在（或没有 .ts/.tsx 文件）⇒ AI 聊天页不见了',
	);
} else {
	let sawRelativeEndpoint = false;
	for (const file of aiPageFiles) {
		const relative = path.relative(ROOT, file);
		const text = read(file);
		// ⚠️ **测试文件除外** ⇒ 它们断言代理目标时**必然**要写出那个地址
		//    （而它们**不会进浏览器包**）⇒ ⇒ 但「回环 + 端口」那条负向断言
		//    **仍然**扫测试文件（见上面的负向 ①）。
		if (isTestFile(file)) {
			continue;
		}
		if (text.includes("'/ai-api/")) {
			sawRelativeEndpoint = true;
		}
		// 绝对地址（`http://` / `https://`）在页面里一律不许
		// ⇒ 例外：本文件里「协议 + 冒号」不是地址，是注释里的说明；只抓真的地址形状。
		const absolute = text.match(/['"`]\s*https?:\/\/[^'"`\s]+/);
		if (absolute) {
			report(
				relative,
				`出现了绝对地址（"${absolute[0].slice(1)}"）⇒ ` +
					`AI 页面只许打相对路径 /ai-api/… ⇒ 不许直连后端端口`,
			);
		}
	}
	if (!sawRelativeEndpoint) {
		report(
			'frontend/src/pages/ai/ + frontend/src/components/pm/assistant/',
			'没有找到相对路径端点（形如 \'/ai-api/chat\'）⇒ AI 页面的请求必须走代理',
		);
	}
}

/* ───────────── 正向 ①②③：`frontend/config/proxy.ts` 里的 /ai-api/ 映射 ───────────── */

const proxyText = read(PROXY_CONFIG);

if (!proxyText) {
	report('frontend/config/proxy.ts', '文件不存在 ⇒ 前端代理配置不见了');
} else {
	// ⚠️ **先把注释剥掉** ⇒ 因为 `proxy.ts` 的**注释里本来就写着** `AI_PROXY_TARGET` /
	//    `AI_PORT`（那段说明取值优先级的注释）⇒ ⇒ 不剥注释的话，
	//    「只写在注释里」也会**假通过** ⇒ ⇒ 剥了才是真检查。
	const code = proxyText
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/^\s*\/\/.*$/gm, '');

	/**
	 * 代码里（**剥掉注释之后**）有没有读某个环境变量。
	 *
	 * ⚠️ 两种写法都认：`process.env.X`（直接读）与 `env.X`（**纯函数入参**）
	 *    ⇒ 因为 `config/proxy.ts` 的端口解析被收成了**纯函数**
	 *    `resolveAiProxyTarget(env)`（浏览器里没有 `process` ⇒ 直接读会炸）
	 *    ⇒ ⇒ 守卫不能只认 `process.env.` 这一种形状。
	 *
	 * @param {string} name 变量名。
	 * @returns {boolean} 有没有读。
	 */
	const envRead = (name) =>
		new RegExp(`(?:process\\.env|env)\\.${name}\\b`).test(code);

	// 正向 ①：这条规则**存在**，且 target 指向回环地址 + 端口。
	if (!code.includes("'/ai-api/'")) {
		report(
			'frontend/config/proxy.ts',
			'没有 `/ai-api/` 这条代理规则 ⇒ 浏览器就没有那道门了（AI 页面会 404 / 落到 SPA）',
		);
	} else {
		// target 的**默认形状**必须是「回环地址 + 端口」。
		// ⇒ 允许写成模板串（`http://127.0.0.1:${port}`）⇒ 不许写死成公网地址。
		const loopbackTarget = code.match(/http:\/\/127\.0\.0\.1:\$\{[^}]+\}/);
		if (!loopbackTarget) {
			report(
				'frontend/config/proxy.ts',
				'/ai-api/ 的 target 不指向「回环地址 + 端口」（形如 http://127.0.0.1:${port}）' +
					'⇒ 不许指向公网或别的服务',
			);
		}
	}

	// 正向 ②：target **必须可被环境变量覆盖** ⇒ 不许纯写死端口。
	if (!envRead('AI_PROXY_TARGET')) {
		report(
			'frontend/config/proxy.ts',
			'代码里没有读 `AI_PROXY_TARGET` ⇒ target 不可覆盖 ⇒ 换端口就得改代码',
		);
	}
	if (!envRead('AI_PORT')) {
		report(
			'frontend/config/proxy.ts',
			'代码里没有读 `AI_PORT` ⇒ 端口不可配 ⇒ 与 `ai/` 模块的 `AI_PORT` 对不上',
		);
	}
	// 反过来：target 不许是**一整块写死的**（`||` 后面必须还有变量或模板串）。
	if (/(?:process\.env|env)\.AI_PROXY_TARGET\s*\|\|\s*['"]https?:\/\/[^'"]+['"]/.test(code)) {
		report(
			'frontend/config/proxy.ts',
			'AI_PROXY_TARGET 的兜底值是**写死的地址** ⇒ 不许纯写死端口（要用可配的端口变量）',
		);
	}

	// 正向 ③：必须带 pathRewrite（`/ai-api/chat` ⇒ `/chat` ⇒ AI 服务才认）。
	if (!/pathRewrite\s*:\s*\{[^}]*'\^?\/ai-api\//.test(code)) {
		report(
			'frontend/config/proxy.ts',
			'/ai-api/ 规则没有 pathRewrite ⇒ AI 服务收到的是 /ai-api/chat ⇒ 它只认 /chat ⇒ 404',
		);
	}
}

if (violations.length > 0) {
	console.error('✗ 「浏览器不许直连后端端口」验收失败：');
	for (const violation of violations) {
		console.error(`  - ${violation.where}：${violation.detail}`);
	}
	process.exit(1);
}

console.log(
	'✓ 浏览器不许直连后端端口：`frontend/src/`（.ts/.tsx）零直连字面量 · AI 页面走相对路径 /ai-api/… · `config/proxy.ts` 的 /ai-api/ 规则在位（回环地址 + 端口可配 + pathRewrite）',
);
