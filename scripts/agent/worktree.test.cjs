/**
 * `scripts/agent/worktree.cjs remove` 的**防误删判据**的单元测试（node:test，零依赖）。
 *
 * ## 为什么要有它
 *
 * issue #219 的真因：**本仓的 PR 一律 squash 合并**
 * ⇒ 原分支的提交**不是** `main` 的祖先 ⇒ `main..branch` 非空
 * ⇒ ⇒ 旧判据（"有 base 没有的提交 ⇒ 拒绝删"）是**假报**
 * ⇒ ⇒ 实测害得 #209（本地卫生）**10 个工作区删不掉**。
 *
 * ⇒ 而修完之后**判据换了**（"这些提交还在不在远端分支上"）⇒ 必须有测试兜住，
 *   否则下次改回去没人知道。
 *
 * ## 它断言什么
 *
 * | 场景 | 期望 |
 * | ---- | ---- |
 * | 本地提交**没推到远端** | **拒绝**（删了真会丢代码） |
 * | 分支**已推到远端** | 放行（提交在远端 ⇒ 删工作区不丢东西） |
 * | **真 squash 合并**（提交不在 `main` 祖先链、但还在远端分支上） | 放行（这正是 #219 的现场） |
 * | 工作区**有未提交改动** | 仍然拒绝（这条判据没动过） |
 *
 * ## 跑法
 *
 * ```bash
 * node --test scripts/agent/worktree.test.cjs
 * ```
 *
 * ⚠️ **自建临时仓**（不碰本仓）⇒ 每次跑都是干净现场。
 * ⚠️ Windows 专属坑见 `merge-pr.test.cjs` 的文件头（分支名要唯一、清理不许盖掉真错）。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'agent', 'worktree.cjs');

/** 跑一条 git 命令（失败就抛）。 */
function git(args, cwd) {
	return execFileSync('git', args, { encoding: 'utf8', cwd }).trim();
}

/**
 * 造一个「有远端」的临时仓：`main` 分支 + 一个 bare 远端 `origin`。
 *
 * @param {string} dir 仓目录（要**还不存在**）。
 * @returns {{repo: string, remote: string, worktrees: string}} 各路径。
 */
function makeRepo(dir) {
	const repo = path.join(dir, 'repo');
	const remote = path.join(dir, 'remote.git');
	const worktrees = path.join(dir, 'wt');

	fs.mkdirSync(repo, { recursive: true });
	fs.mkdirSync(worktrees, { recursive: true });
	execFileSync('git', ['init', '--initial-branch=main', repo], { encoding: 'utf8' });
	git(['config', 'user.email', 'test@example.com'], repo);
	git(['config', 'user.name', 'Test'], repo);

	// 一个 bare 远端 ⇒ 「远端分支」是真实存在的（`git branch -r --contains` 才认得出）。
	execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], { encoding: 'utf8' });
	git(['remote', 'add', 'origin', remote], repo);

	fs.writeFileSync(path.join(repo, 'README.md'), '# base\n', 'utf8');
	git(['add', '.'], repo);
	git(['commit', '-m', 'base'], repo);
	git(['push', '-u', 'origin', 'main'], repo);

	return { repo, remote, worktrees };
}

/**
 * 在临时仓里建一个工作区（分支 `agent/<名字>`）。
 *
 * @param {{repo: string, worktrees: string}} env 临时仓。
 * @param {string} name 名字（分支名 ⇒ `agent/<名字>`）。
 * @returns {string} 工作区路径。
 */
function addWorktree(env, name) {
	const target = path.join(env.worktrees, name);
	git(['worktree', 'add', '-b', `agent/${name}`, target], env.repo);
	return target;
}

/**
 * 跑 `worktree.cjs remove <名字>`。
 *
 * @param {{repo: string, worktrees: string}} env 临时仓。
 * @param {string} name 名字。
 * @returns {{code: number, out: string}} 退出码与输出。
 */
function removeWorktree(env, name) {
	try {
		const out = execFileSync('node', [SCRIPT, 'remove', name], {
			encoding: 'utf8',
			cwd: env.repo,
			env: {
				...process.env,
				AI_REPO_ROOT: env.repo,
				AI_WORKTREE_ROOT: env.worktrees,
			},
			stdio: 'pipe',
		});
		return { code: 0, out: out ?? '' };
	} catch (error) {
		return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
	}
}

/** 建一个临时目录（跑完清掉）。 */
function withTempDir(fn) {
	const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'wt-guard-'));
	try {
		return fn(dir);
	} finally {
		try {
			fs.rmSync(dir, { recursive: true, force: true });
		} catch {
			// 清不掉就算了 ⇒ 别让清理的错盖掉真错（见 merge-pr.test.cjs 的文件头）。
		}
	}
}

test('本地未推送的提交 ⇒ 拒绝删除（真会丢代码）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const target = addWorktree(env, 'local-only');

		fs.writeFileSync(path.join(target, 'a.txt'), 'local\n', 'utf8');
		git(['add', '.'], target);
		git(['commit', '-m', '只在本地'], target);

		const result = removeWorktree(env, 'local-only');

		assert.notStrictEqual(result.code, 0, '本地独有的提交 ⇒ 必须拒绝删除');
		assert.ok(fs.existsSync(target), '拒绝时工作区必须还在');
	});
});

test('已推到远端的分支 ⇒ 放行（提交在远端 ⇒ 不丢东西）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const target = addWorktree(env, 'pushed');

		fs.writeFileSync(path.join(target, 'b.txt'), 'pushed\n', 'utf8');
		git(['add', '.'], target);
		git(['commit', '-m', '推到远端'], target);
		git(['push', 'origin', 'agent/pushed'], env.repo);

		const result = removeWorktree(env, 'pushed');

		assert.strictEqual(result.code, 0, `已推送的分支应当放行，实际输出：${result.out}`);
		assert.ok(!fs.existsSync(target), '放行后工作区应当被删掉');
	});
});

test('真 squash 合并的分支 ⇒ 放行（#219 的现场：提交不在 main 的祖先链上）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const target = addWorktree(env, 'squashed');

		fs.writeFileSync(path.join(target, 'c.txt'), 'squashed\n', 'utf8');
		git(['add', '.'], target);
		git(['commit', '-m', '被 squash 的提交'], target);
		git(['push', 'origin', 'agent/squashed'], env.repo);

		// ★ squash 合并到 main ⇒ **分支的提交不是 main 的祖先**（这正是假报的来源）。
		git(['merge', '--squash', 'agent/squashed'], env.repo);
		git(['commit', '-m', 'squash 合并（PR #220 的形状）'], env.repo);
		git(['push', 'origin', 'main'], env.repo);

		// `merge-base --is-ancestor` 失败时 exit code 非 0 ⇒ 用 assert.throws 表达「不是祖先」。
		assert.throws(() => git(['merge-base', '--is-ancestor', 'agent/squashed', 'main'], env.repo));

		const result = removeWorktree(env, 'squashed');

		assert.strictEqual(
			result.code,
			0,
			`squash 合并的分支应当放行，实际输出：${result.out}`,
		);
		assert.ok(!fs.existsSync(target), '放行后工作区应当被删掉');
	});
});

test('有未提交改动 ⇒ 仍然拒绝（这条判据没动过）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const target = addWorktree(env, 'dirty');

		fs.writeFileSync(path.join(target, 'd.txt'), '还没提交\n', 'utf8');

		const result = removeWorktree(env, 'dirty');

		assert.notStrictEqual(result.code, 0, '脏工作区必须拒绝删除');
		assert.ok(fs.existsSync(target), '拒绝时工作区必须还在');
	});
});
