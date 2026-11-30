/**
 * 静态验收（issue #196）：**兑现 #180 清单的 223 行减法**。
 *
 * ## 为什么要有它
 *
 * issue #196 的验收是「**净减 223 行**，**由脚本量出**（口径 A：`backend/ai/src/core`
 * 实现行数 · `wc -l`）⇒ **写进 PR 正文**，不许口头报」。
 *
 * ⇒ 这份脚本就是那个「量出」的：**口径与 `scripts/e2e/ai-subtraction.static.cjs` 完全一致**
 *    （只数 `backend/ai/src/core` 下的实现文件 · `*.ts` 且非 `*.test.ts` · 数换行符）。
 *
 * ## 钉住的事
 *
 * | # | 断言 | 为什么 |
 * | - | ---- | ------ |
 * | 1 | core 实现行数比基线少 **≥ 223 行** | issue 的**量化目标**（= #180 清单 §7 的 1 + 2 + 3） |
 * | 2 | **死代码 / 死配置**真的删干净了 | 「减法」不能靠「注释里说删了」 |
 * | 3 | **同仓内的重复实现**真的合并了（各只剩一份） | 合并才是减法；复制两份不算 |
 * | 4 | **前端 0 改动** | issue 的硬约束（前端按 SSE 契约写 ⇒ 一字不能动） |
 *
 * 用法：`node scripts/e2e/ai-subtraction-196.static.cjs`（在仓根跑）。
 *
 * ⚠️ 断言 4 需要 `origin/main`（浅克隆拿不到）⇒ 拿不到时**只警告并跳过**（不红）。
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

/* ------------------------------------------------------------------ *
 * ① 净减行数（**口径 A** · 与 `ai-subtraction.static.cjs` 一致）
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

/**
 * **基线**（issue #196 开工前 · `main` 上的 `src/core` 实现行数）。
 *
 * ⚠️ **同一个口径**：`find src/core -name '*.ts' ! -name '*.test.ts' -exec cat {} + | wc -l`
 *    （= `scripts/e2e/ai-subtraction.static.cjs` 的数法）。
 */
const BASELINE_IMPL_LINES = 10619;
/** issue #196 的承诺（= #180 清单 §7 的 1 + 2 + 3 = 79 + 67 + 77）。 */
const TARGET_REDUCTION = 223;

const implLines = countImplLines(coreDir);
const reduction = BASELINE_IMPL_LINES - implLines;
check(
	`core 实现行数比基线少 ≥ ${TARGET_REDUCTION} 行`,
	reduction >= TARGET_REDUCTION,
	`基线 ${BASELINE_IMPL_LINES} ⇒ 现在 ${implLines}（少了 ${reduction} 行）`,
);
console.log(
	`    （基线 ${BASELINE_IMPL_LINES} ⇒ 现在 ${implLines}，**净减 ${reduction} 行**；` +
		`承诺 ${TARGET_REDUCTION} 行）`,
);

/* ------------------------------------------------------------------ *
 * ② 死代码 / 死配置真的删干净了
 * ------------------------------------------------------------------ */

console.log("② 死代码 / 死配置（§4 的纯死代码 6 项 + §3.4 的转换器）");

/** `backend/ai/src/**` 的代码（去掉注释与字符串）。 */
const srcCode = implFilesOf(srcDir)
	.map((file) => codeOnly(read(file) ?? ""))
	.join("\n");

/**
 * 死代码清单（**符号名 ⇒ 为什么它该死**）。
 *
 * ⚠️ 与 `docs/pm/减法摸底-逐文件清单.md` §4 一一对应 ⇒ 清单与代码不许漂。
 */
const DEAD_SYMBOLS = [
	["toAdapterError", "core/errors.ts 的死方法（grep 只有定义处）"],
	["AdapterErrorException", "core/errors.ts 的异常类（**要留** ⇒ 见下面的白名单）"],
	["AI_THINKING_LEVEL", "core/env/env.ts 的死配置（解析了但没人读）"],
	["THINKING_LEVELS", "core/env/env.ts 的死常量"],
	["ThinkingLevelSetting", "core/env/env.ts 的死类型"],
	["AgentToolResult", "core/session/agent-event.ts 的死类型（无任何 import）"],
	["modelParameters", "core/adapter/dsh/tools.ts 的死字段（插件侧从不读）"],
	["DshValueSchema", "core/adapter/dsh/tools.ts 的转换器类型（退给 dsh 原生 schema）"],
	["DshParameterSpec", "core/adapter/dsh/tools.ts 的转换器类型（退给 dsh 原生 schema）"],
	["toDshParameters", "core/adapter/dsh/tools.ts 的转换器（退给 dsh 原生 schema）"],
	["toDshValueSchema", "core/adapter/dsh/tools.ts 的转换器（退给 dsh 原生 schema）"],
];

