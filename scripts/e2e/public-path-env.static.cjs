#!/usr/bin/env node
/**
 * **子路径部署（`PUBLIC_PATH`）**的验收断言 —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器、不构建）。
 *
 * ## 为什么要有它（issue #589）
 *
 * 人 2026-12-24 报的错：产物部署到 nginx 的**子路径**（当时是 `/web2/`）下时
 * JS / CSS 加载失败 ⇒ 报「MIME type ('text/html') is not executable」。
 *
 * ⇒ 根因有两条，**回退了都不会有编译错误** ⇒ 只能靠断言钉：
 *
 * 1. `config.ts` 里 `PUBLIC_PATH` **写死 `'/'`** ⇒ 产物里所有 chunk 都引用**根路径**
 *    ⇒ nginx 在根路径找不到文件 ⇒ 回退到 SPA 的 `index.html`（`text/html`）；
 * 2. `headScripts` 用 Node 的 `path.join` 拼 ⇒ 在 **Windows** 上拼出
 *    `\scripts\loading.js` ⇒ 产物 `index.html` 里实测是 `<script async src="\scripts\loading.js">`
 *    ⇒ **反斜杠路径本身就是错的**（浏览器按 URL 解析）。
 *
 * ## 它钉住什么
 *
 * ① `PUBLIC_PATH` **从环境变量读**（不传就是 `'/'` ⇒ **根路径 / Docker 部署不变**）；
 * ② **规范化**：输出**一定以 `/` 开头、以 `/` 结尾**（⇒ 拼字符串不会漏斜杠）；
 * ③ umi 的 **`base` 与 `publicPath` 同一个值**（⇒ 子路径下路由 basename 匹配）
 *    ⇒ 且**来自同一处**（不许各写各的）；
 * ④ `headScripts` **手动拼 URL**，**不许**再用 `path.join`（⇒ 产物里不许有反斜杠）。
 *
 * ⚠️ **行为口径由单测钉**（`frontend/src/utils/publicPath.test.ts` ⇒ 各种写法的等价关系）；
 *    本脚本只钉**结构**（回退了不会有编译错误的那几条）。
 *
 * 用法：
 *   node scripts/e2e/public-path-env.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  config: 'frontend/config/config.ts',
  helper: 'frontend/src/utils/publicPath.ts',
};

/** 断言失败列表。 */
const failures = [];
let passed = 0;

/**
 * 记一条断言的结果。
 *
 * @param {string} label 断言的名字。
 * @param {boolean} ok 是否通过。
 * @param {string} [detail] 失败时的说明。
 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return;
  }
  failures.push(detail ? `${label} —— ${detail}` : label);
  console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
}

/**
 * 读文件（不存在 ⇒ 空串）。
 *
 * @param {string} relative 相对仓根的路径。
 */
function read(relative) {
  try {
    return fs.readFileSync(path.join(ROOT, relative), 'utf8');
  } catch {
    return '';
  }
}

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释（比如「不许用 `path.join`」）
 *    ⇒ 直接 `includes` 会把**注释里的字**当成代码 ⇒ 断言会一直绿 ⇒ 守卫失效。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const config = stripComments(read(FILES.config));
const helper = stripComments(read(FILES.helper));

