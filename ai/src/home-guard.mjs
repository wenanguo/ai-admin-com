/**
 * 「没碰主人 dsh home」的守门人（issue #483）。
 *
 * ## 为什么需要它
 *
 * 主人自己的 dsh home（`~/.dsh`）里有**真凭据**（`openai-gateway/api-key`）⇒ 本模块
 * ⛔ **不许读、不许写、不许动**（**只读也算碰**）⇒ 派活链路的 `.scratch/dispatch/dsh-home` 同理。
 *
 * ⇒ 光「代码里没写那个路径」不够 ⇒ 要**可核证据**：跑真调模型**前后各快照一次**
 * （文件清单 / 数量 / mtime）⇒ **两次零变化**。
 *
 * ## 顺序（关键）
 *
 * **第一次快照必须在「本模块启动之前」** ⇒ 否则快照里已经含 dsh 自己写进去的东西
 * ⇒ 「零变化」就证明不了任何事。
 *
 * ⚠️ 本文件只**列目录项**（路径 / mtime / 大小）⇒ 不读文件内容。
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * 快照里记录的一个条目。
 *
 * @typedef {object} SnapshotEntry
 * @property {string} path 相对路径（正斜杠）。
 * @property {number} mtimeMs 最后修改时间（毫秒）。
 * @property {number} size 文件大小（字节）。
 */

/**
 * 给目录拍个快照（文件清单 / 数量 / mtime）。
 *
 * @param {string} dir 目录（不存在 ⇒ 空快照）。
 * @returns {{dir: string, count: number, entries: SnapshotEntry[]}} 快照。
 */
export function snapshotDirectory(dir) {
	const root = resolve(dir);
	/** @type {SnapshotEntry[]} */
	const entries = [];

	/**
	 * 递归收集。
	 *
	 * @param {string} current 当前目录。
	 */
	const walk = (current) => {
		let items;
		try {
			items = readdirSync(current, { withFileTypes: true });
		} catch {
			return;
		}
		for (const item of items) {
			const full = join(current, item.name);
			if (item.isDirectory()) {
				walk(full);
				continue;
			}
			try {
				const stat = statSync(full);
				entries.push({
					path: relative(root, full).replace(/\\/g, '/'),
					mtimeMs: stat.mtimeMs,
					size: stat.size,
				});
			} catch {
				// 竞态（文件刚好没了）⇒ 跳过。
			}
		}
	};

	walk(root);
	entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	return { dir: root, count: entries.length, entries };
}

/**
 * 比对两次快照 ⇒ 列出所有变化。
 *
 * @param {{dir: string, count: number, entries: SnapshotEntry[]}} before 之前。
 * @param {{dir: string, count: number, entries: SnapshotEntry[]}} after 之后。
 * @returns {{added: string[], removed: string[], modified: string[]}} 变化清单。
 */
export function compareSnapshots(before, after) {
	const beforeMap = new Map(before.entries.map((entry) => [entry.path, entry]));
	const afterMap = new Map(after.entries.map((entry) => [entry.path, entry]));

	/** @type {string[]} */
	const added = [];
	/** @type {string[]} */
	const removed = [];
	/** @type {string[]} */
	const modified = [];

	for (const [path, entry] of afterMap) {
		const previous = beforeMap.get(path);
		if (!previous) {
			added.push(path);
		} else if (previous.mtimeMs !== entry.mtimeMs || previous.size !== entry.size) {
			modified.push(path);
		}
	}
	for (const path of beforeMap.keys()) {
		if (!afterMap.has(path)) {
			removed.push(path);
		}
	}

	return { added, removed, modified };
}

/**
 * 把比对结果写成人话（一行 ⇒ 贴进 PR 正文）。
 *
 * @param {string} label 目录的标签。
 * @param {{dir: string, count: number, entries: SnapshotEntry[]}} before 之前。
 * @param {{dir: string, count: number, entries: SnapshotEntry[]}} after 之后。
 * @param {{added: string[], removed: string[], modified: string[]}} diff 差异。
 * @returns {string} 一行摘要。
 */
export function describeSnapshot(label, before, after, diff) {
	const changed = diff.added.length + diff.removed.length + diff.modified.length;
	return (
		`${label}：${before.count} 个文件 → ${after.count} 个文件 · ` +
		`新增 ${diff.added.length} · 删除 ${diff.removed.length} · 改动 ${diff.modified.length} · ` +
		`${changed === 0 ? '✅ 零变化' : '❌ 有变化'}`
	);
}
