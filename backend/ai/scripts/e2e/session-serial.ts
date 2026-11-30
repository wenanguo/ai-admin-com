/**
 * 端到端验收（issue #208 · C1）：**同会话连发两条**。
 *
 * ## 它钉住什么
 *
 * 1. **两条都受理**：同一条会话连发两条命令 ⇒ 两个 ack 都是「成功」；
 * 2. **顺序不变**：模型看到的上下文里，**第一条在第二条前面**；
 * 3. **只起一个 dsh 进程**：同一条会话 ⇒ **只建一个 dsh 会话 / 只起一个 dsh 运行时**。
 *
 * ⚠️ **这条 e2e 是先写的**（issue #208 的前置条件）⇒ 它是「并发语义没变」的证据。
 * ⚠️ 改并发语义前它就该存在 ⇒ 减法（把串行退给 dsh 的队列）**不许改坏它**。
 *
 * ## 为什么不需要模型凭据 / 不连数据库
 *
 * ⚠️ 脚本自己起一个**假模型服务**（OpenAI 兼容的 SSE）⇒ **不花钱、不外网**；
 *    会话 / 命令回执 / 审计 / 事件日志都是**假的**（不碰数据库）。
 *
 * ## 前置
 *
 * - **Node ≥ 24.9**（dsh 的 engines 要求）；
 * - **pnpm**（dsh 的 profile 是个 pnpm 工程 ⇒ 我们的插件要装进去）；
 * - 依赖装好（`cd backend/ai && npm ci`）。
 *
 * 用法：`node scripts/e2e/session-serial.cjs`（在仓根跑）。
 */

// ⚠️ **先加载假环境变量**（内核的 env 校验在模块加载时就跑）。
import "./fixtures/env.ts";

import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { DshClient } from "../../src/core/adapter/dsh/client.ts";
import {
	createDshSession,
	type CreateDshSessionOptions,
} from "../../src/core/adapter/dsh/runner.ts";
import type { AgentSessionLike } from "../../src/core/adapter/dsh/session.ts";
import type { AgentConfig } from "../../src/core/config/types.ts";
import type { CommandAck, CommandAckStore } from "../../src/core/store/command-acks.ts";
import type { ConversationRecord, ConversationStore, MessageRecord } from "../../src/core/store/store.ts";
import { AgentRuntime } from "../../src/core/session/runtime.ts";

const requireFromHere = createRequire(import.meta.url);
const dshBin = requireFromHere.resolve("@deepseek-ai/dsh/lib/bin.js");
const pluginPath = join(process.cwd(), "dsh-plugin");

/** dsh 的 home（**临时目录** ⇒ 不碰开发者的本地环境）。 */
const dshHome = process.env.AI_DSH_HOME ?? mkdtempSync(join(tmpdir(), "dsh-e2e-serial-"));

/** 路由名（= dsh 的 provider 名）。 */
const ROUTE = "minimax";
/** 模型 id。 */
const MODEL = "MiniMax-M3.1-Flash";
/** key 放在哪个环境变量里（⚠️ **只写名字** ⇒ 密钥不落盘）。 */
const API_KEY_ENV = "MINIMAX_CN_API_KEY";

/* ------------------------------------------------------------------ *
 * dsh 那边怎么跑（**环境变量** ⇒ 全部走子进程的环境 ⇒ 密钥不落盘）
 * ------------------------------------------------------------------ */

process.env.AI_DSH_HOME = dshHome;
process.env.AI_DSH_PROFILE = "sdk";
process.env.AI_DSH_BIN = dshBin;
process.env.AI_DSH_PROVIDER = ROUTE;
process.env.AI_DSH_MODEL = MODEL;
process.env.AI_DSH_API_KEY_ENV = API_KEY_ENV;

/* ------------------------------------------------------------------ *
 * 「起了几个 dsh 运行时」的**计数器**
 * ------------------------------------------------------------------ */

/**
 * ⚠️ **数 dsh 运行时进程**：dsh 客户端每 `start()` 一次 ⇒ 就是一个 dsh 子进程。
 *
 * ## 为什么数 `start()` 而不是数进程
 *
 * Node 没有「列子进程」的跨平台接口 ⇒ 我们在**客户端的启动口**上数
 * ⇒ 一个 `start()` = 一个 dsh 运行时进程（**不是搬家、不是估算**）。
 */
