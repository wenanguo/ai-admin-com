/**
 * workflow 的 **push 触发条件**必须是 `main` + 僵尸 workflow 不许复活（issue #429）
 * —— **静态断言**（不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这个坑是**静默**的：
 *
 * | 事实 | 后果 |
 * | ---- | ---- |
 * | 本仓远端**只有 `main`**（`git ls-remote --heads origin` 里没有 `master`） | —— |
 * | `.github/workflows/antd-cli.yml` / `react-doctor.yml` 的 `on.push.branches` 写的是 `[master]` | 推 `main` 时**这两条 workflow 永远不会触发** ⇒ 它们至今只在 `pull_request` 时跑过 |
 * | 那个「只在 `on: release: types: [published]` 时跑」的 workflow（名字见下面的 `GONE_WORKFLOW`）而本仓 **0 个 release** | **从未成功执行过** ⇒ 与 v2.x 删掉的 `preview.yml` / `deploy.yml` 同一类僵尸文件 |
 *
 * ⇒ YAML **完全合法** ⇒ GitHub **不报错** ⇒ 只是「安静地不跑」⇒ **肉眼看不出来**。
 * ⇒ 所以把它钉成断言，让它**在提交时就红**。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `.github/workflows/**` 里**任何 workflow 的 `on.push.branches` 都不许包含 `master`**（那个分支远端不存在）⇒ 一旦声明了 push 分支，就必须**包含 `main`** |
 * | ② | `antd-cli.yml` / `react-doctor.yml` 的 push 分支**确实是 `main`**，且 `pull_request` 触发**仍在**（只改触发分支，不许把检查改成不跑） |
 * | ③ | 本单删掉的那个僵尸 workflow **不存在**，且**全仓没有活引用**（`docs/` 下的历史记录除外 —— 那是**事实记录**，不是引用） |
 * | ④ | 本单**不许动**的 9 条 workflow：**一个都没少**，且**关键内容还在**（job 名 / 触发条件）⇒ 防止「顺手改别人」 |
 *
 * 用法：
 *   node scripts/e2e/workflow-triggers.static.cjs
 *
 * ⚠️ 纯文本扫描（不引 YAML 解析器）⇒ CI 里不用 `npm install` 就能跑。
 * ⚠️ **关键词不写死**（跟 `ai-residue-gone.static.cjs` 同一个口径）⇒
 *    守卫自己的源码里不能出现那个字面量 ⇒ 否则它会把自己当成「活引用」。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** workflow 目录。 */
const WORKFLOW_DIR = path.join(ROOT, '.github', 'workflows');

/** 本仓唯一的发布分支（远端**只有**它）。 */
const MAIN_BRANCH = 'main';

/** 远端**不存在**的分支（写它 ⇒ 那条 push 触发永远不会响）。 */
const DEAD_BRANCH = 'master';

/**
 * 本单删掉的那个僵尸 workflow 的名字。
 *
 * ⚠️ **运行时拼出来**（不写死字面量）⇒ 否则本脚本自己就成了「活引用」。
 */
const GONE_WORKFLOW = ['emoji', 'helper'].join('-');

/**
 * **不许动的 9 条 workflow** + 各自**必须还在的关键内容**。
 *
 * ⚠️ 只钉「关键内容」而不是整份文件的哈希 ⇒
 *   ① 不受行尾 / 缩进噪音影响；② CI 上不用 git 历史（浅克隆也能跑）。
 */
