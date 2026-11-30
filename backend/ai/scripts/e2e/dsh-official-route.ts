/**
 * 端到端验收（issue #124 · **D3：官方 DeepSeek 路由**）。
 *
 * ## 它与 `dsh-runner.ts` 的区别
 *
 * `dsh-runner.ts` 起一个**假模型服务** ⇒ 验的是「我们的 provider 与闸门接线」
 * （不花钱、不外网）。本脚本**不造假的** ⇒ 真的打 `https://api.deepseek.com/v1`
 * ⇒ 验的是**官方路由 + 官方 key 下的整条链路**。
 *
 * ## 它证明什么（六条）
 *
 * ① **模型回话**：官方路由真的被调用、回了内容；
 * ② **工具调用翻译对**：官方 API 的 `tool_calls` ⇒ 我们的事件词汇里的工具事件；
 * ③ **工具执行**：工具真的被调到（`tool_execution_end` 且不是错误）；
 * ④ **事件词汇照旧**：只有 `agent-event.ts` 里那几个类型（对外 SSE 契约不变）；
 * ⑤ **命令桥被叫**：dsh 侧的插件回调**我们**执行命令（命令本体在我们这边）；
 * ⑥ **会话闲置**：这一轮跑完有 `agent_settled`。
 *
 * ## ⚠️ 那个坑：dsh 的工具参数**原生就是 JSON Schema**
 *
 * 从前我们的插件用 `defineTool()` ⇒ 它要 dsh 的 **DSL 形状**
 * （`{ tz: { type: "string", required: true } }`）⇒ 写成 JSON Schema 会被**静默丢掉**
 * ⇒ **模型看不到那个工具** ⇒ 模型永远不调它 ⇒ 验收看似「模型没调工具」。
 *
 * ⚠️ **issue #196 减法之后**：插件改成**直接注册 raw `ToolDefinition`**
 * （照 `dsh-mcp-client/lib/index.js` 那样）⇒ dsh 的注册表原生收 **JSON Schema**
 * ⇒ 下面的 `DSH_TOOLS_SCHEMA` 照 **JSON Schema** 写（`{ type: "object", properties: { … } }`）。
 *
 * ## 没有 key ⇒ **跳过**（exit 0）
 *
 * ⚠️ **路由 / 模型 / 地址 / key 的变量名全部走环境变量**（issue #168）：
 *    `AI_DSH_PROVIDER`（默认 `deepseek-direct`）· `AI_DSH_MODEL` · `AI_DSH_BASE_URL` ·
 *    `AI_DSH_API_KEY_ENV` ⇒ 同一个脚本既能验官方 DeepSeek，也能验 `minimax` 路由。
 *
 * CI 里没有 `DEEPSEEK_API_KEY` ⇒ 打印「跳过」并退出 0 ⇒ **CI 安全**。
 *
 * ## 账户**没余额** ⇒ 也**跳过**（exit 0）
 *
 * 官方账户欠费时官方回 **HTTP 402 `insufficient_balance`** ⇒ **那不是我们的 bug**
 * ⇒ 打印「跳过（账户没余额）」并退出 0 ⇒ **CI 与本地都不该因此变红**。
 *
 * ⚠️ **别的错误照旧失败**（401 key 失效 / 429 限流 / 500 服务端故障 …… 必须红）
 *    ⇒ 判定口径在 `lib/balance.ts`（**有单测**）⇒ 别在这里另写一套。
 *
 * ## 前置
 *
 * - Node ≥ 24.9（dsh 的 engines 要求）；
 * - pnpm（dsh 的 profile 是 pnpm 工程 ⇒ 我们的插件要装进去）；
 * - `backend/ai` 里依赖装好（`npm ci`）。
 *
 * 用法（**在仓根跑**）：`node scripts/e2e/dsh-official-route.cjs`
 */

