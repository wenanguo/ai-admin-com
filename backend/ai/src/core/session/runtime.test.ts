/**
 * 运行时 —— **命令去重**（Idempotency-Key）。
 *
 * 这条是对外的契约：
 *
 * **同一个 `commandId` 再来一次 ⇒ 回上次那个 ack，不再跑一遍。**
 * 本切片唯一的命令是**写**（建任务）⇒ 重跑一次就是多建一个任务，
 * 而且是**静默**的（前端只看到「成功」）。客户端重试、双击、代理重发
 * 都会撞上这个窗口 ⇒ 去重必须做在运行时这一层。
 *
 * ⚠️ 这里的命令来自**假插件**（`fakePlugins`）—— 内核不认业务，
 *    单测也不该去打 AiAdmin。
 */

import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../store/db.ts";
import type { CreateDshSessionOptions } from "../adapter/dsh/runner.ts";
import type { AgentSessionLike } from "../adapter/dsh/session.ts";
import { AgentRuntime } from "./runtime.ts";
import type { ConversationRecord, ConversationStore, MessageRecord } from "../store/store.ts";
import type { CommandAck, CommandAckStore } from "../store/command-acks.ts";
import { PluginRegistry } from "../plugins.ts";
import type { ContextProvider } from "../context/anchor.ts";
import type { McpToolDefinition } from "../mcp/tool.ts";

/* ------------------------------------------------------------------ 假实现 */

/**
 * 假的命令回执去处（**幂等的事实源**；测试不碰数据库）。
 *
 * ⚠️ 生产上是 `ai_command_ack` 表 ⇒ 这里只是一份**内存替身**（单测不连库）。
 */
function fakeCommandAcks(): { acks: CommandAckStore; saved: () => number } {
	const rows = new Map<string, CommandAck>();
	return {
		saved: () => rows.size,
		acks: {
			recall: async (conversationId: string, commandId: string) =>
				rows.get(`${conversationId}:${commandId}`),
			remember: async (conversationId: string, commandId: string, ack: CommandAck) => {
				rows.set(`${conversationId}:${commandId}`, ack);
			},
		},
	};
}

/** 审计条目（测试自己声明形状：运行时只把它当「不透明的一条记录」用）。 */
interface AuditRecord {
	actorType: string;
	command: string;
	args: Record<string, unknown>;
	before: unknown;
	after: unknown;
	userId: string;
}

/** 假的审计去处（只记，不落库）。 */
function fakeAudit(): {
	writer: { write: (entry: AuditRecord) => Promise<void> };
	entries: AuditRecord[];
} {
	const entries: AuditRecord[] = [];
	return {
		entries,
		writer: {
			write: async (entry: AuditRecord): Promise<void> => {
				entries.push(entry);
			},
		},
	};
}

/** 假的会话记录。 */
function fakeConversation(): ConversationRecord {
	return {
		conversationId: "conv-1",
		userId: "2",
		title: "冒烟",
		agentId: null,
		createdAt: new Date(),
		updatedAt: new Date(),
	};
}

/** 假的会话存取（不碰数据库）。 */
function fakeStore(conversation: ConversationRecord): {
	store: ConversationStore;
	appended: MessageRecord[];
	sessionIds: string[];
} {
	const appended: MessageRecord[] = [];
	const sessionIds: string[] = [];
	const store: ConversationStore = {
		create: async () => conversation,
		get: async (conversationId: string) =>
			conversationId === conversation.conversationId ? conversation : undefined,
		list: async () => [conversation],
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
		setDshSessionId: async (conversationId: string) => {
			sessionIds.push(conversationId);
		},
		touch: async () => {},
	};
	return { store, appended, sessionIds };
}

/**
 * 假的上下文提供器（**内核不认识业务** ⇒ 这里自己拼一段文字）。
 *
 * ⚠️ 「与 AI 讨论」的上下文由**插件**解析与渲染 ⇒ 单测塞一个假插件即可。
 */
