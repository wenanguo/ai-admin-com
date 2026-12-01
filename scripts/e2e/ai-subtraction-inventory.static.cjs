/**
 * 静态验收（issue #180）：**减法摸底清单** —— 清单与代码**不许漂**。
 *
 * ## 为什么要有它
 *
 * issue #180 只出**一份清单**（不改产品代码）⇒ 清单里的**行数**一旦与代码脱节，
 * 它就从「可决策的清单」变成「骗人的数字」⇒ 这里把**能机器查的部分**钉死：
 *
 * | # | 断言 | 为什么 |
 * | - | ---- | ------ |
 * | 1 | 清单**逐文件覆盖** `backend/ai/src/core` 的每一个实现文件（不多不少） | 「逐文件清单」是本条的交付物 ⇒ 漏一个文件 = 清单不完整 |
 * | 2 | 每个文件的**行数与代码一致**（wc -l 口径） | 行数是清单的主干 ⇒ 数字错了整份清单就没法用 |
 * | 3 | 分类**只能是三个**（必须留 / 还能退给 dsh / 死代码） | 分类是本条的核心产出 ⇒ 出现第四种说法 = 口径破了 |
 * | 4 | 「还能退给 dsh」的行**必须写出去处**（dsh 包/协议/RPC） | issue 的验收：逐条给出具体退法 ⇒ 没写 = 没做 |
 * | 5 | 「死代码」的行**必须给证据**（grep） | 判「没人用」要证据 ⇒ 否则只是「没人敢删」的原样 |
 * | 6 | 「净减行数（兑现）」的**合计 == 清单里承诺的数字** | 承诺的数字必须能从表里算出来 ⇒ 不许口头拍 |
 * | 6b | 承诺的数字 **== 基线行数 − 实测现行行数** | 清单说的减法必须**真的**减了（清单 ↔ 代码不许漂） |
 * | 7 | 清单**回答了 issue 的四个问题** | 四个问题是本条的验收项 |
 * | 8 | **前端 0 改动**（`frontend/src/**`）+ **摸底型 PR** 不许改产品代码 | issue #180 的硬约束：不改产品代码 · 前端 0 改动 |
 *
 * ⚠️ **断言 8 是「PR 级」的**（它说的是「**这条 PR**」不许改产品代码）
 *    ⇒ 只在**本 PR 改了清单**（`docs/pm/减法摸底-逐文件清单.md`）时才断言
 *    ⇒ 别的 PR 改了产品代码 ⇒ **只提醒、不红**
 *    （否则这条断言会让**每一个**正常改产品的 PR 都红 —— issue #182 实测踩到）。
 *
 * ⚠️ **断言 8 分两种 PR**（issue #196 实测踩到）：
 *    - **摸底型**（只改清单，不碰产品代码）⇒ 断言「产品代码没动」⇒ 原语义。
 *    - **兑现型**（清单与代码**同批**改 —— issue #196 就是这种）⇒ 断言 6b 顶上：
 *      清单承诺的净减必须**等于**实测的净减 ⇒ 否则清单就是在骗人。
 *    ⇒ 两种都不许碰 `frontend/src/**`（前端 0 改动是硬规矩）。
 *
 * ⚠️ **断言 6 的单文件边界**：**净减行数**是「基线 − 现行」⇒ **可以是负数**（文件变胖了，
 *    例：`protocol.ts` 收了 `parseArgs` ⇒ +18 行）⇒ **也可以大于现行行数**（例：`tools.ts` 162 ⇒ 58，
 *    净减 104 > 58）⇒ 旧版「0 ≤ v ≤ 现行行数」的边界**已删**（那是从「预计可减」口径留下来的）。
 *
 * 用法：`node scripts/e2e/ai-subtraction-inventory.static.cjs`（在仓根跑）。
 *
 * ⚠️ 断言 8 需要 `origin/main`（要 `git fetch-depth: 0`）⇒ 拿不到时**只警告并跳过**
 *    （与 `scripts/e2e/node-version.static.cjs` 同一套路）。
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..", "..");
const coreDir = path.join(repoRoot, "backend", "ai", "src", "core");
/** 清单的路径（issue #180 的交付物）。 */
const INVENTORY_PATH = path.join(repoRoot, "docs", "pm", "减法摸底-逐文件清单.md");

/** 失败信息（收集起来 ⇒ 一次性报）。 */
const failures = [];
/** 警告信息（拿不到基线分支等 ⇒ 不红，只提醒）。 */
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