import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { DshSession } from "../../src/core/adapter/dsh/session.ts";
import { ensureDshProfile, writePiAiProviderPatch } from "../../src/core/adapter/dsh/profile.ts";
import { PendingWaiterRegistry } from "../../src/core/gate/pending-waiters.ts";
import type { AgentEvent, AgentEventType } from "../../src/core/session/agent-event.ts";
import type { McpToolDefinition } from "../../src/core/mcp/tool.ts";
import { looksLikeNoBalance, probeOfficialRoute } from "./lib/balance.ts";

const requireFromHere = createRequire(import.meta.url);

/** dsh 的 profile 名（与服务的缺省一致）。 */
const PROFILE = "sdk";
/** 模型路由名（= dsh 的 provider 名）。⚠️ **可用环境变量换**（⇒ 同一个脚本也能验 minimax 路由）。 */
const PROVIDER = process.env.AI_DSH_PROVIDER ?? "deepseek-direct";
/** 模型 id（官方）。 */
const MODEL = process.env.AI_DSH_MODEL ?? "deepseek-chat";
/** 官方路由（**不是兼容网关**）。 */
const BASE_URL = process.env.AI_DSH_BASE_URL ?? "https://api.deepseek.com/v1";
/** key 放在哪个环境变量里（⚠️ **只写名字** ⇒ 密钥不落盘）。 */
const API_KEY_ENV = process.env.AI_DSH_API_KEY_ENV ?? "DEEPSEEK_API_KEY";

/** 我们自己的事件词汇（`agent-event.ts` 的联合类型）—— ④ 就钉这个。 */
const EVENT_VOCABULARY = new Set<AgentEventType>([
	"agent_start",
	"agent_settled",
	"message_start",
	"message_update",
	"message_end",
	"tool_execution_start",
	"tool_execution_end",
]);

/** 失败信息（收集起来 ⇒ 一次性报）。 */
const failures: string[] = [];

/**
 * 断言。
 *
 * @param label 断言说什么。
 * @param ok 过没过。
 * @param detail 没过时的补充（事件序列之类）。
 */
function check(label: string, ok: boolean, detail?: string): void {
	console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || detail === undefined ? "" : ` —— ${detail}`}`);
	if (!ok) {
		failures.push(detail === undefined ? label : `${label} —— ${detail}`);
	}
}

/**
 * 读 key：**先看环境变量，再看 `backend/ai/.env`**。
 *
 * ⚠️ **不打印 key**（一律只说「有没有」）。
 */
function resolveKey(): string {
	const fromEnv = process.env[API_KEY_ENV];
	if (fromEnv !== undefined && fromEnv.trim().length > 0) {
		return fromEnv.trim();
	}
	try {
		const text = readFileSync(join(process.cwd(), ".env"), "utf8");
		for (const line of text.split(/\r?\n/)) {
			const match = new RegExp(`^\\s*${API_KEY_ENV}\\s*=\\s*(.*)$`).exec(line);
			if (match?.[1] !== undefined) {
				return match[1].trim().replace(/^["']|["']$/g, "");
			}
		}
	} catch {
		// 没有 .env ⇒ 当没配
	}
	return "";
}

const apiKey = resolveKey();
if (apiKey.length === 0) {
	console.log(`⚠️ 没有 ${API_KEY_ENV}（环境变量与 backend/ai/.env 都没有）⇒ 跳过 D3 验收`);
	console.log("   （这是**有意为之**：CI 里没有 key ⇒ 跳过并 exit 0）");
	process.exit(0);
}

/* ------------------------------------------------------------------ *
 * 余额探测（**账户没余额 ⇒ 跳过**；那不是我们的 bug）
 * ------------------------------------------------------------------ */

/**
 * 打印「跳过（账户没余额）」并退出 0。
 *
 * ⚠️ **只给「官方回 402 / insufficient_balance」用** ⇒ 别的错误不许走这里。
 */
function skipNoBalance(detail: string): never {
	console.log(`⚠️ ${detail} ⇒ 跳过 D3 验收`);
	console.log("   （这是**有意为之**：官方账户没余额不是我们的 bug ⇒ 跳过并 exit 0）");
	process.exit(0);
}

// ⚠️ **先探一次**：官方账户没余额时，dsh 那一侧只会「没消息」⇒
//    干等到超时也看不出是余额问题 ⇒ 探针能**当场**判定（省 120s，也更准）。
const balance = await probeOfficialRoute({ baseUrl: BASE_URL, apiKey, model: MODEL });
if (balance === "no-balance") {
	skipNoBalance("官方账户没余额（HTTP 402 / insufficient_balance）");
}
if (balance === "unknown") {
	console.log("⚠️ 余额探测**看不出来**（网络不通 / 别的状态码）⇒ 继续跑（让真错误暴露）");
}

/* ------------------------------------------------------------------ *
 * 命令桥（**我们这边真的执行命令**的地方）
 * ------------------------------------------------------------------ */

/** 命令桥收到的请求（⇒ ③⑤ 断言「真的被执行了」）。 */
const bridgeCalls: { tool: string; ok: boolean }[] = [];

const bridgeServer = createServer((req, res) => {
	let body = "";
	req.on("data", (chunk) => {
		body += chunk;
	});
	req.on("end", () => {
		let tool = "";
		try {
			tool = String((JSON.parse(body) as { tool?: unknown }).tool ?? "");
		} catch {
			// 解析不了就记空名（断言会失败 ⇒ 不会静默通过）
		}
		bridgeCalls.push({ tool, ok: true });
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ ok: true, summary: `现在时间：${new Date().toISOString()}` }));
	});
});
await new Promise<void>((resolve) => bridgeServer.listen(0, "127.0.0.1", resolve));
const bridgePort = (bridgeServer.address() as { port: number }).port;
const bridgeUrl = `http://127.0.0.1:${bridgePort}/internal/dsh/commands`;