/**
 * **白名单**（这些名字**要留** ⇒ 不能因为「名字里有个死词」就误报）。
 *
 * ⚠️ `AdapterErrorException` 是**活的**（`isRetryable` / HTTP 层都在用）⇒ 只查 `AdapterError`
 *    这个**类型别名**时得排除它。
 */
const ALLOWED = new Set(["AdapterErrorException"]);

for (const [symbol, why] of DEAD_SYMBOLS) {
	if (ALLOWED.has(symbol)) {
		continue;
	}
	// ⚠️ `AdapterError` 也会命中 `AdapterErrorException` ⇒ 用词边界卡住。
	const pattern = new RegExp(`\\b${symbol}\\b`);
	const hit = pattern.test(srcCode);
	check(`死代码「${symbol}」没了（${why}）`, !hit, "代码里还在用");
}

/* ------------------------------------------------------------------ *
 * ③ 同仓内的重复实现真的合并了
 * ------------------------------------------------------------------ */

console.log("③ 同仓内的重复实现（各只剩一份）");

/** 数一个符号在**代码**里出现几次（按文件分开数 ⇒ 「一份实现」= 一个文件里定义一次）。 */
function definitionsOf(symbol, dir) {
	const pattern = new RegExp(`(?:function|const|let|interface|type|class)\\s+${symbol}\\b`, "g");
	let count = 0;
	for (const file of implFilesOf(dir)) {
		const code = codeOnly(read(file) ?? "");
		count += (code.match(pattern) ?? []).length;
	}
	return count;
}

/**
 * 数一个**类型**（`interface` / `type`）的**定义处**。
 *
 * ⚠️ 与 `definitionsOf` 的区别：**不把 `import { type X }` 这种引用算成定义**
 *    ⇒ 只认「行首 + `export`? + `interface|type`」。
 *
 * @param {string} symbol 类型名。
 * @param {string} dir 目录。
 * @returns {number} 定义处数。
 */
function typeDefinitionsOf(symbol, dir) {
	const pattern = new RegExp(`^\\s*(?:export\\s+)?(?:interface|type)\\s+${symbol}\\b`, "gm");
	let count = 0;
	for (const file of implFilesOf(dir)) {
		const code = codeOnly(read(file) ?? "");
		count += (code.match(pattern) ?? []).length;
	}
	return count;
}

/**
 * 取一个**类型定义**的源码（**含字符串** ⇒ 看得见 `Pick<…>` 里挑的字段名）。
 *
 * ⚠️ 这里要的是**原文**（不是 `codeOnly()` 之后的代码）⇒ 字段名是字符串 ⇒ 会被抹掉。
 * ⚠️ 只取**这个定义**（从 `interface|type` 到配平的 `}`）⇒ 免得把**别处**的用法算进来。
 *
 * @param {string} symbol 类型名。
 * @param {string} dir 目录。
 * @returns {string} 定义的源码（找不到 ⇒ 空串）。
 */
function definitionSourceOf(symbol, dir) {
	const pattern = new RegExp(`^(?:export\\s+)?(?:interface|type)\\s+${symbol}\\b`, "m");
	for (const file of implFilesOf(dir)) {
		const source = read(file) ?? "";
		const match = pattern.exec(source);
		if (match === null) continue;
		const start = match.index;
		const brace = source.indexOf("{", start);
		if (brace < 0) return source.slice(start, start + 600);
		let depth = 0;
		for (let index = brace; index < source.length; index += 1) {
			const char = source[index];
			if (char === "{") depth += 1;
			else if (char === "}") {
				depth -= 1;
				if (depth === 0) return source.slice(start, index + 1);
			}
		}
		return source.slice(start);
	}
	return "";
}

check(
	"`parseArgs` 只剩一份（adapter/dsh 的 events.ts + persistence.ts 合一份）",
	definitionsOf("parseArgs", path.join(coreDir, "adapter", "dsh")) === 1,
	`现在 ${definitionsOf("parseArgs", path.join(coreDir, "adapter", "dsh"))} 份`,
);
check(
	"`describeError` 只剩一份（core/routes/health.ts + health-probes.ts + plugins/pm/health.ts 合一份）",
	definitionsOf("describeError", srcDir) === 1,
	`现在 ${definitionsOf("describeError", srcDir)} 份`,
);
check(
	"`bareToolName` 没了（它是 `stripMcpToolPrefix` 的特例 ⇒ 合成一个）",
	!/\bbareToolName\b/.test(srcCode),
);
check(
	"`summaryOf` 没了（与 `summarizeToolResult` 同口径 ⇒ 合一份）",
	!/\bsummaryOf\b/.test(srcCode),
);