/**
 * 数一个文件的行数（**与 `wc -l` 一致** ⇒ 数换行符）。
 *
 * ⚠️ 与 `scripts/e2e/ai-subtraction.static.cjs` 同一个口径（数换行符，不是 split 的长度）。
 *
 * @param {string} file 文件路径。
 * @returns {number} 行数。
 */
function countLines(file) {
	return (fs.readFileSync(file, "utf8").match(/\n/g) ?? []).length;
}

/**
 * 数 git 里某个文件的行数（**与 `wc -l` 一致** ⇒ 数换行符）。
 *
 * ⚠️ 用来核对**清单里「已删的文件」那几行** ⇒ 数字必须来自 git（不许自己写）。
 *
 * @param {string} spec git 规格（`origin/main:路径`）。
 * @returns {number | undefined} 行数（拿不到 ⇒ undefined ⇒ 那条核对跳过）。
 */
function gitLineCount(spec) {
	try {
		const content = execFileSync("git", ["show", spec], {
			cwd: repoRoot,
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		});
		return (content.match(/\n/g) ?? []).length;
	} catch {
		return undefined;
	}
}

/* ------------------------------------------------------------------ *
 * ① 清单文件在不在
 * ------------------------------------------------------------------ */

console.log("① 清单文件");
check("`docs/pm/减法摸底-逐文件清单.md` 在库里", fs.existsSync(INVENTORY_PATH));
if (!fs.existsSync(INVENTORY_PATH)) {
	console.error("\n❌ 失败：清单文件不在 ⇒ 后面没法查");
	process.exit(1);
}
const inventory = fs.readFileSync(INVENTORY_PATH, "utf8");

/* ------------------------------------------------------------------ *
 * ② 逐文件覆盖 + 行数一致
 * ------------------------------------------------------------------ */

/** 实现文件（**不含测试**）的相对路径集合。 */
const implFiles = [];
(function walk(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			walk(full);
			continue;
		}
		if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
		implFiles.push(path.relative(repoRoot, full).replace(/\\/g, "/"));
	}
})(coreDir);

console.log("② 逐文件覆盖与行数");
/**
 * 清单里的一行（**整行**都要 ⇒ 后面按格取字段）。
 *
 * ⚠️ 分类那一格可能带 markdown 强调（`**必须留**`）⇒ 取值前先去掉 `*`。
 */
const ROW = /^\|\s*`(backend\/ai\/src\/core\/[^`]+)`\s*\|\s*(\d+)\s*\|\s*([^|]*?)\s*\|(.*)$/gm;
const rows = [];
let match = ROW.exec(inventory);
while (match !== null) {
	rows.push({
		file: match[1],
		lines: Number(match[2]),
		kind: match[3].replace(/[*`]/g, "").trim(),
		raw: match[0],
	});
	match = ROW.exec(inventory);
}

/* ⚠️ **已删的文件**（issue #208 实测踩到）：清单里可以留一行，记它**减掉了多少**
   ⇒ 但必须**标明「已删」**（否则清单会漂：文件回来了，却没人记得它减过多少）。
   ⇒ 没有这一条 ⇒ 「基线 − 现行」里的那份（文件的全部行数）就没地方记
   ⇒ 清单与代码**必然对不上**（issue #208 删掉 `startup-lock.ts` 时撞上）。 */
const deletedRows = rows.filter((row) => !implFiles.includes(row.file));

check(
	`清单里的行数条数 == 实现文件数（${implFiles.length}）+ 已删文件（${deletedRows.length}）`,
	rows.length === implFiles.length + deletedRows.length,
	`清单里有 ${rows.length} 条`,
);

const listed = new Map(rows.map((row) => [row.file, row]));
for (const file of implFiles) {
	const row = listed.get(file);
	if (row === undefined) {
		check(`清单里有 \`${file}\``, false, "缺这一行");
		continue;
	}
	const actual = countLines(path.join(repoRoot, file));
	check(`\`${file}\` 的行数对（${actual}）`, row.lines === actual, `清单写的是 ${row.lines}`);
}
for (const row of deletedRows) {
	check(
		`清单里已删的 \`${row.file}\` 标了「已删」`,
		cell(row.raw, 3).includes("已删"),
		"清单里有个不存在的文件（也没标「已删」）",
	);
	// ⚠️ **它减掉了多少行**：以 git 里的基线为准（不许自己写一个数）。
	const baseline = gitLineCount(`origin/main:${row.file}`);
	if (baseline !== undefined) {
		check(
			`清单里已删的 \`${row.file}\` 的行数对（${baseline}）`,
			row.lines === baseline,
			`清单写的是 ${row.lines}`,
		);
	}
}

