/**
 * `scripts/agent/merge-pr.cjs` 及其工具的**单元测试**（node:test，零依赖）。
 *
 * ## 为什么要有它
 *
 * ⚠️ 这个脚本已经**连续三棒**（#38 / #39 / #41）在「合并成功之后」崩掉：
 * `execFileSync` 在 `stdio: 'inherit'` 时返回 **null** ⇒ 旧的 `.trim()` 直接炸
 * ⇒ 合并成功了，但「切回 main / 删本地分支 / `fetch --prune`」全没跑
 * ⇒ 每棒都要人手工收尾。
 *
 * ⇒ 这类**收尾脚本的 bug 不会自己暴露**（要等到「真的合并一次」才炸），
 * 所以必须有测试兜住。
 *
 * ## 跑法
 *
 * ```bash
 * node --test scripts/agent/*.test.cjs
 * ```
 *
 * ## ⚠️ Windows 专属的坑（issue #207）
 *
 * 「造一个临时工作区」这件事在 **Windows 上**有个坑：
 * 本机 `TEMP` / `TMP` 环境变量是 **8.3 短路径**（`C:\Users\ADMINI~1\AppData\Local\Temp`）
 * ⇒ **git 会把它展开成长路径再记录**（`C:/Users/Administrator/AppData/Local/Temp/...`）
 * ⇒ 我们给的路径和 git 记的路径**不是同一个字符串**
 * ⇒ 拿**短路径**去 `git worktree remove --force` ⇒ git 认不出那个工作区
 * ⇒ `fatal: 'C:\Users\ADMINI~1\...' is not a working tree`。
 *
 * ⚠️ **Linux CI 一直是绿的** ⇒ 这条测试在 CI 上**等于没在保护 Windows 上的开发者**。
 *
 * ⇒ 本文件用**两道保险**（见下面 `withTempWorktree`）：
 * ① **长路径**（`fs.realpathSync.native`）⇒ 8.3 短名还原成长路径；
 * ② **问 git 要路径**（`git worktree list --porcelain`）⇒ 删的时候用 git **自己记的**那条。
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { run, tryRun, branchCheckedOutInWorktree } = require('./lib/exec.cjs');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

/**
 * 只留**代码**（去掉注释）—— 注释里会提到被禁用的写法（解释「为什么不用」），
 * 静态断言不能被注释里的字样骗过。
 */
function codeOnly(source) {
  return source
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/(^|\s)\/\/.*$/, '$1'))
    .join('\n');
}

/**
 * 问 git：某个分支被签出在**哪个路径**（**git 自己记的那个**）。
 *
 * ⚠️ **为什么要问 git，而不是自己算**（issue #207）：
 * git 会把路径**归一化之后**再记录（Windows 上 8.3 短路径 `C:\Users\ADMINI~1\...`
 * 会被展开成长路径 `C:/Users/Administrator/...`）⇒ **我们给的路径和 git 记的路径
 * 可能不是同一个字符串** ⇒ 拿错的那个去 `git worktree remove` ⇒ git 认不出。
 *
 * @param {string} branch 分支名（不带 `refs/heads/`）。
 * @returns {string|null} git 记下的路径；这个分支没被工作区签出 ⇒ null。
 */
function worktreePathOf(branch) {
  const out = run('git', ['worktree', 'list', '--porcelain'], { cwd: REPO_ROOT });
  let current = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length).trim(), branch: '' };
      continue;
    }
    if (line.startsWith('branch ') && current) {
      current.branch = line.slice('branch '.length).trim().replace('refs/heads/', '');
      if (current.branch === branch) {
        return current.path;
      }
    }
  }
  return null;
}

