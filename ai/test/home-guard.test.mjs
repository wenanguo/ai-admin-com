/**
 * 单测 —— 「没碰主人 dsh home」的快照守门人（issue #483）。
 *
 * 覆盖：**零变化**（同内容 ⇒ 无差异）· **有变化**能被发现（新增 / 删除 / 改动）·
 * **顺序**（先快照 ⇒ 后跑 ⇒ 再快照 ⇒ 对比）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compareSnapshots, describeSnapshot, snapshotDirectory } from '../src/home-guard.mjs';

/** 造一个临时目录。 */
function tempDir() {
	return mkdtempSync(join(tmpdir(), 'ai-home-guard-'));
}

test('空目录 ⇒ 零变化', () => {
	const dir = tempDir();
	const before = snapshotDirectory(dir);
	const after = snapshotDirectory(dir);
	const diff = compareSnapshots(before, after);
	assert.equal(before.count, 0);
	assert.deepEqual(diff, { added: [], removed: [], modified: [] });
	rmSync(dir, { recursive: true, force: true });
});

test('⭐ 跑完之后目录没变 ⇒ 零变化', () => {
	const dir = tempDir();
	mkdirSync(join(dir, 'profiles', 'sdk'), { recursive: true });
	writeFileSync(join(dir, 'profiles', 'sdk', 'x'), 'a');

	const before = snapshotDirectory(dir);
	// 「跑真调模型」⇒ 这里什么也不做（就是在别处写东西）。
	const after = snapshotDirectory(dir);
	const diff = compareSnapshots(before, after);
	assert.equal(before.count, after.count);
	assert.deepEqual(diff.added, []);
	assert.deepEqual(diff.removed, []);
	assert.deepEqual(diff.modified, []);
	assert.match(describeSnapshot('~/.dsh', before, after, diff), /零变化/);
	rmSync(dir, { recursive: true, force: true });
});

test('新增文件 ⇒ 被发现', () => {
	const dir = tempDir();
	const before = snapshotDirectory(dir);
	writeFileSync(join(dir, 'new.txt'), 'x');
	const after = snapshotDirectory(dir);
	const diff = compareSnapshots(before, after);
	assert.deepEqual(diff.added, ['new.txt']);
	assert.match(describeSnapshot('~/.dsh', before, after, diff), /有变化/);
	rmSync(dir, { recursive: true, force: true });
});

test('删除文件 ⇒ 被发现', () => {
	const dir = tempDir();
	writeFileSync(join(dir, 'old.txt'), 'x');
	const before = snapshotDirectory(dir);
	rmSync(join(dir, 'old.txt'));
	const after = snapshotDirectory(dir);
	const diff = compareSnapshots(before, after);
	assert.deepEqual(diff.removed, ['old.txt']);
	rmSync(dir, { recursive: true, force: true });
});

test('改动文件（mtime 变了）⇒ 被发现', () => {
	const dir = tempDir();
	const file = join(dir, 'a.txt');
	writeFileSync(file, 'a');
	const before = snapshotDirectory(dir);
	// 改 mtime + 大小（内容变了）。
	writeFileSync(file, 'bbbb');
	const future = new Date(Date.now() + 60_000);
	utimesSync(file, future, future);
	const after = snapshotDirectory(dir);
	const diff = compareSnapshots(before, after);
	assert.deepEqual(diff.modified, ['a.txt']);
	rmSync(dir, { recursive: true, force: true });
});

test('目录不存在 ⇒ 空快照（不炸）', () => {
	const dir = join(tmpdir(), 'ai-home-guard-not-exist-xyz');
	const snapshot = snapshotDirectory(dir);
	assert.equal(snapshot.count, 0);
});