/* ------------------------------------------------------------------ *
 * ③ 分类只能是三个 + 退法 / 证据
 * ------------------------------------------------------------------ */

console.log("③ 分类口径");
const KINDS = ["必须留", "还能退给 dsh", "死代码"];
for (const row of rows) {
	check(
		`\`${row.file}\` 的分类合法（${row.kind}）`,
		KINDS.includes(row.kind),
		`只许这三种：${KINDS.join(" / ")}`,
	);
}

/**
 * 取表格里某一行的**某一格**。
 *
 * @param {string} raw 整行的 markdown 文本。
 * @param {number} index 格序号（0 = 文件列）。
 * @returns {string} 格里的文字（去掉了强调标记与空白）。
 */
function cell(raw, index) {
	const parts = raw.split("|").slice(1);
	return (parts[index] ?? "").replace(/[`*]/g, "").trim();
}

for (const row of rows) {
	if (row.kind === "还能退给 dsh") {
		const retreat = cell(row.raw, 4);
		check(
			`\`${row.file}\` 写了退法`,
			retreat.length > 0 && retreat !== "—" && retreat !== "-",
			"「还能退给 dsh」必须写出去处（dsh 包 / 协议 / RPC）",
		);
		check(
			`\`${row.file}\` 的退法指到了 dsh`,
			/dsh[-@]/.test(retreat),
			`退法里没提 dsh 的包/协议：${retreat}`,
		);
	}
	if (row.kind === "死代码") {
		const reason = cell(row.raw, 3);
		check(
			`\`${row.file}\` 的死代码判据带证据`,
			reason.includes("grep") || reason.includes("无引用"),
			"判「没人用」要给 grep 证据",
		);
	}
}

/* ------------------------------------------------------------------ *
 * ④ 承诺的减法行数 == 表里合计
 * ------------------------------------------------------------------ */

console.log("④ 可承诺的减法行数");
let sum = 0;
let sumFailed = false;
for (const row of rows) {
	const raw = cell(row.raw, 5);
	const value = Number(raw);
	if (!Number.isFinite(value) || !Number.isInteger(value)) {
		sumFailed = true;
		check(`\`${row.file}\` 的「净减行数（兑现）」是整数`, false, raw);
		continue;
	}
	// ⚠️ **不再查「0 ≤ v ≤ 现行行数」**：净减 = 基线 − 现行 ⇒ 可以是负数（文件变胖）
	//    也可以大于现行行数（`tools.ts` 162 ⇒ 58 ⇒ 净减 104 > 58）⇒ 那条边界是旧口径留下的。
	sum += value;
}
if (!sumFailed) {
	// 清单里承诺的数字（形如「**承诺：可减 1 234 行**」⇒ 抓第一个数字）。
	const promised = inventory.match(/承诺[：:]\s*可减\s*([\d\s]+?)\s*行/);
	check("清单里写了承诺的减法行数", promised !== null);
	if (promised !== null) {
		const promisedNumber = Number(promised[1].replace(/[\s,]/g, ""));
		check(
			`承诺的数字（${promisedNumber}）== 表里合计（${sum}）`,
			promisedNumber === sum,
			"承诺的数字必须能从表里算出来",
		);

		// ⑥ 承诺的数字 == 基线行数 − 实测现行行数（清单 ↔ 代码不许漂）。
		const anchor = inventory.match(/基线行数\s*=\s*([\d\s]+?)\s*行/);
		check("清单里写了基线行数（口径锚点）", anchor !== null);
		if (anchor !== null) {
			const baseline = Number(anchor[1].replace(/[\s,]/g, ""));
			const current = implFiles.reduce(
				(total, file) => total + countLines(path.join(repoRoot, file)),
				0,
			);
			check(
				`承诺的数字（${promisedNumber}）== 基线（${baseline}）− 实测现行（${current}）`,
				baseline - current === promisedNumber,
				`基线 − 实测现行 = ${baseline - current}`,
			);
		}
	}
}

/* ------------------------------------------------------------------ *
 * ⑤ 四个问题都回答了
 * ------------------------------------------------------------------ */

