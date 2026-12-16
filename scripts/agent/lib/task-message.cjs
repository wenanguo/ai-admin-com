/**
 * 派活的**任务消息**（唯一发给模型的那句话）。
 *
 * ## 它现在服务哪条流程（issue #387）
 *
 * ⚠️ 主链路是 **Orca automation 定时触发的开发人员 bot**，
 *    流程真相在 [`docs/flow/研发循环.md`](../../../docs/flow/研发循环.md)。
 *    本模块属于那条流程里的 **「人工手动派一条 issue」的备用通道**
 *    （`scripts/agent/dispatch.cjs` ⇒ headless dsh 子代理）。
 *
 * ## 为什么要抽出来
 *
 * 任务消息里那几条「⛔ 不许」是**踩过坑换来的**（实测记录见各条的注释）⇒
 * 它们**不能只待在一行字符串里** ⇒ 抽成模块 + 配单测 ⇒
 * **以后谁改了它，测试会红**。
 *
 * ## 为什么要有「⛔ 不许」这几条
 *
 * | 不许 | 实测教训 |
 * | ---- | -------- |
 * | 动 `docs/pm/log.md` | 子代理**基于旧 main** ⇒ 合并时把 PM 的关单记录**删掉** ⇒ **连删 7 次**（#169/#182/#183/#193/#194/#195/#196）⇒ PM 每次合并前都得手工把 `main` 并回去救 |
 * | 删既有测试 | 重写测试文件时**顺手把别的 `describe` 整块删掉** ⇒ 净丢覆盖（#195：`readMcpServers` 的 3 个测试没了）⇒ 要靠 PM 逐文件核 diff 才抓得到 |
 * | 超范围 | 「顺手」改了单子/清单外的文件 ⇒ 战场变大 ⇒ 验收口径失真 |
 */

/** 三条「⛔ 不许」（每条都写清**为什么**，免得模型觉得是空话）。 */
const FORBIDDEN_RULES = [
	'⛔ **不许动 `docs/pm/log.md`**（那是 PM 的账本 ⇒ PM 自己写）⇒ 实测：基于旧 main 的分支会把它**删掉**，PM 合并前每次都得手工救回来（已连删 7 次）。',
	'⛔ **不许删既有测试**（要改就改 ⇒ 不许整块删掉别的 `describe`）⇒ 实测：重写测试文件时顺手删掉一整个测试组 ⇒ 净丢覆盖。',
	'⛔ **不许超范围**：本单/清单之外的文件不许顺手改 ⇒ 发现了写进 PR 正文的「范围外的发现」，别自己扩大战场。',
];

/**
 * 拼出派活的**任务消息**。
 *
 * @param {object} input 输入。
 * @param {number} input.issueNumber issue 号。
 * @param {boolean} input.noMerge 是否只开 PR 不合并。
 * @param {string | undefined} input.note 本次的具体指令（可空）。
 * @returns {string} 任务消息。
 */
function buildTaskMessage({ issueNumber, noMerge, note }) {
	const extra = noMerge
		? '**本次只开 PR，不要合并** —— 这是大改动/高风险 ⇒ 停下来等人拍板。'
		: 'CI 绿后按流程合并（PR 正文写 Closes #xx）。';
	return (
		`按上面附加的开发流程完成 issue #${issueNumber}。` +
		`\n额外要求：${extra}` +
		`\n只做这一条 issue，不要碰别的。` +
		`\n⚠️ **先落骨架并提交**（哪怕是空壳）⇒ 先有 PR，再迭代细节；别把仓库翻个遍。` +
		`\n完成前请：更新 docs/notes/、在 issue 上留一条评论（做了什么 / 怎么验 / PR 号）。` +
		`\n\n${FORBIDDEN_RULES.join('\n')}` +
		(note ? `\n\n【本次的具体指令】\n${note}` : '')
	);
}

module.exports = { FORBIDDEN_RULES, buildTaskMessage };
