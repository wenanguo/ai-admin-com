/**
 * 结构断言查询工具的**验收脚本**（issue #350）—— `node:test`（零依赖 / 不联网）。
 *
 * ## 为什么要有它
 *
 * `scripts/e2e/structure-refs.cjs` 本身是**只读查询工具**（不是守卫）
 * ⇒ 「它是不是真的按 issue #350 的口径工作」必须有**机器可查**的证据
 * ⇒ 否则它自己也只是「靠人记得跑、跑完靠人觉得对」。
 *
 * 钉住 issue #350 的**七条验收标准**里**可自动化**的那些：
 *
 * | # | 验收标准 | 本脚本怎么验 |
 * | - | -------- | ------------ |
 * | ① | `query-button` 能列出那十几处断言（**含文件与行号**） | 断言命中数 ≥ 12 且输出格式是「文件 + 行号 + 内容」 |
 * | ② | `ProCard` 能列出断言白底的那些文件 | 断言命中 `task-page-title.static.cjs` · `task-tab-layout.spec.ts` |
 * | ③ | `开始日期` 能列出按该 label 定位的断言 | 断言命中 `modalFormLayout.test.tsx` · `modal-form-layout.static.cjs`；`计划起止` 命中 `pm-project.spec.ts` · `pm-milestone.spec.ts`（issue #622 #626） |
 * | ④ | **无参数**打印用法 + 常用关键词清单，**退出码 0** | 真跑一次子进程 ⇒ 断退出码与输出 |
 * | ⑤ | **只读** ⇒ 跑完 `git status` 干净 | 跑前跑后各取一次 `git status --porcelain` ⇒ 必须一致 |
 * | ⑥ | 两个 README **都**写上「改结构前先跑它」 | 断两个文件里都有那句话与命令 |
 *
 * ⚠️ **不碰任何既有守卫 / e2e / 业务代码**（只读它们）。
 *
 * 用法：
 *   node --test scripts/e2e/structure-refs.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'e2e', 'structure-refs.cjs');

/**
 * 跑一次查询工具（**子进程** ⇒ 顺带验退出码）。
 *
 * @param {string[]} args 参数。
 * @returns {{ status: number, stdout: string, stderr: string }} 结果。
 */
function runCli(args) {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/**
 * 在**模块内**调一次查询（不落子进程 ⇒ 快）。
 *
 * @param {string[]} keywords 关键词。
 * @returns {{ files: number, hits: number, output: string }} 命中数 + 打印内容。
 */
function runSearch(keywords) {
  const mod = require(SCRIPT);
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    const result = mod.search(keywords);
    return { ...result, output: lines.join('\n') };
  } finally {
    console.log = original;
  }
}

/** 仓库当前的工作区状态（`git status --porcelain` 的输出）。 */
function gitStatus() {
  const res = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  return res.stdout ?? '';
}

// ───────────────────── ① query-button：能列出那十几处断言 ─────────────────────
test('① query-button：列出全部断言，且每条都带文件与行号', () => {
  const { files, hits, output } = runSearch(['query-button']);

  // issue #350 写的是「12 处」⇒ 实测已经涨到 16 处（后来又补了断言）
  assert.ok(files >= 12, `命中的文件数 ${files} < 12（issue #350 记的是 12 处）`);
  assert.ok(hits >= 12, `命中的处数 ${hits} < 12（issue #350 记的是 12 处）`);

  // 输出格式：**文件**（单独一行）⇒ **行号 + 内容**（缩进一行）
  const fileHeader = /^[\w./-]+\.(cjs|ts|tsx)$/m;
  const hitLine = /^\s+(\d+):\s+\S/m;
  assert.match(output, fileHeader, '输出里没有「文件路径」这一行');
  assert.match(output, hitLine, '输出里没有「行号: 内容」这一行');

  // 三类文件都要能被扫到（守卫 / 浏览器 e2e / 组件测试）
  for (const group of ['── 守卫 ──', '── 浏览器 e2e ──', '── 组件测试 ──']) {
    assert.ok(output.includes(group), `输出里没有「${group}」这一组`);
  }

  // 历史案例 3：守卫 + e2e + 组件测试里各有一处「查询按钮不许回来」的断言
  assert.ok(output.includes('scripts/e2e/task-list-toolbar.static.cjs'), '漏了任务列表的守卫');
  assert.ok(output.includes('frontend/e2e/pm-task.spec.ts'), '漏了任务页的 e2e');
  assert.ok(output.includes('TaskListView.test.tsx'), '漏了任务列表的组件测试');
});

// ───────────────────── ② ProCard：能列出断言白底的那些文件 ─────────────────────
test('② ProCard：列出断言白底的那些文件（历史案例 2）', () => {
  const { files, output } = runSearch(['ProCard']);

  assert.ok(files >= 4, `命中的文件数 ${files} 太少`);
  // #277 / #336 的白底断言就在这几个文件里
  assert.ok(
    output.includes('scripts/e2e/task-page-title.static.cjs'),
    '漏了「任务页标题 + 白底」那个守卫',
  );
  assert.ok(
    output.includes('frontend/e2e/task-tab-layout.spec.ts'),
    '漏了「详情页页签不套白卡」那个 e2e（历史案例 2 就是它漏改）',
  );
  assert.ok(
    output.includes('frontend/e2e/task-workspace.spec.ts'),
    '漏了「看板/甘特的白底卡片」那个 e2e',
  );
});