// ───────────────── ① PUBLIC_PATH 从环境变量读（默认仍是根路径） ─────────────────
console.log('① PUBLIC_PATH：从环境变量读（默认 `/` ⇒ 根路径部署不变）');
{
  check(
    'config.ts：PUBLIC_PATH **从 `process.env.PUBLIC_PATH` 读**',
    /process\.env\.PUBLIC_PATH/.test(config),
    '没有读 `process.env.PUBLIC_PATH` ⇒ 换路径还得改代码',
  );
  check(
    'config.ts：PUBLIC_PATH **经过规范化**（不是直接拿环境变量的原始值）',
    /const PUBLIC_PATH[^=]*=\s*normalizePublicPath\(/.test(config),
    'PUBLIC_PATH 没有过规范化 ⇒ `/web2` 与 `/web2/` 会产出两种不同的产物',
  );
  check(
    'config.ts：⛔ **不再写死** `const PUBLIC_PATH: string = \'/\'`',
    !/const PUBLIC_PATH\s*:\s*string\s*=\s*'\/'/.test(config),
    "PUBLIC_PATH 又被写死成 '/' ⇒ 子路径部署还是坏的",
  );
  check(
    'config.ts：规范化函数来自**同一个模块**（不许在 config 里另写一份）',
    /from\s*'\.\.\/src\/utils\/publicPath'/.test(config),
    'config.ts 没有 import 共享的规范化函数 ⇒ 两处口径会漂移',
  );
}

// ───────────────── ② 规范化口径：首尾都是 `/`，没有反斜杠 ─────────────────
console.log('② 规范化：输出以 `/` 开头、以 `/` 结尾；没有反斜杠');
{
  check(
    'publicPath.ts：⛔ **不许用 `path.join`**（Windows 上拼出反斜杠）',
    !/from\s*'node:path'/.test(helper) && !/path\.join\(/.test(helper),
    '规范化里用了 `path.join` ⇒ Windows 上可能拼出 `\\`',
  );
  check(
    'publicPath.ts：空值 ⇒ 根路径 `/`（默认行为不变）',
    /if\s*\(!raw\)\s*return\s*'\/'/.test(helper),
    '空值没有回退到 `/` ⇒ 不传变量时行为会变',
  );
  check(
    'publicPath.ts：按 `/` 切分并**去掉空段**（`/web2` 与 `web2/` 等价）',
    /split\('\/'\)/.test(helper) && /filter\(/.test(helper),
    '没有过滤空段 ⇒ `/web2` 与 `//web2//` 会产出不同结果',
  );
  check(
    'publicPath.ts：结果**首尾都带 `/`**',
    /return\s*`\/\$\{segments\.join\('\/'\)\}\/`/.test(helper),
    '结果没有首尾 `/` ⇒ 拼 `scripts/loading.js` 时会漏斜杠',
  );
}

// ───────────────── ③ base 与 publicPath 同一个值 ─────────────────
console.log('③ umi 的 `base` 与 `publicPath` **同一个值**（子路径下路由 basename 要匹配）');
{
  check(
    'config.ts：`publicPath: PUBLIC_PATH`',
    /publicPath:\s*PUBLIC_PATH/.test(config),
    'publicPath 不再用 PUBLIC_PATH ⇒ 两者会漂移',
  );
  check(
    'config.ts：`base: PUBLIC_PATH`（**同一个变量** ⇒ 不会漂移）',
    /base:\s*PUBLIC_PATH/.test(config),
    'base 没有跟 publicPath 同步 ⇒ 子路径下刷新 / 跳转会挂',
  );
  check(
    'config.ts：⛔ 没有**另写**一份 base（不许出现字面量的 `/web2` 之类）',
    !/base:\s*['"`]/.test(config),
    'base 被写死了 ⇒ 换路径还得改代码',
  );
}

// ───────────────── ④ headScripts：手动拼 URL，不许反斜杠 ─────────────────
console.log('④ headScripts：手动拼 URL（⛔ 不用 `path.join`）');
{
  check(
    'config.ts：headScripts 的 src 是 **`${PUBLIC_PATH}scripts/loading.js`**',
    /src:\s*`\$\{PUBLIC_PATH\}scripts\/loading\.js`/.test(config),
    'headScripts 的 src 不是这么拼的 ⇒ 要么漏斜杠、要么又是反斜杠',
  );
  check(
    'config.ts：⛔ **不许**再用 `join(PUBLIC_PATH, ...)`',
    !/join\(\s*PUBLIC_PATH/.test(config),
    'headScripts 又用 `path.join` 了 ⇒ Windows 产物里又是 `\\scripts\\loading.js`',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 子路径部署（PUBLIC_PATH）的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 子路径部署（PUBLIC_PATH）的验收断言全部通过（${passed} 项）`);
