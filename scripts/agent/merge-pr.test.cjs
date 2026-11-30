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
 * 「造一个临时工作区」这件事踩过一个**自我延续**的坑：
 *
 * 1. 临时工作区用的是**固定**分支名（`tmp/agent-worktree-probe`）；
 * 2. 某一跑失败 ⇒ 清理在 `finally` 里、且**清理自己先炸** ⇒ **残骸分支留在共享仓里**；
 * 3. 下一跑 `git worktree add -b tmp/agent-worktree-probe …` ⇒ 「同名分支已存在」；
 * 4. 那个错又被 `finally` 里的 `git worktree remove`（报「not a working tree」）**盖掉**
 *    ⇒ 报出来的错指向**临时目录路径**（本机 TEMP 是 8.3 短路径 `C:\Users\ADMINI~1\…`）
 *    ⇒ 看着像「8.3 短路径让 git 认不出」，其实是**残骸 + 报错被盖**；
 * 5. ⇒ 从此**每跑都红** ⇒ Linux CI 每次都是全新 clone（没残骸）⇒ **CI 一直是绿的**
 *    ⇒ 这条测试在 CI 上**等于没在保护 Windows 上的开发者**。
 *
 * ⇒ 本文件的做法（见下面 `withTempWorktree`）：
 * ① **分支名每次唯一** ⇒ 残骸挡不住下一跑（**这条是真因那条**）；
 * ② **清理不许盖掉 body 的错** ⇒ 出错时先看到真因；
 * ③ **失败也把残骸清干净**（prune + 删分支）⇒ 不再自我延续；
 * ④ **长路径**（`fs.realpathSync.native`）+ **问 git 要它记的路径** ⇒ 路径归一化的保险
 *    （实测 git 自己**能**解析 8.3 短名 ⇒ 这两条是保险，不是那条真因）。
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
 * 可能不是同一个字符串** ⇒ 用 git 记的那条 ⇒ 两边永远对得上。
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
 * ## 为什么这么绕（issue #207）
 *
 * **真因是「残骸 + 报错被盖」**（不是 8.3 短路径）：
 * 旧写法用**固定**分支名 ⇒ 一次失败就把残骸分支留在**共享仓**里
 * ⇒ 下一跑 `git worktree add -b` 报「同名分支已存在」
 * ⇒ 那个错又被 `finally` 里的 `git worktree remove`（报「not a working tree」）**盖掉**
 * ⇒ 报出来的错指向**临时目录路径**（本机 TEMP 是 8.3 短路径）⇒ 看着像路径问题
 * ⇒ 其实失败**自我延续** ⇒ Linux CI（每次全新 clone）一直绿 ⇒ 没人发现。
 *
 * ⇒ 四道做法：
 * ① **分支名每次唯一** ⇒ 残骸挡不住下一跑（**真因那条**）；
 * ② **清理不许盖掉 body 的错** ⇒ 出错时先看到真因；
 * ③ **失败也把残骸清干净**（`worktree prune` + 删分支）⇒ 不再自我延续；
 * ④ **长路径 + 问 git 要路径** ⇒ 路径归一化的保险
 *    （实测 git 自己**能**解析 8.3 短名 ⇒ 这条是保险，不是真因）。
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

test('临时工作区：**分支名每次唯一**（残骸不许挡住下一跑 · #207）', () => {
  // ⚠️ **这条是 issue #207 的真因那条**：旧写法用**固定**分支名
  //    （`tmp/agent-worktree-probe`）⇒ 一次失败留下残骸分支
  //    ⇒ 下一跑 `git worktree add -b` 报「同名分支已存在」
  //    ⇒ 而 `finally` 里的 `git worktree remove` 又报「not a working tree」
  //    ⇒ **盖掉真因** ⇒ 失败**自我延续** ⇒ 这条测试从此一直红。
  // ⇒ 现在分支名每次唯一 ⇒ 残骸挡不住下一跑。
  const names = new Set();
  withTempWorktree('agent-worktree-unique', ({ branch }) => names.add(branch));
  withTempWorktree('agent-worktree-unique', ({ branch }) => names.add(branch));
  assert.strictEqual(names.size, 2, '两次跑的临时分支名必须不同');
});

test('临时工作区：body 失败 ⇒ **报的是 body 的错**，且残骸被清干净', () => {
  // ⚠️ 旧写法把清理放在 `finally` 里 ⇒ 清理一失败就**盖掉真因**
  //    （实测：真因是「同名分支已存在」，报出来的却是「not a working tree」⇒ 查错地方）
  let branch = '';
  assert.throws(
    () =>
      withTempWorktree('agent-worktree-body-error', (info) => {
        branch = info.branch;
        throw new Error('body 里的错');
      }),
    /body 里的错/,
  );
  // 残骸不许留在**共享仓**里 ⇒ 下一跑才不会被挡住
  assert.strictEqual(worktreePathOf(branch), null, '工作区应当已被清理');
  assert.strictEqual(
    run('git', ['branch', '--list', branch], { cwd: REPO_ROOT }),
    '',
    '临时分支应当已被删除',
  );
});

test('临时工作区：**建它时用的那个路径**能删掉它（长路径 ⇒ 两边对齐 · #207）', () => {
  // ⚠️ 本机 TEMP 是 **8.3 短路径**（`C:\Users\ADMINI~1\...`）⇒ git 记的是**长路径**
  //    ⇒ 我们建工作区也用**长路径** ⇒ 两边对齐 ⇒ 建它的路径一定能删掉它。
  //    （实测：git 自己**能**解析 8.3 短名 ⇒ 这条是**保险**，不是那条真因。）
  withTempWorktree('agent-worktree-long-path', ({ longPath }) => {
    tryRun('git', ['worktree', 'remove', '--force', longPath], { cwd: REPO_ROOT });
  });
});

test('临时工作区：**git 自己记的那个路径**也能删掉它（路径归一化的兜底 · #207）', () => {
  // 第二道保险：不管路径被归一化成什么样，**问 git 要它记的路径**就一定认得出来。
  withTempWorktree('agent-worktree-recorded-path', ({ branch }) => {
    const recorded = worktreePathOf(branch);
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
