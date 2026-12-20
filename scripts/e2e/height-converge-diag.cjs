/**
 * 「内容区可用高度」的**收敛诊断** —— **本地可复跑**（issue #459）。
 *
 * ## 为什么要有它
 *
 * 「内容区自己滚了多少」那条断言在 Linux CI 上时绿时红（红的值恒为 **6**）
 * ⇒ 实测查明 **6px 是收敛后的稳定态**（不是瞬态）
 * ⇒ 根因 = `useContentHeight` 把「可用高度」**冻结在挂载那一刻**算出来的值上。
 *
 * ⇒ 「在 Linux 上到底收敛到 0 还是 6」这件事**只能在真实浏览器里量**
 *   ⇒ ⇒ 必须有一条**任何机器都能自己复跑**的命令 ⇒ ⇒ 这个脚本就是它。
 *
 * ## 用法
 *
 * ```bash
 * # ① 先 build（e2e 打的是生产构建产物）
 * cd frontend && npm run build && cd ..
 *
 * # ② 跑诊断（Windows / Linux / macOS 都行）
 * node scripts/e2e/height-converge-diag.cjs
 * ```
 *
 * ⚠️ **浏览器路径**：CI 与本机的 playwright 浏览器装在别处时 ⇒ 先设
 *   `PLAYWRIGHT_BROWSERS_PATH`（例：`export PLAYWRIGHT_BROWSERS_PATH=D:/pw-browsers`）。
 *
 * ## 输出
 *
 * ```
 * #459 收敛序列(时刻ms:溢出px/头部高/视图容器内联高): 0:0/108.55/564px,100:0/108.55/564px,…
 * #459 收敛结果: 稳定后溢出 = 0 px · 视图容器内联高 = 564px
 * ```
 *
 * ⇒ **稳定后溢出 = 0** ⇒ 收敛到了「装得下」那个不动点 ⇒ 修好了。
 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 前端目录（playwright 的配置与产物都在这儿）。 */
const FRONTEND = path.join(ROOT, 'frontend');

/**
 * 跑那条诊断 spec。
 *
 * ⚠️ **只输出、不断言数值**（只有一处前置条件 `toBeVisible()`）⇒ 退出码**不代表**「修好了没有」
 *   ⇒ ⇒ 真正的判据是日志里那行 `#459 收敛结果: 稳定后溢出 = N px`。
 */
function main() {
  console.log('▶ 跑收敛诊断（frontend/e2e/height-converge-diag.spec.ts）……');
  const result = spawnSync(
    'npx',
    [
      'playwright',
      'test',
      'e2e/height-converge-diag.spec.ts',
      '--reporter=line',
    ],
    {
      cwd: FRONTEND,
      stdio: 'inherit',
      shell: true,
      env: { ...process.env },
    },
  );
  if (result.error) {
    console.error(`✖ 诊断跑不起来：${result.error.message}`);
    process.exit(1);
  }
  console.log(
    '▶ 看上面那行 `#459 收敛结果: 稳定后溢出 = N px` ⇒ 0 = 收敛到「装得下」那个不动点。',
  );
  process.exit(result.status ?? 1);
}

main();
