/**
 * dsh 会话 · **只起一个 dsh 运行时**（issue #208）。
 *
 * ## 钉住的事
 *
 * 1. **并发说话 ⇒ 只起一个 dsh 进程**（不是两个 ⇒ 第二个会话还会撞上
 *    「session already exists」⇒ **消息丢了**）；
 * 2. **并发说话 ⇒ 顺序不变**（先说的先到 ⇒ dsh 的队列按收到的顺序跑）。
 *
 * ⚠️ 这是 issue #208 的**前置条件 2**（修 `ensureSession()` 的竞态）
 *    ⇒ 它必须有自己的断言（不靠 e2e 才发现）。
 */
import { describe, expect, it, vi } from "vitest";
import { DshSession, type DshSessionOptions } from "./session.ts";
import type { McpToolContext } from "../../mcp/tool.ts";
import { PendingWaiterRegistry } from "../../gate/pending-waiters.ts";

/** 计数（⚠️ `vi.mock` 的工厂会被**提前求值** ⇒ 状态要用 `vi.hoisted` 拎出来）。 */
const counter = vi.hoisted(() => ({
	/** 起了几个 dsh 客户端（= 起了几个 dsh 运行时进程）。 */
	clients: 0,
	/** 客户端收到的那些话（**按到达顺序**）。 */
	prompts: [] as string[],
}));

vi.mock("./client.ts", () => ({
	DshClient: class {
		closed = false;
		constructor() {
			counter.clients += 1;
		}
		async start(): Promise<void> {
			// ⚠️ **慢一拍**（⇒ 第二次调用一定撞在「正在起」的窗口里）。
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
		}
		onEvent(): void {}
		onApproval(): void {}
		async prompt(_sessionId: string, text: string): Promise<void> {
			counter.prompts.push(text);
		}
		async close(): Promise<void> {
			this.closed = true;
		}
	},
}));

/** 造一个 dsh 会话（**参数都够用即可**）。 */
function makeSession(): DshSession {
	const toolContext: McpToolContext = {
		currentToken: () => undefined,
		currentUserId: async () => 2,
		audit: { write: async () => {} },
		model: "test-model",
	};
	return new DshSession({
		conversationId: "conv-1",
		tools: [],
		toolContext,
		systemPrompt: "你是助手。",
		provider: "minimax",
		model: "test-model",
		cwd: process.cwd(),
		dshHome: process.cwd(),
		profile: "sdk",
		patches: [],
		env: {},
		gate: () => ({
			conversationId: "conv-1",
			userId: "2",
			anchor: undefined,
			writeRules: [],
			onPending: () => {},
			waiters: new PendingWaiterRegistry(),
			createPending: async () => ({ id: "pending-1" }),
			timeoutMs: 1_000,
			onDecision: () => {},
		}),
	});
}

describe("dsh 会话 · 并发（issue #208）", () => {
	it("⭐ 并发说话 ⇒ 只起一个 dsh 运行时（不是两个进程）", async () => {
		counter.clients = 0;
		counter.prompts = [];
		const session = makeSession();

		await Promise.all([session.prompt("第一句"), session.prompt("第二句")]);

		expect(counter.clients).toBe(1);
	});

	it("并发说话 ⇒ 顺序不变（先说的先到）", async () => {
		counter.clients = 0;
		counter.prompts = [];
		const session = makeSession();

		await Promise.all([session.prompt("第一句"), session.prompt("第二句")]);

		expect(counter.prompts).toEqual(["第一句", "第二句"]);
	});
});