let dshRuntimeStarts = 0;
const originalStart = DshClient.prototype.start;
DshClient.prototype.start = function patchedStart(this: DshClient): Promise<void> {
	dshRuntimeStarts += 1;
	return originalStart.call(this);
};

/* ------------------------------------------------------------------ *
 * 失败信息（收集起来 ⇒ 一次性报）
 * ------------------------------------------------------------------ */

/** 失败信息。 */
const failures: string[] = [];
/** 断言。 */
function check(label: string, ok: boolean, detail?: string): void {
	console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || !detail ? "" : ` —— ${detail}`}`);
	if (!ok) {
		failures.push(detail === undefined ? label : `${label} —— ${detail}`);
	}
}

/* ------------------------------------------------------------------ *
 * 假模型服务（OpenAI 兼容的 SSE）
 * ------------------------------------------------------------------ */

/** 模型被叫了几次。 */
let modelCalls = 0;
/** 每次请求里模型看到的**用户消息**（⇒ 断言顺序与上下文）。 */
const seenUserMessages: string[][] = [];

/** ⚠️ **验收用的标记**（**别用普通词** ⇒ dsh 会把工作区的指引也当成一条用户消息）。 */
const FIRST = "第一条·并发验收";
const SECOND = "第二条·并发验收";

/**
 * 会话 id（**每次跑都不一样**）。
 *
 * ⚠️ **为什么**：dsh 的运行时把会话**持久化**在 `DSH_HOME` 里
 *    ⇒ 同一个 id 跑第二次 ⇒ 「session already exists」⇒ **消息丢了**。
 */
const conversationId = `conv-${randomUUID()}`;

const model = createServer((req, res) => {
	let body = "";
	req.on("data", (chunk) => {
		body += chunk;
	});
	req.on("end", () => {
		modelCalls += 1;
		try {
			const parsed = JSON.parse(body) as {
				messages?: { role?: string; content?: unknown }[];
			};
			const users: string[] = [];
			for (const message of parsed.messages ?? []) {
				if (message.role === "user" && typeof message.content === "string") {
					// ⚠️ **只留我们自己那两条**（dsh 会把工作区的指引也当成一条用户消息
					//    ⇒ 全量打印会把整份 AGENTS.md 喷到日志里）。
					if (message.content.startsWith(FIRST) || message.content.startsWith(SECOND)) {
						users.push(message.content);
					}
				}
			}
			seenUserMessages.push(users);
		} catch {
			// 解析不了就当没看见（断言会失败 ⇒ 不会静默通过）
		}
		res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (payload: unknown) => {
			res.write(`data: ${JSON.stringify(payload)}\n\n`);
		};
		send({ choices: [{ delta: { content: "收到" } }] });
		send({ choices: [{ delta: {}, finish_reason: "stop" }] });
		res.end();
	});
});
await new Promise<void>((resolve) => model.listen(0, resolve));
const modelPort = (model.address() as { port: number }).port;
process.env.AI_DSH_BASE_URL = `http://127.0.0.1:${modelPort}/v1`;

/* ------------------------------------------------------------------ *
 * 假的会话存取 / 回执 / 审计（**不碰数据库**）
 * ------------------------------------------------------------------ */

/** 假命令回执去处（**幂等的事实源**）。 */
function fakeCommandAcks(): CommandAckStore {
	const rows = new Map<string, CommandAck>();
	return {
		recall: async (conversationId: string, commandId: string) =>
			rows.get(`${conversationId}:${commandId}`),
		remember: async (conversationId: string, commandId: string, ack: CommandAck) => {
			rows.set(`${conversationId}:${commandId}`, ack);
		},
	};
}

/** 假会话记录。 */
function conversation(): ConversationRecord {
	return {
		conversationId,
		userId: "2",
		title: "并发验收",
		agentId: null,
		createdAt: new Date(),
		updatedAt: new Date(),
	};
}

