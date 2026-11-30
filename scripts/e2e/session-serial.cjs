/**
 * 端到端验收（issue #208 · C1）：**同会话连发两条**（**真起 dsh 运行时**）。
 *
 * ## 它证明什么
 *
 * 同一条会话**连发两条**命令 ⇒
 *
 * 1. **两条都受理**（两个 ack 都成功）；
 * 2. **顺序不变**（模型看到的上下文里第一条在第二条前面）；
 * 3. **只起一个 dsh 进程**（只建一个 dsh 会话 / 只起一个 dsh 运行时）。
 *
 * ⚠️ **这条 e2e 是先写的**（issue #208 的前置条件）⇒ 它是「并发语义没变」的证据。
 *
 * ## 为什么不需要模型凭据 / 不连数据库
 *
 * ⚠️ 脚本自己起一个**假模型服务**（OpenAI 兼容的 SSE）⇒ **不花钱、不外网**；
 *    会话 / 回执 / 审计都是假的（不碰数据库）。
 *
 * ## 前置
 *
 * - **Node ≥ 24.9**（dsh 的 engines 要求）；
 * - **pnpm**（dsh 的 profile 是个 pnpm 工程 ⇒ 我们的插件要装进去）；
 * - 依赖装好（`cd backend/ai && npm ci`）。
 *
 * ## 用法（**在仓根跑**）
 *
 * ```bash
 * node scripts/e2e/session-serial.cjs
 * ```
 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/** 仓根。 */
const ROOT = path.resolve(__dirname, "..", "..");
/** AI 服务目录（依赖与 TS 代码都在这儿）。 */
const BACKEND = path.join(ROOT, "backend", "ai");
/** 真正的验收脚本（**TS**：要用我们的适配层代码 ⇒ 走 tsx）。 */
const SCRIPT = path.join(BACKEND, "scripts", "e2e", "session-serial.ts");

console.log("同会话连发两条的验收（真起 dsh 运行时）…");
console.log("⚠️ 需要 Node ≥ 24.9 与 pnpm（第一次跑要装 profile 的依赖 ⇒ 慢一点）。\n");

if (!fs.existsSync(path.join(BACKEND, "node_modules", "@deepseek-ai", "dsh"))) {
	console.error("❌ 找不到 dsh 的运行时（backend/ai/node_modules/@deepseek-ai/dsh）。");
	console.error("   先装依赖：cd backend/ai && npm ci");
	process.exit(1);
}

/** tsx 的 CLI（**在 backend/ai 里** ⇒ 根目录没有 node_modules）。 */
let tsxCli;
try {
	tsxCli = require.resolve("tsx/cli", { paths: [BACKEND] });
} catch {
	console.error("❌ 找不到 tsx（backend/ai/node_modules/tsx）。");
	console.error("   先装依赖：cd backend/ai && npm ci");
	process.exit(1);
}

const result = spawnSync(process.execPath, [tsxCli, SCRIPT], {
	// ⚠️ **在 backend/ai 下跑** ⇒ 内核里那些「cwd 相对」的路径（`.pi/skills` 等）才对
	cwd: BACKEND,
	stdio: "inherit",
	env: {
		...process.env,
		DSH_E2E: "1",
		// ⚠️ 内核的环境变量校验是**模块级**的（import 即校验）⇒ 这里给**假值**
		//    （真值在 .env；验收脚本不连库、不连真模型、不连 AiAdmin）。
		MINIMAX_CN_API_KEY: process.env.MINIMAX_CN_API_KEY || "e2e-fake-key",
		AI_MODEL: process.env.AI_MODEL || "minimax-cn/MiniMax-M3.1-Flash",
		ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || "http://localhost:8000",
		DATABASE_URL: process.env.DATABASE_URL || "mysql://e2e@127.0.0.1:3306/e2e",
	},
});

if (result.error) {
	console.error(`❌ 跑不起来：${result.error.message}`);
	console.error("   （tsx 在 backend/ai 里 ⇒ 先 `cd backend/ai && npm ci`）");
	process.exit(1);
}
if (result.signal !== null) {
	console.error(`❌ 验收脚本被 ${result.signal} 打断了`);
	process.exit(1);
}
process.exit(result.status ?? 1);
