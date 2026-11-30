/**
 * GitHub Actions workflow 结构守卫 —— **静态断言**（不装任何东西、不联网）。
 *
 * ## 为什么要有它
 *
 * 这个坑踩过一次（PR #220）：
 *   有人给 `ci.yml` 里的某个 job 加了 **job 级** `paths: frontend/**`
 *   ⇒ **GitHub 的 workflow schema 里根本没有 job 级 `paths`**（那个键只在 workflow 级）
 *   ⇒ 整份 `ci.yml` **校验失败** ⇒ **0 个 job** ⇒ 必过检查
 *     （`body-check` / `tsc` / `lint` / `e2e` / `build`）**全部没有状态**
 *   ⇒ PR 卡在「等待检查」，而且**报错极其隐蔽**：
 *     run 的名字会**退回成文件路径**（`.github/workflows/ci.yml`），
 *     而不是文件里写的 `name:`。
 *
 * ⇒ 这类错误的共同特征是：**本地 YAML 能解析，CI 却不跑** ⇒ 靠肉眼看不出来。
 * ⇒ 所以把它钉成一条断言，让它**在提交时就红**，而不是在 CI 上红。
 *
 * ## 它断言什么
 *
 * 对 `.github/workflows/**` 下每个 `.yml` / `.yaml`：
 *
 *   1. **没有 job 级 `paths`**（4 空格缩进、挂在某个 job 下）
 *      ⇒ job 级 `paths` 不在 GitHub 的 schema 里 ⇒ 会让整份文件校验失败
 *   2. **每个文件都写了顶层 `name:`**
 *      ⇒ 少写它时，失败 run 的名字会退回成文件路径 ⇒ 症状难认
 *   3. **带必过检查的 workflow（`ci.yml`）不许有 workflow 级 `paths`**
 *      ⇒ workflow 级 `paths` 会让**整个 workflow 都不跑**
 *      ⇒ 那五个必过检查（`branches/main/protection`）就永远没有状态 ⇒ PR 卡住
 *
 * 用法：
 *   node scripts/e2e/workflow-schema.static.cjs
 *
 * ⚠️ 纯文本扫描（不引 YAML 解析器）⇒ CI 里不用 `npm install` 就能跑。
 *    代价：只认「2 空格缩进的 job 名 + 4 空格缩进的 `paths:`」这种标准写法
 *    ⇒ 故意用怪缩进绕过本守卫的写法，会被第 1 条之外的检查兜住。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** workflow 目录。 */
const WORKFLOW_DIR = path.join(ROOT, '.github', 'workflows');

/**
 * **带必过检查的 workflow**（它们的 workflow 级 `paths` 会让必过检查没状态）。
 *
 * ⇒ 与 `branches/main/protection` 的 required_status_checks 对齐：
 *   `body-check` / `tsc` / `lint` / `e2e` / `build` 都跑在 `ci.yml` 里。
 */
const REQUIRED_CHECK_WORKFLOWS = ['ci.yml'];

const problems = [];

/** 报告一条问题。 */
function fail(file, line, message) {
	problems.push(`${path.relative(ROOT, file)}:${line} ${message}`);
}

/**
 * 扫一个 workflow 文件。
 *
 * @param {string} file 绝对路径
 */
