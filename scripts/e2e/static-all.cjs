/**
 * **static 验收脚本的聚合跑法**（issue #396）—— 一条命令跑完 `scripts/e2e/*.static.cjs`。
 *
 * ## 为什么要有它
 *
 * 以前每个 static 脚本在根 `package.json` 里**单开一条**
 * （`e2e:task-list-toolbar:static` · `e2e:project-list-toolbar:static` · … 共 16 条）
 * ⇒ 命令行越拉越长 ⇒ 加一个守卫就要同时改 `package.json` 与 CI 两处。
 *
 * ⇒ 现在：**一条 `npm run e2e:static`** 跑全部 static 脚本（按文件名排序），
 * 汇总成一份「哪个绿了 / 哪个红了」的清单 ⇒ **加守卫只改一个地方**（放进 `scripts/e2e/`）。
 *
 * ## 它跑哪些
 *
 * `scripts/e2e/` 下**所有** `*.static.cjs`（不含 `*.test.cjs` 与需要真 docker / 真浏览器的脚本）
 * ⇒ 「static」= 只读文件做断言 ⇒ **任何机器都能跑**（不需要 docker / 网络 / 凭据）。
 *
 * ## 用法
 *
 * ```bash
 * npm run e2e:static                 # 跑全部
 * node scripts/e2e/static-all.cjs   # 同上
 * node scripts/e2e/static-all.cjs toolbar   # 只跑文件名里带 toolbar 的
 * ```
 *
 * ## 退出码
 *
 * 全绿 ⇒ 0；**任何一个脚本红 ⇒ 1**（⇒ CI 直接红 ⇒ 不会带着红的守卫合进去）。
 *
 * ⚠️ 子进程的输出**直接继承**本进程（`stdio: 'inherit'`）⇒ 日志原样透出，
 *    不用自己再实现一遍「捕获 + 转发」。
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 可选的关键字过滤（命令行参数）。 */
const filters = process.argv.slice(2);

/** 找出全部 static 脚本（按文件名排序 ⇒ 每次跑的顺序一样）。 */
function findScripts() {
  return fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.static.cjs'))
    .filter((f) => filters.length === 0 || filters.some((k) => f.includes(k)))
    .sort();
}

const scripts = findScripts();

if (scripts.length === 0) {
  console.error(
    `✗ 没找到 static 脚本（关键词：${filters.join(' / ') || '（无）'}）⇒ scripts/e2e/*.static.cjs 都不匹配`,
  );
  process.exit(1);
}

console.log(
  `▶ 跑 ${scripts.length} 个 static 验收脚本（scripts/e2e/*.static.cjs）\n${'='.repeat(60)}`,
);

const results = [];
for (const file of scripts) {
  const full = path.join(__dirname, file);
  console.log(`\n── ${file} ${'─'.repeat(Math.max(0, 50 - file.length))}`);
  const started = process.hrtime.bigint();
  const proc = spawnSync(process.execPath, [full], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const ok = proc.status === 0;
  results.push({ file, ok, code: proc.status, ms });
  if (!ok) {
    console.log(`✗ ${file} 退出码 ${proc.status}`);
  }
}

console.log(`\n${'='.repeat(60)}\n汇总：`);
for (const r of results) {
  console.log(
    `  ${r.ok ? '✓' : '✗'} ${r.file.padEnd(38)} ${r.ok ? '' : `退出码 ${r.code} `}${r.ms.toFixed(0)} ms`,
  );
}

const failed = results.filter((r) => !r.ok);
if (failed.length > 0) {
  console.error(`\n✗ ${failed.length}/${results.length} 个 static 脚本失败：${failed.map((r) => r.file).join(' / ')}`);
  process.exit(1);
}
console.log(`\n✓ 全部 ${results.length} 个 static 脚本通过`);
