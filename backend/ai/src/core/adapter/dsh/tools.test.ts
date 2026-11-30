/**
 * 工具装配 —— **raw JSON Schema 直接给** · 工具名归一化 · 「要不要点头」的口径。
 *
 * ⚠️ issue #196：从前这里有一整套「JSON Schema → dsh 的 DSL」的转换器
 *    ⇒ 现在**原样给**（dsh 的工具注册表原生就收 raw JSON Schema）。
 */

import { describe, expect, it } from "vitest";
import { buildToolCatalog } from "./tools.ts";
import type { JsonSchema, McpToolDefinition } from "../../mcp/tool.ts";

/** 造一个我们的命令工具（**只需要目录里关心的那几个字段**）。 */
function toolOf(name: string, inputSchema: JsonSchema): McpToolDefinition {
	return {
		name,
		label: name,
		description: `工具 ${name}`,
		inputSchema,
		execute: async () => ({
			content: [{ type: "text", text: "" }],
			details: { ok: true },
		}),
	};
}

describe("参数 schema（原样给 dsh）", () => {
	it("**一字不改**地进目录（raw JSON Schema ⇒ dsh 原生就吃这个）", () => {
		const schema: JsonSchema = {
			type: "object",
			properties: {
				title: { type: "string", description: "标题" },
				count: { type: "number" },
			},
			required: ["title"],
		};
		const catalog = buildToolCatalog([toolOf("create_task", schema)]);
		expect(catalog[0]?.parameters).toEqual(schema);
	});

	it("嵌套对象**也原样给**（开闭由插件侧补 ⇒ 模型看到的工具表不变）", () => {
		const schema: JsonSchema = {
			type: "object",
			properties: {
				detail: {
					type: "object",
					properties: { note: { type: "string" } },
					required: ["note"],
				},
			},
			required: ["detail"],
		};
		const catalog = buildToolCatalog([toolOf("create_task", schema)]);
		expect(catalog[0]?.parameters).toEqual(schema);
	});
});

describe("工具目录", () => {
	it("「新增放行、修改要点头」⇒ `confirm` 只给修改类工具", () => {
		const catalog = buildToolCatalog([
			toolOf("create_task", { type: "object", properties: { title: { type: "string" } } }),
			toolOf("update_task", { type: "object", properties: { id: { type: "number" } } }),
			toolOf("patch_task_status", {
				type: "object",
				properties: { id: { type: "number" } },
			}),
			toolOf("list_tasks", { type: "object", properties: {} }),
		]);
		expect(catalog.map((item) => [item.name, item.confirm])).toEqual([
			["create_task", false],
			["update_task", true],
			["patch_task_status", true],
			["list_tasks", false],
		]);
	});

	it("工具名归一化后再进目录", () => {
		const catalog = buildToolCatalog(
			[toolOf("mcp__aiadmin__create_task", { type: "object", properties: {} })],
			["mcp__aiadmin__"],
		);
		expect(catalog[0]?.name).toBe("create_task");
	});
});