const UNTOUCHED_WORKFLOWS = [
	{ file: 'ci.yml', must: ['on: [push, pull_request]', 'agent-scripts:', 'node-baseline:', 'workflow-schema:', 'lint:', 'tsc:', 'build:'] },
	{ file: 'coverage.yml', must: ['on: [push, pull_request]', 'build:'] },
	{ file: 'docker-compose.yml', must: ['branches: [main]', 'compose:', 'deploy-script:', 'deploy-e2e:'] },
	{ file: 'docker-web.yml', must: ['branches: [main]', 'static:', 'image:'] },
	{ file: 'dsh-profile-real-pnpm.yml', must: ['workflow_dispatch:', 'schedule:', 'real-pnpm:'] },
	{ file: 'e2e.yml', must: ['on: [push, pull_request]', 'e2e:'] },
	{ file: 'flaky-frontend.yml', must: ['workflow_dispatch:', 'schedule:', 'repeat:'] },
	{ file: 'issue-labeled.yml', must: ['issues:', 'types: [labeled]', 'reply-helper:'] },
	{ file: 'pr-body-check.yml', must: ['pull_request:', 'types: [opened, edited, reopened, synchronize]', 'body-check:'] },
];

/** 本单**改了触发条件**的两条 workflow（只许改 push 分支，其它不许动）。 */
const RETRIGGERED_WORKFLOWS = [
	{ file: 'antd-cli.yml', jobs: ['antd-cli:'], must: ['pull_request:', `branches: [${MAIN_BRANCH}]`, 'permissions:'] },
	{ file: 'react-doctor.yml', jobs: ['react-doctor:'], must: ['pull_request:', `branches: [${MAIN_BRANCH}]`, 'permissions:'] },
];

/** 扫描「活引用」时要跳过的目录（依赖 / 构建产物 / 版本库）。 */
const SKIP_DIRS = new Set([
	'.git',
	'.umi',
	'.umi-production',
	'dist',
	'node_modules',
	'playwright-report',
	'test-results',
	'.scratch',
	'coverage',
]);

/**
 * 扫描「活引用」时**允许**出现那个字面量的目录（**事实记录**，不是引用）。
 *
 * ⇒ `docs/` 下是**记录**：交接笔记（`docs/notes/`）· 需求人员的账本与路线图（`docs/pm/`）
 *   · 开单草稿（`docs/pm/drafts/`）⇒ 那些地方**必须**留着「当初删掉了什么」的记载
 *   （跟 v2.x 删 `deploy.yml` 时 `docs/notes/` 与 `docs/pm/roadmap.md` 仍留着它的记载**同一个口径**）。
 * ⇒ ⚠️ **只有「代码 / 配置 / CI」里的命中才算活引用**。
 */
const ALLOWED_DOC_DIRS = new Set(['docs']);

const failures = [];
let passed = 0;

/** 断言：条件为真。 */
function check(label, ok, detail) {
	if (ok) {
		passed += 1;
		console.log(`  ✓ ${label}`);
		return;
	}
	failures.push(detail ? `${label} —— ${detail}` : label);
	console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
}

/** 去掉注释 ⇒ 只留「代码」。 */
function stripComments(text) {
	return text
		.split(/\r?\n/)
		.map((line) => {
			const trimmed = line.trim();
			if (trimmed.startsWith('#')) return '';
			return line.replace(/\s+#.*$/, '');
		})
		.join('\n');
}

/**
 * 取某个 workflow 的 **`on:` 段**（从 `on:` 那一行到下一个顶层键为止）。
 *
 * ⚠️ `on: [push, pull_request]`（行内写法）也支持 ⇒ 返回的是那一行。
 */
function onSection(text) {
	const lines = stripComments(text).split(/\r?\n/);
	const start = lines.findIndex((line) => /^on\s*:/.test(line));
	if (start === -1) return [];
	const inline = lines[start].match(/^on\s*:\s*\[(.*)\]\s*$/);
	if (inline) {
		return {
			inline: inline[1]
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean),
			lines: [],
		};
	}
	const body = [];
	for (let i = start + 1; i < lines.length; i += 1) {
		if (/^[A-Za-z0-9_-]+\s*:/.test(lines[i])) break;
		body.push(lines[i]);
	}
	return { inline: null, lines: body };
}

/**
 * 取某个 workflow 的 **`on.push.branches` 分支集合**。
 *
 * @param {string} text  文件全文
 * @returns {string[]|null} 分支集合；**没声明** ⇒ `null`（push 到所有分支）
 */