/**
 * **两个 options 接口**（创建期 `CreateDshSessionOptions` + 运行期 `DshSessionOptions`）
 * ⇒ **公共字段只写一份**（issue #196 的形态）。
 *
 * ⚠️ 从前是两个**近乎同构**的接口各写一遍公共字段 ⇒ 改一处漏一处
 *    ⇒ 现在创建期接口 `extends Pick<DshSessionOptions, …>` ⇒ 公共字段**只写一份**。
 */
const SHARED_OPTION_FIELDS = [
	"conversationId",
	"tools",
	"toolContext",
	"systemPrompt",
	"gate",
	"tracer",
	"resume",
];

check(
	"`DshSessionOptions`（运行期）只定义一份",
	typeDefinitionsOf("DshSessionOptions", coreDir) === 1,
	`现在 ${typeDefinitionsOf("DshSessionOptions", coreDir)} 份`,
);
check(
	"`CreateDshSessionOptions`（创建期）只定义一份",
	typeDefinitionsOf("CreateDshSessionOptions", coreDir) === 1,
	`现在 ${typeDefinitionsOf("CreateDshSessionOptions", coreDir)} 份`,
);
/** 创建期接口的定义源码（含字符串 ⇒ 看得见 `Pick<…>` 里挑的字段名）。 */
const createOptionsSource = definitionSourceOf("CreateDshSessionOptions", coreDir);
check(
	"**公共字段只写一份**（创建期接口 `extends Pick<DshSessionOptions, …>`）",
	/\bextends\s+Pick<\s*DshSessionOptions\b/.test(createOptionsSource),
	"应当是 `CreateDshSessionOptions extends Pick<DshSessionOptions, …>`",
);
const missingSharedFields = SHARED_OPTION_FIELDS.filter(
	(field) => !createOptionsSource.includes(`"${field}"`),
);
check(
	`创建期接口从运行期接口里挑了公共字段（${SHARED_OPTION_FIELDS.length} 个）`,
	missingSharedFields.length === 0,
	`没挑到：${missingSharedFields.join("、")}`,
);
/** 创建期接口所在文件的源码（查「有没有把公共字段又写一遍」）。 */
const redeclaredFields = SHARED_OPTION_FIELDS.filter((field) =>
	new RegExp(`^\\s*${field}\\s*[?]?\\s*:`, "m").test(createOptionsSource),
);
check(
	"创建期接口**没有**把公共字段再写一遍",
	redeclaredFields.length === 0,
	`又写了一遍：${redeclaredFields.join("、")}`,
);
/**
 * 数 SSE 帧格式串（`event: ${…}`）在**源码**里出现几次。
 *
 * ⚠️ **必须数源码、不能数「去字符串的代码」**：格式串本身就是**模板字符串**
 *    ⇒ `codeOnly()` 会把它整个抹掉 ⇒ 用代码数永远得到 0（量不出来）。
 */
function sseFrameFormatHits(dir) {
	const pattern = /event: \$\{/g;
	let count = 0;
	for (const file of implFilesOf(dir)) {
		count += (read(file) ?? "").match(pattern)?.length ?? 0;
	}
	return count;
}

check(
	"SSE 帧格式串只写一遍（`sseFrame` 与 `frameToSse` 共用一份）",
	sseFrameFormatHits(srcDir) === 1,
	`找到 ${sseFrameFormatHits(srcDir)} 处`,
);

/* ------------------------------------------------------------------ *
 * ④ 前端 0 改动
 * ------------------------------------------------------------------ */

console.log("④ 前端 0 改动");

/**
 * 拿基线分支（`origin/main`）比对本 PR 改了哪些文件。
 *
 * ⚠️ 拿不到（浅克隆 / 没有 origin/main）⇒ **只警告并跳过**（不红）。
 *
 * @returns {string[] | undefined} 改动过的文件清单（拿不到 ⇒ undefined）。
 */
function changedFiles() {
	try {
		const output = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD"], {
			cwd: repoRoot,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
		return output.split("\n").filter((line) => line.trim().length > 0);
	} catch {
		return undefined;
	}
}

const changed = changedFiles();
if (changed === undefined) {
	warnings.push("拿不到 `origin/main` ⇒ 断言「前端 0 改动」已跳过");
	console.log("  ! 拿不到 origin/main ⇒ 跳过「前端 0 改动」的核对");
} else {
	const frontendChanges = changed.filter((file) => file.startsWith("frontend/"));
	check(
		"前端 0 改动（`frontend/**` 一个文件都没动）",
		frontendChanges.length === 0,
		`改动了：${frontendChanges.join("、")}`,
	);
}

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
console.log("\n✅ 减法兑现（issue #196 · 静态断言）：全部通过");