function fakeContextProvider(): ContextProvider {
	return {
		parse: (input: unknown) => {
			const record = input as
				| {
						task?: { id?: number; title?: string };
						project?: { name?: string };
						milestone?: { name?: string };
				  }
				| undefined;
			const task = record?.task;
			if (task === undefined || typeof task.id !== "number") {
				return null;
			}
			return {
				scope: { type: "thing", id: String(task.id) },
				values: {
					title: task.title,
					projectName: record?.project?.name,
					milestoneName: record?.milestone?.name,
				},
				writableFields: [],
			};
		},
		render: (anchor) => {
			const values = anchor.values as {
				title?: string;
				projectName?: string;
				milestoneName?: string;
			};
			return [
				`【当前讨论的任务】#${anchor.scope.id} ${values.title ?? ""}`,
				`- 所属项目：${values.projectName ?? ""}`,
				`- 所属里程碑：${values.milestoneName ?? ""}`,
			].join("\n");
		},
		writeRules: [],
	};
}

/**
 * 假插件 —— 提供一个会记下调用的 `pm_create_task` 命令。
 *
 * ⚠️ **命令目录来自插件**（内核不认业务）⇒ 单测塞一个只装假插件的注册表，
 *    就不用打 AiAdmin 了。
 */
function fakePlugins(calls: unknown[] = []): PluginRegistry {
	const registry = new PluginRegistry();
	registry.register({
		// ⚠️ id 要跟**真实智能体配置**里写的一致（agents/pm/agent.yaml ⇒ plugin: pm）
		// ⚠️ **命令名也要在白名单里**（`agents/pm/agent.yaml` 的 `tools:` ⇒ 运行时按它过滤）
		//    ⇒ 本用例**不传**智能体配置 ⇒ 用的是仓里真那份 ⇒ 名字必须对得上（issue #182）。
		id: "pm",
		commands: [
			{
				name: "pm_create_task",
				label: "创建任务",
				description: "假的建任务命令（测试用）",
				inputSchema: { type: "object", properties: {} },
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
				},
				execute: async (params: Record<string, unknown>) => {
					calls.push(params);
					return { content: [{ type: "text", text: "建好了" }] };
				},
			},
		],
		context: fakeContextProvider(),
	});
	return registry;
}

/** 造一个运行时（工具一被调用就真的记一笔 ⇒ 能数出「跑了几遍」）。 */
function makeRuntime(options: { acks?: CommandAckStore } = {}): {
	runtime: AgentRuntime;
	calls: unknown[];
	appended: MessageRecord[];
	/** 造 pi 会话时收到的参数（用来断言「历史有没有交给它」）。 */
	sessionOptions: CreateDshSessionOptions[];
} {
	const calls: unknown[] = [];
	const { store, appended } = fakeStore(fakeConversation());
	const audit = fakeAudit();
	const sessionOptions: CreateDshSessionOptions[] = [];

	const runtime = new AgentRuntime({
		store,
		audit: audit.writer,
		commandAcks: options.acks ?? fakeCommandAcks().acks,
		// 假会话：一收到 prompt 就调工具（模拟模型调 pm_create_task）
		createDshSession: async (options: CreateDshSessionOptions) => {
			sessionOptions.push(options);
			const tools = options.tools;
			return {
				prompt: async (): Promise<void> => {
					const tool = tools[0];
					if (tool === undefined) {
						throw new Error("一个工具都没注册");
					}
					await tool.execute(
						{ project_key: "PRJ-1", title: "标题" },
						options.toolContext,
					);
				},
				subscribe: () => () => {},
				dispose: () => {},
				isStreaming: false,
			};
		},
		plugins: fakePlugins(calls),
		resolveUser: async () => ({ id: 2 }),
	});
	return { runtime, calls, appended, sessionOptions };
}