/* ------------------------------------------------------------------ *
 * 我们的工具（**只读** ⇒ 闸门会直接放行）
 * ------------------------------------------------------------------ */

/**
 * 我们的工具定义。
 *
 * ⚠️ **它的 `execute` 这次跑不到**：dsh 侧执行工具时会**回调命令桥**
 * （= 我们服务里的 `agentRuntime.executeDshCommand`）⇒ 真正执行在我们的服务进程里，
 * 而本脚本起的是**一个独立进程**（没有起服务）⇒ 所以这里用**假的命令桥**接住。
 * ⇒ ③ 的断言看的是「命令桥收到了这次调用」，不是 `execute`（那条在 `dsh-runner.ts` 里验）。
 */
const tool: McpToolDefinition = {
	name: "get_time",
	label: "看时间",
	description: "返回当前时间（验收用）",
	inputSchema: {
		type: "object",
		properties: { tz: { type: "string", description: "时区" } },
		required: ["tz"],
	},
	annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
	execute: async (params) => ({
		content: [{ type: "text", text: `现在时间是 ${new Date().toISOString()}` }],
		details: { tz: (params as { tz?: string }).tz ?? "" },
	}),
};

/**
 * 给 dsh 侧插件的工具目录 —— ⚠️ **raw JSON Schema**（issue #196 减法）。
 *
 * 从前这里写的是 dsh 的 **DSL 形状**（`{ tz: { type: "string", required: true } }`）
 * ⇒ 因为那时用 `defineTool()`（它要 DSL）⇒ 现在插件**直接注册 raw `ToolDefinition`**
 * ⇒ dsh 的注册表原生收 **JSON Schema** ⇒ 这里照 JSON Schema 写。
 */
const DSH_TOOLS_SCHEMA = [
	{
		name: "get_time",
		description: "返回当前时间（验收用）",
		parameters: {
			type: "object",
			properties: { tz: { type: "string" } },
			required: ["tz"],
		},
		// ⚠️ **只读** ⇒ 不设 `confirm`（设了就要人点头 ⇒ 验收会卡在闸门上）
	},
];

/* ------------------------------------------------------------------ *
 * 起一轮会话 ⇒ 打官方路由
 * ------------------------------------------------------------------ */

const dshBin = requireFromHere.resolve("@deepseek-ai/dsh/lib/bin.js");
const pluginPath = join(process.cwd(), "dsh-plugin");
const dshHome = mkdtempSync(join(tmpdir(), "dsh-d3-"));
const conversationId = `conv-d3-${Date.now().toString(36)}`;