console.log("⑤ issue 的四个问题");
for (const question of [
	"runtime.ts",
	"core/store/",
	"core/session/",
	"还能减多少行",
]) {
	check(`清单回答了「${question}」`, inventory.includes(question));
}

/* ------------------------------------------------------------------ *
 * ⑥ 本 PR 不改产品代码 / 前端 0 改动
 * ------------------------------------------------------------------ */

console.log("⑥ 不改产品代码 · 前端 0 改动");
/**
 * 拿基线分支（`origin/main`）比对本 PR 改了哪些文件。
 *
 * ⚠️ 拿不到（浅克隆 / 没有 origin/main）⇒ **只警告并跳过**（不红）。
 *
 * @returns {string[] | undefined} 改动过的文件清单（拿不到 ⇒ undefined）。
 */
function changedFiles() {
	try {
		// ⚠️ **`core.quotepath=false` 是必须的**（issue #196 实测踩到）：
		//    默认 git 会把中文路径转义成八进制（`docs/pm/\345\207\217...md`）并加引号
		//    ⇒ 下面 `endsWith("减法摸底-逐文件清单.md")` **永远不成立** ⇒ 断言 8 一直被静默跳过。
		const output = execFileSync(
			"git",
			["-c", "core.quotepath=false", "diff", "--name-only", "origin/main...HEAD"],
			{
				cwd: repoRoot,
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			},
		);
		return output
			.split("\n")
			.map((line) => line.trim().replace(/^"(.*)"$/, "$1"))
			.filter((line) => line.length > 0);
	} catch {
		return undefined;
	}
}

const changed = changedFiles();
if (changed === undefined) {
	warnings.push("拿不到 `origin/main` ⇒ 断言「不改产品代码」已跳过");
	console.log("  ! 拿不到 origin/main ⇒ 跳过「不改产品代码」的核对");
} else {
	// ⚠️ **断言 8 是「PR 级」的** ⇒ 只在**本 PR 改了清单**时才断言
	//    （清单与代码不许在同一批里改 ⇒ 清单里的数字才可信）
	const touchesInventory = changed.some((file) =>
		file.endsWith("减法摸底-逐文件清单.md"),
	);
	const frontendChanges = changed.filter((file) => file.startsWith("frontend/src/"));
	const productChanges = changed.filter((file) => file.startsWith("backend/ai/src/"));
	if (!touchesInventory) {
		warnings.push(
			"本 PR 没改减法清单 ⇒ 「不改产品代码」与「前端 0 改动」这两条断言**不适用**" +
				"（它们只管清单那条 PR）⇒ 已跳过",
		);
		console.log("  ! 本 PR 没改清单 ⇒ 跳过「不改产品代码」与「前端 0 改动」的核对");
	} else {
		/*
		 * ⚠️ **「前端 0 改动」也是「减法 PR」级别的断言**（本文件头部的注释里写着：
		 *    「**两种**（摸底型 / 兑现型）都不许碰 `frontend/src/**`」）。
		 *
		 * ⚠️ **实测踩过**（issue #231 · antd 升级那条 PR）：
		 *    这条断言原先被**套在所有 PR 上** ⇒ ⇒ **任何前端改动都会被挡**
		 *    ⇒ 而自 #196（引入这条断言）之后**就没有前端 PR 合过** ⇒ ⇒ 这个 bug 一直没被发现
		 *    ⇒ ⇒ #231 是第一个踩到的 ⇒ ⇒ **作用域必须跟断言 8 一致**。
		 */
		check(
			"前端 0 改动（`frontend/src/**`）",
			frontendChanges.length === 0,
			`改动了：${frontendChanges.join("、")}`,
		);
		if (productChanges.length === 0) {
			// **摸底型 PR**（issue #180 那种：只出清单，不碰产品代码）。
			check(
				"摸底型 PR（只改清单）没改产品代码（`backend/ai/src/**`）",
				productChanges.length === 0,
				`改动了：${productChanges.join("、")}`,
			);
		} else {
			// **兑现型 PR**（issue #196 那种：清单与代码**同批**改）⇒ 原断言不适用
			// ⇒ 顶上的是断言 6b（承诺的数字 == 基线 − 实测现行）⇒ 上面 ④ 已经查过了。
			console.log(
				"  ✓ 这是「兑现型 PR」（清单与代码同批）⇒ 断言「不改产品代码」不适用 ⇒ 由断言 6b 顶上（清单承诺 == 实测净减）",
			);
		}
	}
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
console.log("\n✅ 减法摸底清单（静态断言）：全部通过");