/**
 * 造一个临时工作区（git worktree），跑 `body`，**然后一定删干净**。
 *
 * ## 为什么这么绕（issue #207 的真因）
 *
 * 本机 `TEMP` / `TMP` 是 **8.3 短路径**（`C:\Users\ADMINI~1\AppData\Local\Temp`）
 * ⇒ **git 会把它展开成长路径再记录** ⇒ 之后拿短路径去 `git worktree remove`
 * ⇒ `fatal: '...' is not a working tree` ⇒ 用例假失败（Linux CI 一直是绿的 ⇒
 * 这条测试在 CI 上等于没在保护 Windows 上的开发者）。
 *
 * ⇒ 两道保险：
 * ① **长路径**：`fs.realpathSync.native` 在 Windows 上走 `GetFinalPathNameByHandle`
 *    ⇒ 能把 8.3 短名还原成长路径（POSIX 上就是普通 realpath ⇒ 行为一致）；
 * ② **问 git 要路径**：删的时候用 `git worktree list --porcelain` 里 git **自己记的**那条
 *    ⇒ 万一还有别的归一化差异（符号链接 / junction），也不会认错工作区。
 *
 * ## 顺带解决的两个小毛病
 *
 * - **分支名唯一** ⇒ 上次跑失败留下的残骸（`tmp/xxx` 分支）不会让这次直接挂掉
 *   （`git worktree add -b` 遇到同名分支会报 `a branch named ... already exists`）；
 * - **失败也不留垃圾** ⇒ 清理失败时 `prune` 一下 + 删分支 ⇒ 不把残骸留在**共享仓**里
 *   （别的 agent 也看得见这个仓）。
 *
 * @param {string} prefix 分支名前缀（后面会补唯一后缀）。
 * @param {(info: {branch: string, longPath: string, recorded: string}) => void} body
 *   在工作区**存在期间**跑的代码；`longPath` = 我们建它用的路径，
 *   `recorded` = **git 自己记的**那个路径。
 */
function withTempWorktree(prefix, body) {
  // ⚠️ **每次都独一无二** ⇒ 上次跑失败的残骸不会让这次直接挂掉
  const suffix = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const branch = `tmp/${prefix}-${suffix}`;
  const created = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wt-'));
  // ① **长路径**（Windows 上 8.3 短名 ⇒ git 记的是长路径 ⇒ 两边对齐）
  const longPath = fs.realpathSync.native(created);
  let added = false;
  let bodyError = null;
  try {
    run('git', ['worktree', 'add', '-b', branch, longPath, 'HEAD'], { cwd: REPO_ROOT });
    added = true;
    body({ branch, longPath, recorded: worktreePathOf(branch) ?? longPath });
  } catch (error) {
    bodyError = error;
  }

  // 清理：⚠️ **不许掩盖 body 的错误**，但**不许把工作区/分支留在共享仓里**
  let cleanupError = null;
  let removeFailed = false;
  const attempt = (fn) => {
    try {
      fn();
    } catch (error) {
      cleanupError = cleanupError ?? error;
    }
  };
  attempt(() => {
    if (!added) return;
    // ② **用 git 自己记下的路径**去删（兜住一切路径归一化差异）
    const recorded = worktreePathOf(branch);
    if (!recorded) return; // body 里已经删掉了 ⇒ 没事
    tryRun('git', ['worktree', 'remove', '--force', recorded], { cwd: REPO_ROOT });
  });
  if (cleanupError) removeFailed = true;
  attempt(() => fs.rmSync(created, { recursive: true, force: true }));
  attempt(() => {
    if (!added) return;
    if (removeFailed) {
      // remove 失败 ⇒ 注册信息成了「可剪枝」的 ⇒ prune 一下，branch 才删得掉
      tryRun('git', ['worktree', 'prune'], { cwd: REPO_ROOT });
    }
    tryRun('git', ['branch', '-D', branch], { cwd: REPO_ROOT });
  });

  if (bodyError) throw bodyError;
  if (cleanupError) throw cleanupError;
}

test('run：pipe 模式拿得到输出（去首尾空白）', () => {
  const out = run('node', ['-e', 'console.log("  hello  ")'], { cwd: REPO_ROOT });
  assert.strictEqual(out, 'hello');
});

test('run：**inherit 模式返回空串而不是崩**（旧 bug：execFileSync 在 inherit 下返回 null）', () => {
  const out = run('node', ['-e', 'console.log("hi")'], { cwd: REPO_ROOT, inherit: true });
  assert.strictEqual(out, '');
});

test('tryRun：命令失败 ⇒ 抛错，且错误信息里有命令名', () => {
  assert.throws(
    () => tryRun('node', ['-e', 'process.exit(3)'], { cwd: REPO_ROOT }),
    (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /node/);
      return true;
    },
  );
});