console.log(`① 准备 dsh profile（装我们的插件）… dshHome=${dshHome}`);
await ensureDshProfile({ dshHome, profile: PROFILE, dshBin, pluginPath });

/**
 * **路由补丁**（issue #168）：喂给 dsh 自带的 `llm-pi-ai` 适配器。
 *
 * ⚠️ **补丁里只有环境变量名** ⇒ 密钥不落盘（密钥在子进程的环境变量里）。
 */
const providerPatch = writePiAiProviderPatch(join(dshHome, "ai-admin"), {
	route: PROVIDER,
	baseURL: BASE_URL,
	apiKeyEnv: API_KEY_ENV,
	model: MODEL,
	contextWindow: 131072,
	maxTokens: 8192,
});

console.log(`② 起会话 ⇒ 打官方路由（${BASE_URL} · ${MODEL}）…`);
const waiters = new PendingWaiterRegistry();
const frames: AgentEventType[] = [];
const texts: string[] = [];
const toolNames: string[] = [];
let toolError = false;

const session = new DshSession({
	conversationId,
	tools: [tool],
	toolContext: {
		currentToken: () => "e2e-token",
		currentUserId: async () => 1,
		audit: { write: async () => undefined },
	},
	systemPrompt: "你是验收用的助手，只用一两句话回答。",
	provider: PROVIDER,
	model: MODEL,
	cwd: process.cwd(),
	dshHome,
	profile: PROFILE,
	patches: [join(pluginPath, "profile.patch.yml"), providerPatch],
	dshBin,
	env: {
		...process.env,
		// ⚠️ **dsh 自己认的名字**照原名进**子进程环境**（进程环境是合法的，只有 `.env` 文件被禁）
		DSH_HOME: dshHome,
		// ⚠️ **key 落在「它自己的名字」那个变量里**（issue #168）
		//    ⇒ dsh 自带的适配器按补丁里的 `apiKeyEnv` 去环境变量里取。
		[API_KEY_ENV]: apiKey,
		// ⚠️ 我们插件读的一律 `AI_DSH_*`（见 `core/adapter/dsh/runner.ts` 文件头）
		AI_DSH_PROVIDER: PROVIDER,
		AI_DSH_MODEL: MODEL,
		AI_DSH_BASE_URL: BASE_URL,
		AI_DSH_SYSTEM_PROMPT: Buffer.from("你是验收用的助手，只用一两句话回答。", "utf8").toString(
			"base64",
		),
		AI_DSH_TOOLS: Buffer.from(JSON.stringify(DSH_TOOLS_SCHEMA), "utf8").toString("base64"),
		AI_DSH_BRIDGE_URL: bridgeUrl,
		AI_DSH_BRIDGE_SECRET: "d3-e2e",
		AI_DSH_CONVERSATION_ID: conversationId,
	},
	gate: () => ({
		conversationId,
		userId: "1",
		anchor: undefined,
		writeRules: [],
		onPending: (row) => {
			// ⚠️ 验收用**只读**工具 ⇒ 正常走不到这里；真走到就放行（别把验收卡死）。
			waiters.decide(row.id, "approved");
		},
		waiters,
		createPending: async () => ({ id: "pending-d3" }),
		timeoutMs: 10_000,
	}),
});

session.subscribe((event: AgentEvent) => {
	frames.push(event.type);
	if (event.type === "message_update") {
		const delta = event.assistantMessageEvent;
		if (delta.type === "text_delta") {
			texts.push(delta.delta);
		}
	}
	if (event.type === "tool_execution_start") {
		toolNames.push(event.toolName);
	}
	if (event.type === "tool_execution_end" && event.isError === true) {
		toolError = true;
	}
});