// ───────────────────── ③ 开始日期：能列出按该 label 定位的断言 ─────────────────────
test('③ 开始日期：列出按该 label 定位的断言（历史案例 1）', () => {
  const { files, output } = runSearch(['开始日期']);

  assert.ok(files >= 2, `命中的文件数 ${files} 太少`);
  assert.ok(
    output.includes('frontend/src/components/pm/modalFormLayout.test.tsx'),
    '漏了弹窗表单布局的组件测试（label 就在那儿改的）',
  );
  // ⚠️ issue #622 / #626：里程碑与项目的日期都合成「计划起止」范围框
  //    ⇒ 两个 e2e 都不再按「开始日期」label 定位（改按「计划起止」⇒ 见下一条用例）
  //    ⇒ 「开始日期」只剩组件测试 / 守卫里的「不再有」断言
  assert.ok(
    output.includes('scripts/e2e/modal-form-layout.static.cjs'),
    '漏了弹窗布局的守卫（「开始日期」不许回来的断言在 ③ 里）',
  );
});

// ───────────── ③b 计划起止：里程碑的范围框（issue #622 之后的新定位） ─────────────
test('③b 计划起止：列出按该 label 定位的断言（issue #622）', () => {
  const { files, output } = runSearch(['计划起止']);

  assert.ok(files >= 2, `命中的文件数 ${files} 太少`);
  assert.ok(
    output.includes('frontend/e2e/pm-milestone.spec.ts'),
    '漏了里程碑的 e2e（按「计划起止」label 选范围日期）',
  );
  assert.ok(
    output.includes('frontend/e2e/pm-project.spec.ts'),
    '漏了项目的 e2e（按「计划起止」label 选范围日期，issue #626）',
  );
  assert.ok(
    output.includes('scripts/e2e/modal-form-layout.static.cjs'),
    '漏了弹窗的守卫（范围框的断言在 ⑨ / ⑩ 里）',
  );
});

// ───────────────────── ④ 无参数：打印用法 + 关键词清单，退出码 0 ─────────────────────
test('④ 无参数：打印用法 + 常用关键词清单，退出码 0（不是错误）', () => {
  const { status, stdout } = runCli([]);

  assert.strictEqual(status, 0, `无参数时的退出码是 ${status}（应该是 0）`);
  assert.ok(stdout.includes('用法：'), '没有打印用法');
  assert.ok(stdout.includes('node scripts/e2e/structure-refs.cjs'), '用法里没有命令行本身');

  // 内置常用关键词清单 ⇒ 每个都要在输出里
  const mod = require(SCRIPT);
  assert.ok(mod.COMMON_KEYWORDS.length >= 10, '内置常用关键词太少了');
  for (const kw of mod.COMMON_KEYWORDS) {
    assert.ok(stdout.includes(kw), `常用关键词清单里少了「${kw}」`);
  }
});

// ───────────────────── ⑤ 只读：跑完工作区不变 ─────────────────────
test('⑤ 只读：跑完 git status 不变（不写任何文件）', () => {
  const before = gitStatus();
  runCli(['query-button']);
  runCli(['ProCard', '开始日期']);
  const after = gitStatus();

  assert.strictEqual(after, before, '查询工具改了工作区里的文件 ⇒ 它必须是只读的');
});

// ───────────────────── ⑥ 两个 README 都写上「改结构前先跑它」 ─────────────────────
test('⑥ scripts/e2e/README.md 与 docs/pm/README.md 都写上「改结构前先跑它」', () => {
  const e2eReadme = fs.readFileSync(path.join(ROOT, 'scripts', 'e2e', 'README.md'), 'utf8');
  const pmReadme = fs.readFileSync(path.join(ROOT, 'docs', 'pm', 'README.md'), 'utf8');

  for (const [name, text] of [
    ['scripts/e2e/README.md', e2eReadme],
    ['docs/pm/README.md', pmReadme],
  ]) {
    assert.ok(
      text.includes('structure-refs.cjs'),
      `${name} 里没有提到 structure-refs.cjs（等于没写「改结构前先跑它」）`,
    );
    assert.ok(
      text.includes('改结构前先跑'),
      `${name} 里没有「改结构前先跑」这句话`,
    );
  }
});

// ───────────────────── ⑦ 多个关键词 = 并集；查不到也退出 0 ─────────────────────
test('⑦ 多个关键词 = 并集；查不到也退出 0', () => {
  const one = runSearch(['query-button']);
  const two = runSearch(['query-button', 'ProCard']);
  assert.ok(two.files > one.files, '两个关键词的结果没有变大（并集没生效）');

  const none = runCli(['zzz-不存在的关键词-zzz']);
  assert.strictEqual(none.status, 0, '查不到时的退出码不是 0（查询工具不是守卫 ⇒ 查不到不是失败）');
  assert.ok(none.stdout.includes('共 0 个文件 / 0 处'), '查不到时没有给出汇总');
});