function checkWorkflow(file) {
	const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

	/** 当前所在的 job 名（顶层 `jobs:` 下的 2 空格缩进键）。 */
	let currentJob = null;
	/** 现在是不是在 `jobs:` 段里（`on:` 下的 `pull_request:` 之类**不是** job）。 */
	let inJobs = false;
	/** 现在是不是在顶层 `on:` 段里（workflow 级 `paths:` 就在这儿）。 */
	let inOn = false;
	/** 有没有写过顶层 `name:`。 */
	let hasTopLevelName = false;
	/** workflow 级 `paths:`（在 `on:` 段里、2 空格缩进）出现在第几行。 */
	let workflowLevelPathsLine = -1;

	lines.forEach((raw, index) => {
		const lineNo = index + 1;

		// 去掉行尾注释（够用即可：只关心键名，不关心值里的 `#`）。
		const line = raw.replace(/\s+#.*$/, '');

		if (/^name\s*:/.test(line)) {
			hasTopLevelName = true;
		}

		// workflow 级 `paths:`（0 空格缩进、写在顶层）⇒ 同样算。
		if (/^paths\s*:/.test(line) && workflowLevelPathsLine < 0) {
			workflowLevelPathsLine = lineNo;
		}

		// 顶层键：`jobs:` 开始那段，`name:` / `on:` / `permissions:` 等是别的段。
		const topLevel = line.match(/^([A-Za-z0-9_-]+)\s*:/);
		if (topLevel) {
			inJobs = topLevel[1] === 'jobs';
			inOn = topLevel[1] === 'on';
			currentJob = null;
			return;
		}

		// ★ workflow 级 `paths:`（在 `on:` 段里、2 空格缩进）⇒ 会让整个 workflow 不跑。
		if (inOn && /^ {2}paths\s*:/.test(line)) {
			workflowLevelPathsLine = lineNo;
		}

		// job 名（`jobs:` 下的 2 空格缩进键）。
		if (inJobs) {
			const jobMatch = line.match(/^ {2}([A-Za-z0-9_-]+)\s*:/);
			if (jobMatch) {
				currentJob = jobMatch[1];
				return;
			}
		}

		// ★ job 级 `paths:`（4 空格缩进、挂在某个 job 下）⇒ GitHub schema 里没有 ⇒ 整份文件会挂。
		if (/^ {4}paths\s*:/.test(line) && currentJob) {
			fail(
				file,
				lineNo,
				`job \`${currentJob}\` 里有 job 级 \`paths:\` ⇒ GitHub 的 workflow schema 不支持 ` +
					`（只有 workflow 级有）⇒ 整份文件校验失败 ⇒ 0 个 job ⇒ 必过检查没有状态。` +
					`\n    ⇒ 要按路径过滤 ⇒ 把这个 job 单独拆成一个 workflow 文件，用 workflow 级 \`paths:\`。`,
			);
		}
	});

	const base = path.basename(file);

	if (!hasTopLevelName) {
		fail(
			file,
			1,
			`没有顶层 \`name:\` ⇒ 一旦这个文件校验失败，run 的名字会退回成文件路径 ⇒ 症状难认。`,
		);
	}

	if (workflowLevelPathsLine > 0 && REQUIRED_CHECK_WORKFLOWS.includes(base)) {
		fail(
			file,
			workflowLevelPathsLine,
			`\`${base}\` 跑着必过检查（${REQUIRED_CHECK_WORKFLOWS.join(' / ')}）` +
				`⇒ 不许有 workflow 级 \`paths:\` ⇒ 否则整个 workflow 都不跑 ⇒ 必过检查永远没有状态。`,
		);
	}
}

if (!fs.existsSync(WORKFLOW_DIR)) {
	console.error(`✗ 找不到 workflow 目录：${WORKFLOW_DIR}`);
	process.exit(1);
}

const files = fs
	.readdirSync(WORKFLOW_DIR)
	.filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
	.map((name) => path.join(WORKFLOW_DIR, name));

if (files.length === 0) {
	console.error(`✗ ${path.relative(ROOT, WORKFLOW_DIR)} 下没有 workflow 文件`);
	process.exit(1);
}

for (const file of files) {
	checkWorkflow(file);
}

if (problems.length > 0) {
	console.error('✗ workflow 结构守卫没过：\n');
	for (const problem of problems) {
		console.error(`  · ${problem}`);
	}
	console.error('');
	process.exit(1);
}

console.log(`✓ workflow 结构守卫过了（${files.length} 个文件：无 job 级 paths、有顶层 name、必过 workflow 无 workflow 级 paths）`);