// ⚠️ **必须明说「先调工具」**（否则模型可能直接凭记忆回答 ⇒ ③ 验不到）。
try {
	await session.prompt(
		"**必须先调用 get_time 工具**（不要凭记忆回答时间），拿到结果后用一句话总结。",
	);
} catch (error) {
	// ⚠️ dsh 的 `session/prompt` 是**排队**语义（不等这一轮跑完）⇒ 正常不抛；
	//    万一抛了 ⇒ 先看是不是「账户没余额」（⇒ 跳过），不是就照旧失败。
	const message = error instanceof Error ? error.message : String(error);
	if (looksLikeNoBalance(message)) {
		skipNoBalance(`官方账户没余额（${message.slice(0, 200)}）`);
	}
	session.dispose();
	bridgeServer.close();
	console.error(`\n❌ D3 跑挂了：${message}`);
	process.exit(1);
}

const deadline = Date.now() + 120_000;
/** 这一轮「结束但没有正文」的时刻（⇒ 别再干等）。 */
let settledAt: number | undefined;
while (Date.now() < deadline) {
	if (frames.includes("agent_settled") && frames.includes("message_end")) {
		break;
	}
	// ⚠️ **这一轮结束了却没有正文** ⇒ 再宽限 3s ⇒ 还是没有 ⇒ 别干等到超时
	//    （模型请求多半失败了 ⇒ 早失败早看到错误）。
	if (frames.includes("agent_settled")) {
		settledAt ??= Date.now();
	}
	if (settledAt !== undefined && Date.now() - settledAt > 3_000) {
		break;
	}
	await new Promise((resolve) => setTimeout(resolve, 300));
}
// 收尾的帧（`agent_settled` 之后可能还有一点）
await new Promise((resolve) => setTimeout(resolve, 1000));
session.dispose();
bridgeServer.close();

/* ------------------------------------------------------------------ *
 * 断言
 * ------------------------------------------------------------------ */

console.log("\n③ 断言");
const sequence = [...new Set(frames)].join(" · ");
check("① 模型回话了（message_end）", frames.includes("message_end"), sequence);
check(
	"① 模型回了内容（有 text_delta）",
	texts.join("").trim().length > 0,
	`文本帧 ${texts.length} 个`,
);
check(
	"② 工具调用翻译对了（tool_execution_start）",
	frames.includes("tool_execution_start"),
	sequence,
);
check("② 翻译出来的工具名是我们的工具", toolNames.includes("get_time"), toolNames.join(","));
check("③ 工具执行完成且没报错（tool_execution_end）", frames.includes("tool_execution_end") && !toolError, sequence);
check(
	"③ **工具真的被执行了**（命令桥收到了 get_time 且回了 ok）",
	bridgeCalls.some((call) => call.tool === "get_time" && call.ok),
	`bridgeCalls=${JSON.stringify(bridgeCalls)}`,
);
check(
	"④ 事件词汇照旧（只有 agent-event.ts 里那几个）",
	frames.every((type) => EVENT_VOCABULARY.has(type)),
	frames.filter((type) => !EVENT_VOCABULARY.has(type)).join(","),
);
check(
	"⑤ 命令桥被叫了（dsh 侧插件回调我们执行）",
	bridgeCalls.some((call) => call.tool === "get_time"),
	`bridgeCalls=${JSON.stringify(bridgeCalls)}`,
);
check("⑥ 会话闲置了（agent_settled）", frames.includes("agent_settled"), sequence);

console.log(`\n事件序列：${sequence}`);

if (failures.length > 0) {
	// ⚠️ **最后再探一次余额**：万一账户在跑的过程中欠费了 ⇒ 那是「没余额」⇒ 跳过
	//    （**不是我们的 bug** ⇒ 不该把验收判成红）。
	const after = await probeOfficialRoute({ baseUrl: BASE_URL, apiKey, model: MODEL });
	if (after === "no-balance") {
		skipNoBalance("官方账户在验收过程中没余额了（HTTP 402 / insufficient_balance）");
	}
	console.error(`\n❌ D3 失败 ${failures.length} 条：`);
	for (const failure of failures) {
		console.error(`   - ${failure}`);
	}
	process.exit(1);
}
console.log("\n✅ D3：官方 DeepSeek 路由在我们的 dsh runner 上跑通了（六条断言全过）");
process.exit(0);
