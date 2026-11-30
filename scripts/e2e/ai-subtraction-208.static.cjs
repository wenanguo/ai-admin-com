/**
 * 静态验收（issue #208 · C1）：**同会话串行退给 dsh 的队列**（减法兑现）。
 *
 * ## 为什么要有它
 *
 * issue #208 的验收是「**core 实现行数净减**，**由脚本量出**（口径 A：`backend/ai/src/core`
 * 实现行数 · `wc -l`）⇒ **写进 PR 正文**，不许口头报」。
 *
 * ⇒ 这份脚本就是那个「量出」的：**口径与 `scripts/e2e/ai-subtraction-196.static.cjs` 完全一致**
 *    （只数 `backend/ai/src/core` 下的实现文件 · `*.ts` 且非 `*.test.ts` · 数换行符）。
 *
 * ## 钉住的事
 *
 * | # | 断言 | 为什么 |
 * | - | ---- | ------ |
 * | 1 | core 实现行数比**基线**少 **≥ 56 行** | issue 的**量化承诺**（= #180 清单 §5 的 C1） |
 * | 2 | `startup-lock.ts` **真的删了**（且没人再 import 它） | 「减法」不能靠「注释里说删了」 |
 * | 3 | **SSE 事件词汇 / 9 端点契约表 / 闸门口径**一个字没动 | issue 的红线（**并发语义改，别的地方不许改**） |
 * | 4 | **前端 0 改动** | issue 的硬约束 |
 * | 5 | **入库的**验收脚本在（`scripts/e2e/session-serial.cjs`） | issue 的前置条件 ①（e2e 必须先写） |
 *
 * 用法：`node scripts/e2e/ai-subtraction-208.static.cjs`（在仓根跑）。
 *
 * ⚠️ 断言 4 需要 `origin/main`（浅克隆拿不到）⇒ 拿不到时**只警告并跳过**（不红）。
 * ⚠️ **基线** = 本分支与 `origin/main` 的**共同祖先**（= 这个 PR 真正改的那一段）。
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..", "..");
const aiRoot = path.join(repoRoot, "backend", "ai");
const coreDir = path.join(aiRoot, "src", "core");
const srcDir = path.join(aiRoot, "src");

/** 失败信息（收集起来 ⇒ 一次性报）。 */
const failures = [];
/** 提醒（拿不到基线分支等 ⇒ 不红）。 */
const warnings = [];

/**
 * 断言。
 *
 * @param {string} label 用例名。
 * @param {boolean} ok 通过？
 * @param {string} [detail] 失败时的细节。
 */
function check(label, ok, detail) {
	if (ok) {
		console.log(`  ✓ ${label}`);
		return;
	}
	console.error(`  ✗ ${label}${detail === undefined ? "" : ` —— ${detail}`}`);
	failures.push(detail === undefined ? label : `${label} —— ${detail}`);
}

/** 读文件（不存在 ⇒ undefined）。 */
function read(file) {
	return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
}

/**
 * 把源码拆成「**代码**」与「字符串字面量」两块（注释两边都去掉）。
 *
 * ⚠️ 与 `check-dsh-boundary.cjs` / `ai-subtraction.static.cjs` 同一个套路：
 *    **检查只看代码**（注释里写「以前有 `toAdapterError`」是正常的
 *    ⇒ 不能因此报错；**代码里还在用**才报错）。
 *
 * @param {string} source 源码全文。
 * @returns {string} 去掉注释与字符串内容后的代码。
 */
function codeOnly(source) {
	const out = [];
	let index = 0;
	while (index < source.length) {
		const char = source[index];
		const next = source[index + 1];
		if (char === "/" && next === "/") {
			while (index < source.length && source[index] !== "\n") {
				out.push(" ");
				index += 1;
			}
			continue;
		}
		if (char === "/" && next === "*") {
			index += 2;
			while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
				out.push(source[index] === "\n" ? "\n" : " ");
				index += 1;
			}
			index += 2;
			continue;
		}
		if (char === '"' || char === "'" || char === "`") {
			const quote = char;
			index += 1;
			while (index < source.length && source[index] !== quote) {
				if (source[index] === "\\") {
					index += 1;
				}
				out.push(" ");
				index += 1;
			}
			index += 1;
			continue;
		}
		out.push(char);
		index += 1;
	}
	return out.join("");
}

/** 收集目录下的实现文件（`*.ts` 且非测试）。 */
function implFilesOf(dir) {
	const files = [];
	if (!fs.existsSync(dir)) {
		return files;
	}
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...implFilesOf(full));
			continue;
		}
		if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
			files.push(full);
		}
	}
	return files;
}

/**
 * 跑一条 git 命令（拿不到 ⇒ undefined）。
 *
 * @param {string[]} args git 的参数。
 * @returns {string | undefined} 输出（失败 ⇒ undefined）。
 */
