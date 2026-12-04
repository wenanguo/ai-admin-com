/**
 * 模板遗留的 Pages 部署链**不许复活**（issue #288）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * `.github/workflows/deploy.yml` 是 **ant-design-pro 模板的遗留**（GitHub Pages 预览站）。
 * 逐条**查证**过（不是推测）：
 *
 * | 查证项 | 事实 |
 * | ------ | ---- |
 * | 触发分支 | `all-blocks` —— **远端不存在**（`git ls-remote` 空） |
 * | 跑过几次 | **一次都没跑过**（`gh run list --workflow deploy.yml` 空） |
 * | Pages 站点 | 仓库**根本没启用**（`gh api repos/…/pages` → 404） |
 * | `gh-pages` 分支 | **不存在** |
 * | 谁消费它 | **没有**（全仓只有它自己引用 Pages） |
 * | `cname` | 指向**别人的域名**（ant-design-pro 官方预览站） |
 *
 * ⇒ 它是一份「**看起来该跑、却永远不会跑**」的僵尸文件，还声明着 `pages: write` 权限
 *   ⇒ 而且**留着会误导人**（以为「PR 有预览」）。
 *
 * issue #288 把它**删掉**（与 #243/#244 删 Surge 预览链**同一个口径**：
 * 模板自带 · 从没成功过 · 无产物 · 无 secrets · 无消费者）。
 * ⇒ 但「删文件」本身**不钉住** ⇒ 哪天有人照模板「顺手」把它加回来 ⇒ 又是一份僵尸文件
 * ⇒ ⇒ 所以钉成一条断言。
 *
 * ⚠️ **以后若真的要 GitHub Pages 部署 ⇒ 另开一条正经的独立单**，**不是**把这个遗留文件
 *    改个分支名就上线。至少要配齐：
 *    Pages 站点启用（现在 API 404）· 自己的 `cname`（现在指向别人的域名）·
 *    SPA 回退（404 → `index.html`，前端是单页应用）· monorepo 里的 base / 资源前缀 ·
 *    以及「管理后台是否真的公开」（**要人拍板**）。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `.github/workflows/deploy.yml` **不存在**（本单删掉的那个僵尸文件） |
 * | ② | `.github/workflows/` 下**不许再出现** `preview.pro.ant.design`（模板遗留的 Pages `cname`） |
 * | ③ | `.github/workflows/` 下**不许再出现** `all-blocks`（那个根本不存在的触发分支） |
 * | ④ | 五个**必过检查**还在（`body-check` / `tsc` / `lint` / `e2e` / `build`）⇒ 本单不许动它们 |
 * | ⑤ | 别的既有 workflow **一个都没少**（本单不许顺手改别人） |
 *
 * 用法：
 *   node scripts/e2e/deploy-gone.static.cjs
 *
 * ⚠️ 纯文本扫描 ⇒ CI 的 `agent-scripts` job（**不装依赖**）也能跑。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** workflow 目录。 */
const WORKFLOW_DIR = path.join(ROOT, '.github', 'workflows');

/** 本单删掉的那个文件（**用 `/`** ⇒ 消息里 Windows / Linux 一致）。 */
const GONE_FILE = '.github/workflows/deploy.yml';

/**
 * 模板遗留的**特征串**（任一出现 ⇒ 模板链复活了）。
 *
 * ⚠️ 只查这两个串 ⇒ **不会误伤**别的 workflow（它们都不提 Pages 预览站）。
 */
const LEGACY_MARKERS = [
	{
		marker: 'preview.pro.ant.design',
		why: '模板遗留的 Pages `cname`（ant-design-pro 官方预览站的域名 ⇒ **别人的域名**）',
	},
	{
		marker: 'all-blocks',
		why: '模板遗留的触发分支（**远端不存在** ⇒ 那个 workflow 永远不会跑）',
	},
];

/**
 * **别的既有 workflow**（本单一个都不许动 ⇒ 少一个就报）。
 *
 * ⚠️ 只钉「**不许少**」⇒ **不钉「不许多」** ⇒ 以后新增 workflow 不必改这条断言。
 */
const OTHER_WORKFLOWS = [
	'antd-cli.yml',
	'ci.yml',
	'coverage.yml',
	'docker-compose.yml',
	'docker-web.yml',
	'dsh-profile-real-pnpm.yml',
	'e2e.yml',
	'emoji-helper.yml',
	'flaky-frontend.yml',
	'issue-labeled.yml',
	'pr-body-check.yml',
	'react-doctor.yml',
];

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

/**
 * 去掉注释 ⇒ 只留「代码」。
 *
 * ⚠️ 为什么必须去：`ci.yml` 里那条新加的说明**就写在注释里**
 * ⇒ 不去注释的话，断言会把**自己的说明**当成「模板链还在」⇒ 误报。
 *
 * 规则（够用即可）：整行注释（去掉行首空白后以 `#` 开头）+ 行尾 ` #...`。
 */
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

