/**
 * 工具装配 —— 我们的命令 → **dsh 的工具目录**。
 *
 * ## 两件事
 *
 * ① **参数 schema 直接给**：我们的工具参数是 **JSON Schema**（MCP 的形状），
 *    而 **dsh 的工具注册表原生就收 raw JSON Schema**
 *    （照 `dsh-mcp-client/lib/index.js` 的 `parameters: inputSchema` 那样注册）
 *    ⇒ **不需要任何转换器**（issue #196 减法：从前自己写了一套 JSON Schema → dsh DSL）。
 *
 * ② **工具名归一化**：dsh 会把 MCP 工具限定成 `mcp__<server>__<tool>`
 *    ⇒ 前端的命令卡片直接显示工具名 ⇒ 不归一化就是**产品可见的变化**
 *    ⇒ 这里把前缀剥掉（`mcp__aiadmin__create_task` ⇒ `create_task`）。
 *
 * ## 目录长什么样
 *
 * 目录**不是**在这里发给 dsh 的 —— 它要进到 **dsh 运行时进程**里
 * （工具住在 dsh 的 tool registry 里）⇒ 这里产出的是一份 **JSON 目录**，
 * 由适配层在起运行时之前塞进环境变量（见 `runner.ts`）。
 */

import type { JsonSchema, McpToolDefinition } from "../../mcp/tool.ts";
import { requiresConfirmation } from "../../gate/gate.ts";
import { stripMcpToolPrefix } from "../../mcp/tool-names.ts";

// 一条工具目录项（**发给 dsh 侧插件**的形状）。
// ⚠️ `confirm` = 这个工具**要不要人点头**（口径在**我们**这边算 ⇒ dsh 只负责问）。
export interface DshToolSpec {
	/** 工具名（**归一化后**的 ⇒ 界面上显示的就是它）。 */
	name: string;
	/** 描述（模型靠这段话决定用不用它）。 */
	description: string;
	/** 参数 schema（**raw JSON Schema** ⇒ dsh 的工具注册表原生就吃这个）。 */
	parameters: JsonSchema;
	/** 要不要先问人（口径：「新增放行、修改要点头」）。 */
	confirm: boolean;
}

// 造工具目录（发给 dsh 侧插件）。
// @param tools 我们的命令（**MCP 工具形状**；已按智能体配置的白名单过滤）。
// @param prefixes 已知的 MCP 服务器前缀（用来归一化工具名）。
export function buildToolCatalog(
	tools: readonly McpToolDefinition[],
	prefixes: readonly string[] = [],
): DshToolSpec[] {
	return tools.map((tool) => {
		const name = stripMcpToolPrefix(tool.name, prefixes);
		return {
			name,
			description: tool.description,
			// ⚠️ **模型侧看的那份** = 我们的 `inputSchema`（本来就是 JSON Schema）
			//    ⇒ 原样给（**不转换** ⇒ dsh 原生就收这个形状）。
			parameters: tool.inputSchema,
			// ⚠️ **口径在我们这边算**（`update_` / `patch_` 要点头）⇒ dsh 只负责「问」。
			confirm: requiresConfirmation(name),
		};
	});
}