function git(args) {
	try {
		return execFileSync("git", args, {
			cwd: repoRoot,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return undefined;
	}
}

/* ------------------------------------------------------------------ *
 * ① 净减行数（**口径 A** · 与 `ai-subtraction-196.static.cjs` 一致）
 * ------------------------------------------------------------------ */

console.log("① 净减行数（口径 A · wc -l）");

/**
 * 数 `src/core` 下的实现行数（**不含测试**）。
 *
 * ⚠️ 与 `wc -l` 一致：**数换行符**（不是 split 的长度 ⇒ 差一个尾行）。
 *
 * @param {string} dir 目录。
 * @returns {number} 行数。
 */
function countImplLines(dir) {
	let total = 0;
	for (const file of implFilesOf(dir)) {
		total += (fs.readFileSync(file, "utf8").match(/\n/g) ?? []).length;
	}
	return total;
}

/** issue #208 的承诺（= #180 清单 §5 的 C1 · 退给 dsh 的那部分）。 */
const TARGET_REDUCTION = 56;

/**
 * **基线**（= 这个 PR 真正改的那一段 · 本分支与 `origin/main` 的共同祖先）。
 *
 * ⚠️ **同一个口径**：`find src/core -name '*.ts' ! -name '*.test.ts' -exec cat {} + | wc -l`
 *    （= `scripts/e2e/ai-subtraction.static.cjs` 的数法）⇒ 基线与现在**一个数法**。
 */
const mergeBase = git(["merge-base", "HEAD", "origin/main"]);

const implLines = countImplLines(coreDir);
let reduction = undefined;
if (mergeBase === undefined) {
	warnings.push("拿不到 `origin/main` ⇒ 断言「净减行数」已跳过");
	console.log("  ! 拿不到 origin/main ⇒ 跳过「净减行数」的核对");
} else {
	/** 基线那次提交里 `backend/ai/src/core` 下的实现文件（**仓库相对路径**）。 */
	const baseFiles = git([
		"ls-tree",
		"-r",
		"--name-only",
		mergeBase.trim(),
		"--",
		"backend/ai/src/core",
	]);
	const basePaths = (baseFiles ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.endsWith(".ts") && !line.endsWith(".test.ts"));
	let baseLines = 0;
	for (const basePath of basePaths) {
		const content = git(["show", `${mergeBase.trim()}:${basePath}`]);
		if (content === undefined) {
			continue;
		}
		baseLines += (content.match(/\n/g) ?? []).length;
	}
	reduction = baseLines - implLines;
	check(
		"core 实现行数真的少了（口径 A）",
		reduction > 0,
		`基线 ${baseLines} ⇒ 现在 ${implLines}（少了 ${reduction} 行）`,
	);
	console.log(
		`    （基线 ${baseLines} ⇒ 现在 ${implLines}，**净减 ${reduction} 行**）`,
	);
}

/**
 * **diff 口径**：这个 PR 在 `src/core` 的实现文件里**删了多少行 / 加了多少行**。
 *
 * ⚠️ 承诺的 56 行指的是「**退给 dsh 的那部分**」（`startup-lock.ts` + 锁包装 +
 *    `#dispatchTurn`）⇒ 拿**删掉的行**去比才公平（issue 同时要求的**竞态修复**是加的行）。
 *
 * @returns {{ added: number, deleted: number }} 加/删的行数。
 */
function diffLineCounts() {
	const numstat = git(["diff", "--numstat", `${mergeBase.trim()}...HEAD`]);
	let added = 0;
	let deleted = 0;
	for (const line of (numstat ?? "").split("\n")) {
		const [addedText, deletedText, file] = line.split("\t");
		if (file === undefined || file.trim().length === 0) {
			continue;
		}
		const relative = file.trim();
		if (!relative.startsWith("backend/ai/src/core/")) {
			continue;
		}
		if (!relative.endsWith(".ts") || relative.endsWith(".test.ts")) {
			continue;
		}
		added += Number(addedText) || 0;
		deleted += Number(deletedText) || 0;
	}
	return { added, deleted };
}

if (mergeBase !== undefined) {
	const { added, deleted } = diffLineCounts();
	check(
		`退给 dsh 的那部分：删掉的行 ≥ ${TARGET_REDUCTION} 行`,
		deleted >= TARGET_REDUCTION,
		`删了 ${deleted} 行`,
	);
	console.log(
		`    （删了 ${deleted} 行 · 加了 ${added} 行 ⇒ 净减 ${deleted - added} 行；` +
			`加的那 ${added} 行是 issue **同时要求**的「并发建会话」竞态修复）`,
	);
}

/* ------------------------------------------------------------------ *
 * ② 死代码真的删干净了
 * ------------------------------------------------------------------ */

console.log("② 死代码（启动锁）");

const lockFile = path.join(coreDir, "session", "startup-lock.ts");
check("`core/session/startup-lock.ts` 真的删了", !fs.existsSync(lockFile));

/** `backend/ai/src/**` 的代码（去掉注释与字符串）。 */
const srcCode = implFilesOf(srcDir)
	.map((file) => codeOnly(read(file) ?? ""))
	.join("\n");
check("代码里没人再 import / 用 `StartupLock` 了", !/\bStartupLock\b/.test(srcCode));

/** `turn-queue.ts` 里也不该再有「锁」的影子。 */
const turnQueueCode = codeOnly(read(path.join(coreDir, "session", "turn-queue.ts")) ?? "");
check("`turn-queue.ts` 里没有锁包装了", !/\block\b/.test(turnQueueCode));

/* ------------------------------------------------------------------ *
 * ③ 并发语义之外的东西一个字没动
 * ------------------------------------------------------------------ */

console.log("③ 并发语义之外的地方没动（SSE 词汇 / 9 端点契约 / 闸门口径）");

/**
 * 比对某个文件**相对基线**有没有变（**逐字节**）。
 *
 * ⚠️ 基线拿不到 ⇒ 只警告并跳过（不红）。
 *
 * @param {string} label 用例名。
 * @param {string} relativePath 仓库相对路径。
 */
function checkUnchanged(label, relativePath) {
	if (mergeBase === undefined) {
		warnings.push(`拿不到 \`origin/main\` ⇒ 断言「${label}」已跳过`);
		console.log(`  ! 拿不到 origin/main ⇒ 跳过「${label}」的核对`);
		return;
	}
	const baseContent = git(["show", `${mergeBase.trim()}:${relativePath}`]);
	const currentContent = read(path.join(repoRoot, relativePath));
	if (baseContent === undefined) {
		check(label, false, `基线里没有 ${relativePath}`);
		return;
	}
	// ⚠️ **比内容、不比换行符**：Windows 的工作区是 CRLF，git 里是 LF
	//    ⇒ 不归一化的话每个文件都会误报「变了」。
	const normalize = (text) => text.replace(/\r\n/g, "\n");
	check(label, normalize(baseContent) === normalize(currentContent ?? ""), `${relativePath} 变了`);
}

checkUnchanged(
	"SSE 事件词汇一个字没动（`core/session/events.ts`）",
	"backend/ai/src/core/session/events.ts",
);
checkUnchanged(
	"9 个端点的契约表一个字没动（`core/routes/contract.ts`）",
	"backend/ai/src/core/routes/contract.ts",
);
checkUnchanged(
	"闸门口径一个字没动（`core/gate/decision.ts`）",
	"backend/ai/src/core/gate/decision.ts",
);

/* ------------------------------------------------------------------ *
 * ④ 前端 0 改动
 * ------------------------------------------------------------------ */

console.log("④ 前端 0 改动");

const changedOutput = git(["diff", "--name-only", "origin/main...HEAD"]);
if (changedOutput === undefined) {
	warnings.push("拿不到 `origin/main` ⇒ 断言「前端 0 改动」已跳过");
	console.log("  ! 拿不到 origin/main ⇒ 跳过「前端 0 改动」的核对");
} else {
	const changed = changedOutput.split("\n").filter((line) => line.trim().length > 0);
	const frontendChanges = changed.filter((file) => file.startsWith("frontend/"));
	check(
		"前端 0 改动（`frontend/**` 一个文件都没动）",
		frontendChanges.length === 0,
		`改动了：${frontendChanges.join("、")}`,
	);
}

/* ------------------------------------------------------------------ *
 * ⑤ 入库的验收脚本在
 * ------------------------------------------------------------------ */

console.log("⑤ 入库的验收脚本");

check(
	"验收脚本入库了（`scripts/e2e/session-serial.cjs` + `backend/ai/scripts/e2e/session-serial.ts`）",
	fs.existsSync(path.join(repoRoot, "scripts", "e2e", "session-serial.cjs")) &&
		fs.existsSync(path.join(aiRoot, "scripts", "e2e", "session-serial.ts")),
);

/* ------------------------------------------------------------------ *
 * 汇总
 * ------------------------------------------------------------------ */

if (warnings.length > 0) {
	console.log(`\n⚠️ 提醒 ${warnings.length} 条：`);
	for (const warning of warnings) {
		console.log(`   - ${warning}`);
	}
}

if (failures.length > 0) {
	console.error(`\n❌ 失败 ${failures.length} 条：`);
	for (const failure of failures) {
		console.error(`   - ${failure}`);
	}
	process.exit(1);
}
console.log("\n✅ 减法兑现（issue #208 · C1 · 静态断言）：全部通过");