/** 取某个**顶层键**下面那一段（到下一个顶层键为止）。 */
function topLevelBlock(text, key) {
	const lines = stripComments(text).split(/\r?\n/);
	const start = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
	if (start === -1) return '';
	const body = [];
	for (let i = start + 1; i < lines.length; i += 1) {
		// 下一个顶层键（0 空格缩进）⇒ 这一段结束。
		if (/^[A-Za-z0-9_-]+\s*:/.test(lines[i])) break;
		body.push(lines[i]);
	}
	return body.join('\n');
}

/**
 * 取某个 **job 段**（`jobs:` 下的 2 空格缩进键）到下一个同级 job 为止。
 *
 * @param {string} text  文件全文
 * @param {string} job   job 名
 * @returns {string}     那一段的代码（已去注释）
 */
function jobBlock(text, job) {
	const lines = stripComments(text).split(/\r?\n/);
	const start = lines.findIndex((line) => new RegExp(`^ {2}${job}\\s*:`).test(line));
	if (start === -1) return '';
	const body = [];
	for (let i = start + 1; i < lines.length; i += 1) {
		if (/^ {2}[A-Za-z0-9_-]+\s*:/.test(lines[i])) break;
		body.push(lines[i]);
	}
	return body.join('\n');
}

/** 取一段代码里的**键名**（2 空格缩进那一层的键）。 */
function keysOf(block) {
	return block
		.split(/\r?\n/)
		.map((line) => line.match(/^ {2}([A-Za-z0-9_-]+)\s*:/))
		.filter(Boolean)
		.map((m) => m[1]);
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

if (!fs.existsSync(WORKFLOW_DIR)) {
	console.error(`✗ 找不到 workflow 目录：${WORKFLOW_DIR}`);
	process.exit(1);
}

const workflowFiles = listWorkflowFiles(WORKFLOW_DIR);

if (workflowFiles.length === 0) {
	console.error(`✗ ${path.relative(ROOT, WORKFLOW_DIR)} 下没有 workflow 文件`);
	process.exit(1);
}

// ───────────────────────────── ① 僵尸文件没了 ─────────────────────────────
console.log('① 模板遗留的 deploy.yml 没了');
check(
	`\`${GONE_FILE}\` 不存在`,
	!fs.existsSync(path.join(ROOT, GONE_FILE)),
	'它又回来了（一次都没跑过 · Pages 没启用 · cname 是别人的域名 ⇒ 纯僵尸文件）',
);

// ───────────────────────────── ②③ 特征串不许复活 ─────────────────────────────
console.log('②③ 模板遗留的特征串不许再出现在 workflow 里');
for (const { marker, why } of LEGACY_MARKERS) {
	const hits = [];
	for (const rel of workflowFiles) {
		const text = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
		text.split(/\r?\n/).forEach((line, index) => {
			if (line.includes(marker)) hits.push(`${rel}:${index + 1}`);
		});
	}
	check(
		`workflow 里没有 \`${marker}\`（${why}）`,
		hits.length === 0,
		`还出现在：${hits.join(' / ')}`,
	);
}

// ───────────────────────────── ④ 必过检查不许被动 ─────────────────────────────
console.log('④ 五个必过检查还在');
{
	const ciText = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
	const ciJobs = keysOf(topLevelBlock(ciText, 'jobs'));
	for (const job of ['tsc', 'lint', 'build']) {
		check(`ci.yml 里还有 \`${job}\` job`, ciJobs.includes(job), `ci.yml 的 job：${ciJobs.join(' / ')}`);
	}
	const bodyCheck = fs.readFileSync(
		path.join(ROOT, '.github', 'workflows', 'pr-body-check.yml'),
		'utf8',
	);
	check(
		'`pr-body-check.yml` 里还有 `body-check` job',
		jobBlock(bodyCheck, 'body-check').length > 0,
		'`body-check` job 不见了',
	);
	const e2eText = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'e2e.yml'), 'utf8');
	check('`e2e.yml` 里还有 `e2e` job', jobBlock(e2eText, 'e2e').length > 0, '`e2e` job 不见了');
}

// ───────────────────────────── ⑤ 别的 workflow 一个都不许少 ─────────────────────────────
console.log('⑤ 别的既有 workflow 都还在');
{
	for (const name of OTHER_WORKFLOWS) {
		check(
			`.github/workflows/${name} 还在`,
			workflowFiles.includes(`.github/workflows/${name}`),
			'它不见了（本单不许动别的 workflow）',
		);
	}
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
	console.error(`❌ 「模板遗留的 Pages 部署链不许复活」验收断言失败：${failures.length} 项（通过 ${passed} 项）`);
	for (const f of failures) console.error(`   - ${f}`);
	process.exit(1);
}
console.log(`✅ 「模板遗留的 Pages 部署链不许复活」验收断言全部通过（${passed} 项）`);