/** 等条件成立（最多 timeoutMs 毫秒）。 */
async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!predicate()) {
		if (Date.now() > deadline) {
			throw new Error("等待超时（条件一直没成立）");
		}
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

/** 睡一小会儿（用来确认「没有第二轮」）。 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 一条命令的请求体。 */
function command(commandId: string, message = "建个任务"): {
	conversationId: string;
	token: string;
	message: string;
	commandId: string;
	userId: string;
} {
	return {
		conversationId: "conv-1",
		token: "caller-token-must-not-leak",
		message,
		commandId,
		userId: "2",
	};
}

afterAll(async () => {
	// 关掉 Prisma 的连接引擎（测试不查库，但模块级单例已经建好了）
	await prisma.$disconnect();
});

/* ------------------------------------------------------------------ 用例 */

describe("运行时 · 命令去重（Idempotency-Key）", () => {
	it("同一个 commandId 提交两次 ⇒ 工具只跑了一次，两次拿到同一个 ack", async () => {
		const { runtime, calls } = makeRuntime();

		const first = await runtime.submitCommand(command("cmd-1"));
		await waitFor(() => calls.length >= 1);

		const second = await runtime.submitCommand(command("cmd-1"));
		await sleep(50);

		// ⚠️ 关键断言：**只跑了一次**（否则就是两个任务）
		expect(calls).toHaveLength(1);
		// 两次拿到的是同一个 ack
		expect(second).toEqual(first);
		expect(second.id).toBe("cmd-1");
		expect(second.success).toBe(true);
	});

	it("重复的 commandId 不会把用户那句话再落一次库", async () => {
		const { runtime, calls, appended } = makeRuntime();

		await runtime.submitCommand(command("cmd-1"));
		await waitFor(() => calls.length >= 1);
		await runtime.submitCommand(command("cmd-1"));
		await sleep(50);

		expect(appended).toHaveLength(1);
	});

	it("不同的 commandId ⇒ 各自都跑（不会误吞）", async () => {
		const { runtime, calls } = makeRuntime();

		await runtime.submitCommand(command("cmd-1"));
		await waitFor(() => calls.length >= 1);
		await runtime.submitCommand(command("cmd-2"));
		await waitFor(() => calls.length >= 2);
		await sleep(50);

		expect(calls).toHaveLength(2);
	});

	it("⭐ 事实源是**产品事实表** ⇒ 进程重启后同一个 commandId 仍然不重跑", async () => {
		// ⚠️ **两个「进程」共用同一份回执事实源**（生产上就是 `ai_command_ack` 表）
		const { acks } = fakeCommandAcks();
		const first = makeRuntime({ acks });
		await first.runtime.submitCommand(command("cmd-a"));
		await waitFor(() => first.calls.length >= 1);

		// 第二个「进程」：内存里什么都没有（回执在事实源里）
		const second = makeRuntime({ acks });
		const ack = await second.runtime.submitCommand(command("cmd-a"));
		await sleep(50);

		// ⇒ 回上次那个 ack（**没有重跑**）
		expect(ack.id).toBe("cmd-a");
		expect(second.calls).toHaveLength(0);
	});

	it("⚠️ 回执**读不到** ⇒ 按「没受理过」处理（不许把命令搞挂）", async () => {
		// ⚠️ 老库还没迁移 ⇒ 表都不存在 ⇒ 读会报错
		const acks: CommandAckStore = {
			recall: async () => {
				throw new Error("表不存在");
			},
			remember: async () => {},
		};
		const { runtime, calls } = makeRuntime({ acks });

		const ack = await runtime.submitCommand(command("cmd-a"));
		await waitFor(() => calls.length >= 1);

		// ⇒ 命令照常受理（**宁可重跑，也别让对话进不来**）
		expect(ack.id).toBe("cmd-a");
		expect(calls).toHaveLength(1);
	});

	it("⚠️ 回执**写不上** ⇒ 命令照样成功（数据已经写下去了）", async () => {
		const acks: CommandAckStore = {
			recall: async () => undefined,
			remember: async () => {
				throw new Error("写不进去");
			},
		};
		const { runtime, calls } = makeRuntime({ acks });

		const ack = await runtime.submitCommand(command("cmd-a"));
		await waitFor(() => calls.length >= 1);

		expect(ack.success).toBe(true);
		expect(calls).toHaveLength(1);
	});
});

/* -------------------------------------------------- P0：会话上下文 */

/**
 * 场景：**进程重启后**（或通道被回收后），模型仍然记得之前聊过什么。
 *
 * ⚠️ issue #123 拔掉 pi 之后，**上下文连续性由 dsh 自己的会话日志负责**
 *    （会话 id = dsh 的 session id ⇒ dsh 侧按同一个 id 恢复自己的会话）
 *    ⇒ 这里钉的是「**会话 id 就是会话 id**」与「**映射落库**」。
 */
describe("运行时 · 会话上下文（P0）", () => {
	it("dsh 会话的 id 就是我们的会话 id（⇒ dsh 侧能按同一个 id 恢复会话）", async () => {
		const { runtime, sessionOptions } = makeRuntime();

		await runtime.submitCommand(command("cmd-1"));
		await waitFor(() => sessionOptions.length >= 1);

		expect(sessionOptions[0]?.conversationId).toBe("conv-1");
	});

	it("⭐ 会话 ↔ dsh session 的映射**落库**（重启后仍然是同一个 dsh 会话）", async () => {
		const { store, appended, sessionIds } = fakeStore(fakeConversation());
		const audit = fakeAudit();
		const sessionOptions: CreateDshSessionOptions[] = [];
		// ⚠️ **两个「进程」共用同一份回执事实源**（生产上就是 `ai_command_ack` 表）
		const { acks } = fakeCommandAcks();

		// 第一个「进程」：聊了一轮（用户一句 + 助手一句）
		const first = new AgentRuntime({
			store,
			audit: audit.writer,
			commandAcks: acks,
			sessionEvents: { list: async () => [], append: async () => {} },
			createDshSession: async (options: CreateDshSessionOptions) => {
				sessionOptions.push(options);
				return {
					prompt: async (): Promise<void> => {
						// 模拟助手回答落库
						await store.appendMessage("conv-1", "ASSISTANT", "好，建了", 2);
					},
					subscribe: () => () => {},
					dispose: () => {},
					isStreaming: false,
				};
			},
			plugins: fakePlugins(),
			resolveUser: async () => ({ id: 2 }),
		});
		await first.submitCommand(command("cmd-1"));
		await waitFor(() => appended.length >= 2);
		await first.closeAll();

		// 第二个「进程」：同一个 store（历史还在），新建一个运行时
		const second = new AgentRuntime({
			store,
			audit: audit.writer,
			commandAcks: acks,
			sessionEvents: { list: async () => [], append: async () => {} },
			createDshSession: async (options: CreateDshSessionOptions) => {
				sessionOptions.push(options);
				return {
					prompt: async (): Promise<void> => {},
					subscribe: () => () => {},
					dispose: () => {},
					isStreaming: false,
				};
			},
			plugins: fakePlugins(),
			resolveUser: async () => ({ id: 2 }),
		});
		await second.submitCommand(command("cmd-2"));
		await waitFor(() => sessionOptions.length >= 2);

		// ⚠️ 关键断言：新建的会话**用的是同一个会话 id** ⇒ dsh 侧恢复的是同一个会话
		const restored = sessionOptions[1];
		expect(restored?.conversationId).toBe("conv-1");
		// ⚠️ 映射也落库了（`ai_conversation.dsh_session_id`）⇒ 查得到「这个会话对应哪个 dsh 会话」
		expect(sessionIds).toContain("conv-1");
	});
});

/* ------------------------------------------- P1：pi 原生的排队语义 */

/** 造一个「正在流式输出」的运行时（假会话的 isStreaming 恒为 true）。 */
function makeStreamingRuntime(): {
	runtime: AgentRuntime;
	prompted: string[];
	followed: string[];
	steered: string[];
} {
	const { store } = fakeStore(fakeConversation());
	const audit = fakeAudit();
	const prompted: string[] = [];
	const followed: string[] = [];
	const steered: string[] = [];

	const runtime = new AgentRuntime({
		store,
		audit: audit.writer,
		commandAcks: fakeCommandAcks().acks,
		createDshSession: async (options: CreateDshSessionOptions) => ({
			prompt: async (text: string): Promise<void> => {
				prompted.push(text);
			},
			subscribe: () => () => {},
			dispose: () => {},
			isStreaming: true,
			followUp: async (text: string) => {
				followed.push(text);
				return "queued" as const;
			},
			steer: async (text: string) => {
				steered.push(text);
				return "queued" as const;
			},
		}),
		plugins: fakePlugins(),
		resolveUser: async () => ({ id: 2 }),
	});

	return { runtime, prompted, followed, steered };
}

describe("运行时 · 排队语义（P1）", () => {
	it("轮次在跑时，普通 prompt 走 followUp（排队，不打断）", async () => {
		const { runtime, prompted, followed } = makeStreamingRuntime();

		await runtime.submitCommand(command("cmd-1", "第一句"));
		await waitFor(() => followed.length >= 1);

		expect(followed).toEqual(["第一句"]);
		// ⚠️ 没有另起一轮（否则就是两个模型请求在抢）
		expect(prompted).toHaveLength(0);
	});

	it("轮次在跑时，prompt-steer 走 steer（打断当前轮）", async () => {
		const { runtime, followed, steered } = makeStreamingRuntime();

		await runtime.submitCommand({
			...command("cmd-1", "改主意了"),
			type: "prompt-steer",
		});
		await waitFor(() => steered.length >= 1);

		expect(steered).toEqual(["改主意了"]);
		expect(followed).toHaveLength(0);
	});

	it("轮次在跑时，prompt-followup 明确排队（不进 steer）", async () => {
		const { runtime, followed, steered } = makeStreamingRuntime();

		await runtime.submitCommand({
			...command("cmd-1", "排队这句"),
			type: "prompt-followup",
		});
		await waitFor(() => followed.length >= 1);

		expect(followed).toEqual(["排队这句"]);
		expect(steered).toHaveLength(0);
	});
});

/* ------------------------------------------------------------- P2：中止 */

/** 造一个能中止的运行时。 */
function makeAbortableRuntime(): {
	runtime: AgentRuntime;
	abortedCount: () => number;
	/** 会话建好了吗（建会话要先读一次库拿 agent_id ⇒ 慢一拍）。 */
	sessionCount: () => number;
} {
	const { store } = fakeStore(fakeConversation());
	const audit = fakeAudit();
	let aborted = 0;
	let sessions = 0;

	const runtime = new AgentRuntime({
		store,
		audit: audit.writer,
		commandAcks: fakeCommandAcks().acks,
		createDshSession: async (options: CreateDshSessionOptions) => {
			sessions += 1;
			return {
				prompt: async (): Promise<void> => {
					void options;
				},
				subscribe: () => () => {},
				dispose: () => {},
				isStreaming: true,
				abort: async (): Promise<void> => {
					aborted += 1;
				},
			};
		},
		plugins: fakePlugins(),
		resolveUser: async () => ({ id: 2 }),
	});

	return { runtime, abortedCount: () => aborted, sessionCount: () => sessions };
}

describe("运行时 · 中止（P2）", () => {
	it("abort 会叫 pi 的 session.abort()", async () => {
		const { runtime, abortedCount, sessionCount } = makeAbortableRuntime();

		await runtime.submitCommand(command("cmd-1"));
		// ⚠️ **等会话真的建好**（建会话要先读一次库拿 agent_id ⇒ 慢一拍）
		await waitFor(() => sessionCount() >= 1);
		await runtime.abort("conv-1", "2");

		expect(abortedCount()).toBe(1);
	});

	it("中止别人的会话 ⇒ 报「不存在」（不泄露会话是否存在）", async () => {
		const { runtime } = makeAbortableRuntime();

		await expect(runtime.abort("conv-1", "999")).rejects.toThrow(/不存在/);
	});
});

/* ------------------------------------------- P4：token 轮换（MCP 身份） */

/**
 * 场景：同一个会话，调用方的 token 换了（重新登录 / token 轮换）。
 *
 * ⚠️ **越权风险**：老会话的 MCP 连接带着**旧 token** ⇒
 *    模型调 MCP 时用的还是上一个人的身份。
 */
describe("运行时 · token 轮换（P4）", () => {
	/** 造一个能记录 createSession 参数的运行时。 */
	function makeRuntimeWithMcp(mcpUrl: string | null): {
		runtime: AgentRuntime;
		created: CreateDshSessionOptions[];
	} {
		const { store } = fakeStore(fakeConversation());
		const audit = fakeAudit();
		const created: CreateDshSessionOptions[] = [];

		const runtime = new AgentRuntime({
			store,
			audit: audit.writer,
			commandAcks: fakeCommandAcks().acks,
			mcpUrl,
			createDshSession: async (options: CreateDshSessionOptions) => {
				created.push(options);
				return {
					prompt: async (): Promise<void> => {},
					subscribe: () => () => {},
					dispose: () => {},
					isStreaming: false,
				};
			},
			plugins: fakePlugins(),
			resolveUser: async () => ({ id: 2 }),
		});

		return { runtime, created };
	}

	it("token 变了 ⇒ 重建 pi 会话（老会话不能继续用旧 token 调 MCP）", async () => {
		const { runtime, created } = makeRuntimeWithMcp("http://aiadmin.test/api/v1/mcp");

		await runtime.submitCommand({ ...command("cmd-1"), token: "token-a" });
		await waitFor(() => created.length >= 1);
		expect(created[0]?.mcpServers?.[0]?.token).toBe("token-a");

		// ⚠️ 同一个会话，但 token 换了
		await runtime.submitCommand({ ...command("cmd-2"), token: "token-b" });
		await waitFor(() => created.length >= 2);

		// ⇒ 重建了一个会话，带的是**新** token
		expect(created[1]?.mcpServers?.[0]?.token).toBe("token-b");
	});

	it("token 没变 ⇒ 不重建会话（别每次都重连 MCP）", async () => {
		const { runtime, created } = makeRuntimeWithMcp("http://aiadmin.test/api/v1/mcp");

		await runtime.submitCommand({ ...command("cmd-1"), token: "token-a" });
		await waitFor(() => created.length >= 1);
		await runtime.submitCommand({ ...command("cmd-2"), token: "token-a" });
		await sleep(50);

		expect(created).toHaveLength(1);
	});

	it("没配 MCP 地址 ⇒ 不接 MCP（后端还没部署时零噪音）", async () => {
		// ⚠️ `null` = **显式不接**（不给会取环境变量，而 .env 里可能已经配了）
		const { runtime, created } = makeRuntimeWithMcp(null);

		await runtime.submitCommand({ ...command("cmd-1"), token: "token-a" });
		await waitFor(() => created.length >= 1);

		expect(created[0]?.mcpServers).toEqual([]);
	});
});

/* ------------------------------------------------------------------ 讨论上下文 */

describe("运行时 · 讨论上下文（与 AI 讨论）", () => {
	/** 一个前端发来的上下文（任务 + 项目 + 里程碑）。 */
	const context = {
		task: {
			id: 6,
			project_id: 5,
			title: "测试333",
			type_code: "feature",
			status_code: "in_progress",
			priority_code: "P1",
		},
		labels: { in_progress: "进行中", P1: "高", feature: "功能" },
		project: { id: 5, name: "财务对账系统升级" },
		milestone: { id: 5, name: "M5 已延期" },
	};

	/** 造一个会**记下 prompt 文本**的运行时。 */
	function makeContextRuntime(): {
		runtime: AgentRuntime;
		prompts: string[];
		appended: MessageRecord[];
	} {
		const prompts: string[] = [];
		const { store, appended } = fakeStore(fakeConversation());
		const runtime = new AgentRuntime({
			store,
			audit: fakeAudit().writer,
			commandAcks: fakeCommandAcks().acks,
			createDshSession: async () => ({
				prompt: async (message: string): Promise<void> => {
					prompts.push(message);
				},
				subscribe: () => () => {},
				dispose: () => {},
				isStreaming: false,
			}),
			plugins: fakePlugins(),
			resolveUser: async () => ({ id: 2 }),
		});
		return { runtime, prompts, appended };
	}

	it("给模型的话 = 上下文块 + 用户原话（模型得知道在聊哪条任务）", async () => {
		const { runtime, prompts } = makeContextRuntime();

		await runtime.submitCommand({
			...command("cmd-1", "这条做完了"),
			context,
		});
		await waitFor(() => prompts.length >= 1);

		const prompt = prompts[0] ?? "";
		expect(prompt).toContain("【当前讨论的任务】#6 测试333");
		expect(prompt).toContain("财务对账系统升级");
		expect(prompt).toContain("M5 已延期");
		// 用户那句**原样**在里面（上下文在前，用户的话在后）
		expect(prompt).toContain("这条做完了");
	});

	it("⭐ 库里存的仍是用户原话（界面里不能混进系统生成的上下文）", async () => {
		const { runtime, appended } = makeContextRuntime();

		await runtime.submitCommand({
			...command("cmd-1", "这条做完了"),
			context,
		});
		await waitFor(() => appended.length >= 1);

		const userMessage = appended.find((row) => row.role === "USER");
		expect(userMessage?.content).toBe("这条做完了");
		expect(userMessage?.content).not.toContain("【当前讨论的任务】");
	});

	it("没有上下文 ⇒ 给模型的就是用户原话（普通聊天）", async () => {
		const { runtime, prompts } = makeContextRuntime();

		await runtime.submitCommand(command("cmd-1", "你好"));
		await waitFor(() => prompts.length >= 1);

		expect(prompts[0]).toBe("你好");
	});
});

/* ------------------------------------- issue #208：并发建会话（只起一个 dsh 进程） */

/**
 * 造一个「建会话要慢一拍」的运行时（**并发场景的放大器**）。
 *
 * ⚠️ **为什么建会话要慢**：真实的 dsh 会话要起进程（几百毫秒）
 *    ⇒ 第二条命令一定落在「第一个还在建」的窗口里 ⇒ 竞态必现。
 */
function makeConcurrentRuntime(): {
	runtime: AgentRuntime;
	/** 建了几个 dsh 会话（**一个会话 = 一个 dsh 进程**）。 */
	sessionCount: () => number;
	/** 模型按顺序收到的那些话。 */
	prompted: string[];
} {
	const { store } = fakeStore(fakeConversation());
	const audit = fakeAudit();
	const prompted: string[] = [];
	let sessionCount = 0;

	const runtime = new AgentRuntime({
		store,
		audit: audit.writer,
		commandAcks: fakeCommandAcks().acks,
		createDshSession: async (): Promise<AgentSessionLike> => {
			sessionCount += 1;
			// ⚠️ **慢一拍**（⇒ 第二条命令一定撞在这个窗口里）。
			await sleep(20);
			return {
				prompt: async (text: string): Promise<void> => {
					prompted.push(text);
				},
				subscribe: () => () => {},
				dispose: () => {},
				isStreaming: false,
			};
		},
		plugins: fakePlugins(),
		resolveUser: async () => ({ id: 2 }),
	});

	return { runtime, sessionCount: () => sessionCount, prompted };
}

describe("运行时 · 并发建会话（issue #208）", () => {
	it("⭐ 同一条会话连发两条 ⇒ 只建一个 dsh 会话（不是两个 dsh 进程）", async () => {
		const { runtime, sessionCount } = makeConcurrentRuntime();

		// ⚠️ **连发**（不等第一条跑完 ⇒ 这才是并发场景）。
		const first = runtime.submitCommand(command("cmd-1", "第一句"));
		const second = runtime.submitCommand(command("cmd-2", "第二句"));
		const acks = await Promise.all([first, second]);
		await sleep(100);

		expect(acks[0]?.success).toBe(true);
		expect(acks[1]?.success).toBe(true);
		// ⚠️ **关键断言**：只建了一个 ⇒ 只起了一个 dsh 进程。
		expect(sessionCount()).toBe(1);
	});

	it("同一条会话连发两条 ⇒ 两条都进了同一个会话，且顺序不变", async () => {
		const { runtime, prompted } = makeConcurrentRuntime();

		await Promise.all([
			runtime.submitCommand(command("cmd-1", "第一句")),
			runtime.submitCommand(command("cmd-2", "第二句")),
		]);
		await waitFor(() => prompted.length >= 2);

		// ⚠️ **顺序不变**（第一条先到 ⇒ 第二条排在后面）。
		expect(prompted).toEqual(["第一句", "第二句"]);
	});
});