test('tryRun：命令失败 ⇒ 错误信息里有 stderr（不是空）', () => {
  assert.throws(
    () => tryRun('node', ['-e', 'console.error("boom"); process.exit(1)'], { cwd: REPO_ROOT }),
    (error) => {
      assert.match(error.message, /boom/);
      return true;
    },
  );
});

test('branchCheckedOutInWorktree：被工作区签出的分支 ⇒ true', () => {
  // ⚠️ **不能假设「当前分支被签出」**：CI 的 pull_request 事件是**游离 HEAD**（合并提交）
  //    ⇒ `git worktree list` 里那条没有 branch 行 ⇒ 断言会假失败。
  //    ⇒ 自己造一个临时工作区来验。
  withTempWorktree('agent-worktree-probe', ({ branch }) => {
    assert.strictEqual(branchCheckedOutInWorktree(branch, REPO_ROOT), true);
  });
});

test('branchCheckedOutInWorktree：不存在的分支 ⇒ false', () => {
  assert.strictEqual(
    branchCheckedOutInWorktree('definitely-not-a-branch-xyz', REPO_ROOT),
    false,
  );
});

test('临时工作区：**建它时用的那个路径**能删掉它（8.3 短路径 ⇒ git 认不出 · #207）', () => {
  // ⚠️ **这条是 issue #207 的正例**：以前临时目录用的是 `os.tmpdir()` 的**短路径**
  //    （本机 TEMP = `C:\Users\ADMINI~1\...`）⇒ git 记的是**长路径**
  //    ⇒ 拿短路径去 remove ⇒ `fatal: '...' is not a working tree` ⇒ 用例假失败。
  //    ⇒ 现在建工作区用**长路径** ⇒ 建它的路径和 git 认的路径是同一个 ⇒ 必须能删掉。
  withTempWorktree('agent-worktree-long-path', ({ longPath }) => {
    tryRun('git', ['worktree', 'remove', '--force', longPath], { cwd: REPO_ROOT });
  });
});

test('临时工作区：**git 自己记的那个路径**也能删掉它（路径归一化的兜底 · #207）', () => {
  // 第二道保险：不管路径被归一化成什么样，**问 git 要它记的路径**就一定认得出来。
  withTempWorktree('agent-worktree-recorded-path', ({ recorded }) => {
    assert.ok(recorded, 'git worktree list 里应当有这条工作区');
    tryRun('git', ['worktree', 'remove', '--force', recorded], { cwd: REPO_ROOT });
  });
});

test('merge-pr.cjs：**不带 `--delete-branch`**（它会连带删掉工作区的文件）', () => {
  const source = codeOnly(fs.readFileSync(path.join(__dirname, 'merge-pr.cjs'), 'utf8'));
  assert.ok(
    !source.includes('--delete-branch'),
    'merge-pr.cjs 的代码里出现了 --delete-branch ⇒ 合并时会把 agent 工作区的文件删掉',
  );
});

test('merge-pr.cjs：删本地分支**前**先问「有没有被工作区签出」', () => {
  const source = fs.readFileSync(path.join(__dirname, 'merge-pr.cjs'), 'utf8');
  assert.ok(source.includes('branchCheckedOutInWorktree'));
  const guardAt = source.indexOf('branchCheckedOutInWorktree(branch');
  const deleteAt = source.indexOf("['branch', '-D', branch]");
  assert.ok(guardAt > -1 && deleteAt > -1, '没找到分支删除的代码');
  assert.ok(guardAt < deleteAt, '必须**先**检查工作区占用，再删本地分支');
});

test('merge-pr.cjs：输出走 lib/exec.cjs（null 兜底在那里）', () => {
  const source = codeOnly(fs.readFileSync(path.join(__dirname, 'merge-pr.cjs'), 'utf8'));
  assert.ok(source.includes("require('./lib/exec.cjs')"));
  assert.ok(
    !/execFileSync/.test(source),
    'merge-pr.cjs 不该自己调 execFileSync（统一走 lib/exec.cjs）',
  );
});

test('worktree.cjs：同样不踩「inherit ⇒ null」的坑', () => {
  const source = codeOnly(fs.readFileSync(path.join(__dirname, 'worktree.cjs'), 'utf8'));
  assert.ok(
    /\(\w+\s*\?\?\s*''\)\.trim\(\)/.test(source),
    'worktree.cjs 里 execFileSync 的返回值没有兜 null ⇒ inherit 模式下会崩',
  );
});