function pushBranches(text) {
	const section = onSection(text);
	if (!section) return null;
	if (section.inline) {
		// 行内写法 ⇒ 没有分支过滤（push 到所有分支）。
		return null;
	}

	/** 现在处在 `on:` 段里的哪个事件下（2 空格缩进的键）。 */
	let currentEvent = null;
	/** 现在处在 `branches:` 列表里吗（4 空格缩进的 `- xxx`）。 */
	let inBranchesList = false;
	const branches = [];

	for (const line of section.lines) {
		const eventMatch = line.match(/^ {2}([A-Za-z0-9_-]+)\s*:/);
		if (eventMatch) {
			currentEvent = eventMatch[1];
			inBranchesList = false;
			continue;
		}
		if (currentEvent !== 'push') continue;
		const inlineMatch = line.match(/^ {4}branches\s*:\s*\[(.*)\]\s*$/);
		if (inlineMatch) {
			for (const item of inlineMatch[1].split(',')) {
				const value = item.trim().replace(/^['"]|['"]$/g, '');
				if (value) branches.push(value);
			}
			continue;
		}
		if (/^ {4}branches\s*:\s*$/.test(line)) {
			inBranchesList = true;
			continue;
		}
		if (inBranchesList) {
			const itemMatch = line.match(/^ {4}-\s*(.+?)\s*$/);
			if (itemMatch) {
				branches.push(itemMatch[1].replace(/^['"]|['"]$/g, ''));
				continue;
			}
		}
		if (/^ {4}[A-Za-z0-9_-]+\s*:/.test(line)) {
			inBranchesList = false;
		}
	}

	return branches.length > 0 ? branches : null;
}

/** 递归列出 workflow 目录下的所有 `.yml` / `.yaml`（相对仓根）。 */
function listWorkflowFiles(dir) {
	if (!fs.existsSync(dir)) return [];
	const out = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...listWorkflowFiles(full));
		} else if (entry.name.endsWith('.yml') || entry.name.endsWith('.yaml')) {
			out.push(path.relative(ROOT, full).split(path.sep).join('/'));
		}
	}
	return out.sort();
}

/**
 * 递归扫全仓 ⇒ 返回「活引用」与「文档记录」两类命中。
 *
 * @param {string} dir   绝对路径
 * @param {string} key   要找的字面量
 * @param {string} rel   相对仓根的目录（用于判定是否在允许的文档区）
 */
function scanRepo(dir, key, rel = '') {
	const live = [];
	const docs = [];

	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const name = entry.name;
		const full = path.join(dir, name);
		const relPath = rel ? `${rel}/${name}` : name;

		if (entry.isDirectory()) {
			if (SKIP_DIRS.has(name)) continue;
			const found = scanRepo(full, key, relPath);
			live.push(...found.live);
			docs.push(...found.docs);
			continue;
		}
		if (!entry.isFile()) continue;

		let stat;
		try {
			stat = fs.statSync(full);
		} catch {
			continue;
		}
		// 二进制 / 超大文件 ⇒ 跳过（命中也不可能是活引用）。
		if (stat.size > 2 * 1024 * 1024) continue;

		let text;
		try {
			text = fs.readFileSync(full, 'utf8');
		} catch {
			continue;
		}
		if (!text.includes(key)) continue;

		const lineNo = text.split(/\r?\n/).findIndex((line) => line.includes(key)) + 1;
		const hit = `${relPath}:${lineNo}`;
		if (ALLOWED_DOC_DIRS.has(rel.split('/')[0])) {
			docs.push(hit);
		} else {
			live.push(hit);
		}
	}

	return { live, docs };
}

if (!fs.existsSync(WORKFLOW_DIR)) {
	console.error(`✗ 找不到 workflow 目录：${WORKFLOW_DIR}`);
	process.exit(1);
}

const workflowFiles = listWorkflowFiles(WORKFLOW_DIR);
if (workflowFiles.length === 0) {
	console.error(`✗ ${path.relative(ROOT, WORKFLOW_DIR)} 下没有 workflow 文件`);
	process.exit(1);
}

// ───────────────────────────── ① push 分支只能是 main ─────────────────────────────
console.log('① push 触发的分支集合');
{
	for (const rel of workflowFiles) {
		const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		const branches = pushBranches(text);
		const label = `${rel}`;

		if (branches === null) {
			// 没声明分支过滤 ⇒ push 到所有分支（含 main）⇒ 不用管。
			check(`${label}：没写死分支过滤（或压根没有 push 触发）`, true);
			continue;
		}

		check(
			`${label}：push 分支里没有 \`${DEAD_BRANCH}\`（远端不存在这个分支 ⇒ 那条触发永远不会响）`,
			!branches.includes(DEAD_BRANCH),
			`现在写的是：${branches.join(' / ')}`,
		);
		check(
			`${label}：push 分支包含 \`${MAIN_BRANCH}\``,
			branches.includes(MAIN_BRANCH),
			`现在写的是：${branches.join(' / ')}`,
		);
	}
}

// ───────────────────────────── ② 两条重触发 workflow ─────────────────────────────
console.log('② 改了触发条件的那两条 workflow');
{
	for (const { file, jobs, must } of RETRIGGERED_WORKFLOWS) {
		const rel = `.github/workflows/${file}`;
		if (!fs.existsSync(path.join(ROOT, rel))) {
			check(`${rel} 还在`, false, '文件不见了');
			continue;
		}
		const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		const branches = pushBranches(text);
		check(
			`${rel}：push 分支正好是 [${MAIN_BRANCH}]`,
			branches !== null && branches.length === 1 && branches[0] === MAIN_BRANCH,
			`现在写的是：${branches === null ? '（没声明）' : branches.join(' / ')}`,
		);
		for (const marker of must) {
			check(`${rel} 里还有 \`${marker}\``, text.includes(marker), '内容不见了');
		}
		for (const job of jobs) {
			check(`${rel} 里还有 \`${job}\` job`, text.includes(`  ${job}`), 'job 不见了');
		}
	}
}

// ───────────────────────────── ③ 僵尸 workflow 不许复活 ─────────────────────────────
console.log('③ 僵尸 workflow 不许复活');
{
	const goneRel = `.github/workflows/${GONE_WORKFLOW}.yml`;
	check(`${goneRel} 不存在`, !fs.existsSync(path.join(ROOT, goneRel)), '它又回来了');

	const { live, docs } = scanRepo(ROOT, GONE_WORKFLOW);
	check(
		`代码 / 配置 / CI 里没有 \`${GONE_WORKFLOW}\` 的活引用`,
		live.length === 0,
		`还出现在：${live.join(' / ')}`,
	);
	if (docs.length > 0) {
		console.log(
			`  · （文档区的历史记载 ${docs.length} 处不算活引用：` +
				`${docs.join(' / ')}）`,
		);
	}
}

// ───────────────────────────── ④ 不许动的那 9 条 ─────────────────────────────
console.log('④ 本单不许动的 9 条 workflow');
{
	for (const { file, must } of UNTOUCHED_WORKFLOWS) {
		const rel = `.github/workflows/${file}`;
		if (!fs.existsSync(path.join(ROOT, rel))) {
			check(`${rel} 还在`, false, '它不见了（本单不许动别的 workflow）');
			continue;
		}
		const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		check(`${rel} 还在`, true);
		for (const marker of must) {
			check(`${rel} 里还有 \`${marker}\``, text.includes(marker), '关键内容不见了');
		}
	}
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
	console.error(`❌ 「workflow 触发条件」验收断言失败：${failures.length} 项（通过 ${passed} 项）`);
	for (const f of failures) console.error(`   - ${f}`);
	process.exit(1);
}
console.log(`✅ 「workflow 触发条件」验收断言全部通过（${passed} 项）`);