/** 假会话存取。 */
function fakeStore(): ConversationStore {
	const appended: MessageRecord[] = [];
	return {
		create: async () => conversation(),
		get: async (id: string) => (id === conversationId ? conversation() : undefined),
		list: async () => [conversation()],
		appendMessage: async (
			conversationId: string,
			role: MessageRecord["role"],
			content: string,
			seq: number,
		): Promise<MessageRecord> => {
			const record: MessageRecord = {
				id: `msg-${appended.length + 1}`,
				conversationId,
				role,
				content,
				seq,
				createdAt: new Date(),
			};
			appended.push(record);
			return record;
		},
		listMessages: async () => appended,
		maxSeq: async () => appended.length,
		setDshSessionId: async () => {},
		touch: async () => {},
	};
}

/** 假智能体配置（**技能 / MCP / 工具白名单**都按我们要的来）。 */
function agentConfig(): AgentConfig {
	return {
		id: "pm",
		name: "PM 助手",
		description: "验收用",
		systemPrompt: "你是验收用的助手。",
		skills: [],
		mcpServers: [],
		tools: [],
		dir: "agents/pm",
		configPath: "agents/pm/agent.yaml",
	};
}

/* ------------------------------------------------------------------ *
 * 跑起来
 * ------------------------------------------------------------------ */

console.log("① 同会话连发两条（真起 dsh 运行时）…");

/** 建了多少个 dsh 会话（**一个会话 = 一个 dsh 运行时**）。 */
let dshSessions = 0;

const runtime = new AgentRuntime({
	store: fakeStore(),
	audit: { write: async () => {} },
	commandAcks: fakeCommandAcks(),
	sessionEvents: { list: async () => [], append: async () => {} },
	agents: {
		defaultAgentId: "pm",
		get: (id: string) => (id === "pm" ? agentConfig() : undefined),
		list: () => [agentConfig()],
	},
	// ⚠️ **真的 dsh 会话**（只是数一下建了几个 ⇒ 断言「只起一个」）。
	createDshSession: async (options: CreateDshSessionOptions): Promise<AgentSessionLike> => {
		dshSessions += 1;
		return createDshSession(options);
	},
});

await runtime.createConversation("2");

// ⚠️ **连发两条**（**不等第一条跑完** ⇒ 这才是并发场景）。
const first = await runtime.submitCommand({
	conversationId,
	token: "e2e-token",
	message: FIRST,
	commandId: "cmd-1",
	userId: "2",
});
const second = await runtime.submitCommand({
	conversationId,
	token: "e2e-token",
	message: SECOND,
	commandId: "cmd-2",
	userId: "2",
});

// 等模型把两条都跑完（**最多等 120 秒**）。
const deadline = Date.now() + 120_000;
while (Date.now() < deadline && seenUserMessages.length < 2) {
	await new Promise((resolve) => setTimeout(resolve, 200));
}
await new Promise((resolve) => setTimeout(resolve, 500));

console.log("② 断言");

check("两条命令都受理了（两个 ack 都成功）", first.success && second.success);
check("模型确实被叫了两次", modelCalls >= 2, `modelCalls=${modelCalls}`);
check(
	"模型看到了两条用户消息",
	seenUserMessages.some((users) => users.includes(FIRST)) &&
		seenUserMessages.some((users) => users.includes(SECOND)),
	`看到的消息：${JSON.stringify(seenUserMessages)}`,
);
// ⚠️ **顺序不变**：第二条那次请求里，第一条必须**在前面**
//    （⇒ 两条进了**同一个** dsh 会话 ⇒ 上下文是连着的）。
const secondCall = seenUserMessages.find((users) => users.includes(SECOND));
const firstIndex = secondCall?.indexOf(FIRST) ?? -1;
const secondIndex = secondCall?.indexOf(SECOND) ?? -1;
check(
	"顺序不变（第二条那次请求里，第一条在前面）",
	firstIndex >= 0 && secondIndex > firstIndex,
	`第一条在第 ${firstIndex} 位 · 第二条在第 ${secondIndex} 位`,
);
check("只建了一个 dsh 会话", dshSessions === 1, `dshSessions=${dshSessions}`);
check("只起了一个 dsh 运行时进程", dshRuntimeStarts === 1, `dshRuntimeStarts=${dshRuntimeStarts}`);

runtime.closeAll();
model.close();

if (failures.length > 0) {
	console.error(`\n❌ 失败 ${failures.length} 条：`);
	for (const failure of failures) {
		console.error(`   - ${failure}`);
	}
	process.exit(1);
}
console.log("\n✅ 同会话连发两条：全部通过");
process.exit(0);
