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

/**
 * **每次跑都唯一**的工作区名字。
 *
 * ⚠️ issue #207 的教训：固定名字 ⇒ 某一跑失败留下的**残骸分支**会挡住下一跑
 * ⇒ **每跑都红** ⇒ 而 Linux CI 每次全新 clone ⇒ CI 一直是绿的
 * ⇒ ⇒ 这条测试在 CI 上等于没在保护 Windows 上的开发者。
 */
let nameCounter = 0;
function uniqueName(prefix) {
	nameCounter += 1;
	return `${prefix}-${process.pid}-${Date.now()}-${nameCounter}`;
}

/**
 * 跑 `worktree.cjs add <名字>`。
 *
 * @param {{repo: string, worktrees: string}} env 临时仓。
 * @param {string} name 名字。
 * @returns {{code: number, out: string}} 退出码与输出。
 */
function addWorktreeViaScript(env, name) {
	try {
		const out = execFileSync('node', [SCRIPT, 'add', name], {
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

test('add：新建工作区 ⇒ 目录 · 分支 · worktree 列表都对', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const name = uniqueName('add-fresh');

		const result = addWorktreeViaScript(env, name);

		assert.strictEqual(result.code, 0, `add 应当成功，实际输出：${result.out}`);
		const target = path.join(env.worktrees, name);
		assert.ok(fs.existsSync(target), '工作区目录应当被建出来');
		assert.ok(
			git(['branch', '--list', `agent/${name}`], env.repo).length > 0,
			`分支 agent/${name} 应当被建出来`,
		);
		assert.ok(
			git(['worktree', 'list', '--porcelain'], env.repo).includes(name),
			'worktree 列表里应当有这个工作区',
		);
	});
});

test('add：再建一次 ⇒ 幂等（不报错、不重建）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const name = uniqueName('add-again');

		const first = addWorktreeViaScript(env, name);
		assert.strictEqual(first.code, 0, `第一次 add 应当成功：${first.out}`);

		const second = addWorktreeViaScript(env, name);

		assert.strictEqual(second.code, 0, `第二次 add 应当幂等：${second.out}`);
		assert.ok(
			second.out.includes('工作区已存在'),
			`第二次应当提示「工作区已存在」，实际输出：${second.out}`,
		);
	});
});

test('add：分支已存在但工作区没了 ⇒ 挂上去（不是新建分支）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const name = uniqueName('add-reattach');

		// 先造出「有分支、没工作区」的残骸（#207 那种现场）。
		git(['branch', `agent/${name}`], env.repo);

		const result = addWorktreeViaScript(env, name);

		assert.strictEqual(result.code, 0, `应当挂上去而不是报错：${result.out}`);
		const target = path.join(env.worktrees, name);
		assert.ok(fs.existsSync(target), '工作区目录应当被补出来');
		assert.ok(
			result.out.includes('已存在'),
			`应当说明「分支已存在 ⇒ 挂上去」，实际输出：${result.out}`,
		);
	});
});

test('add：把主仓的 node_modules 接成 junction（省得每个工作区重装）', () => {
	withTempDir((dir) => {
		const env = makeRepo(dir);
		const name = uniqueName('add-junction');

		// 主仓有依赖目录 ⇒ `linkDependencies` 会接 junction。
		fs.mkdirSync(path.join(env.repo, 'frontend', 'node_modules'), { recursive: true });

		const result = addWorktreeViaScript(env, name);
		assert.strictEqual(result.code, 0, `add 应当成功：${result.out}`);

		const link = path.join(env.worktrees, name, 'frontend', 'node_modules');
		assert.ok(fs.existsSync(link), 'junction 应当被接上');
		assert.ok(
			fs.lstatSync(link).isSymbolicLink(),
			'接的应当是链接（junction）而不是拷贝一份',
		);
	});
});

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
