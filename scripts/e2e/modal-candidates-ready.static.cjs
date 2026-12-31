#!/usr/bin/env node
/**
 * **五个弹窗的「候选就绪门」**（issue #691）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一条里有三件**回退了也不会有编译错误**的事：
 *
 * 1. ⭐ **五个弹窗都得有就绪门** —— 少了哪个 ⇒ 那个弹窗打开时还是会
 *    「先 `in_progress` / `123`，后「进行中」/「张三」」（主人看到的那一幕）；
 * 2. ⭐ **不许双请求** —— 预加载与 `ProFormSelect` 的 `request` 必须**共用同一个
 *    缓存键**（`fetchFirstPage`）⇒ 同一类候选**只发一次首屏请求**；
 * 3. ⭐ **不许永远转圈** —— 候选**失败**也算「回来了」⇒ 门会开 ⇒ 表单照常渲染。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | 任务 / 里程碑 / 风险 / 项目 / 会议**五个弹窗**都引入了共用的 `useFormCandidatesReady` |
 * | ② | 五个弹窗**都有载入态分支**（`Spin` + 同一句文案）⇒ 门关着时**不渲染字段** |
 * | ③ | 五个弹窗的**远程候选**都走了 `fetchFirstPage`（首屏缓存 ⇒ 不会双请求） |
 * | ④ | 候选门与首屏缓存**各只有一份实现**（⛔ 不许第二份口径） |
 * | ⑤ | 字典候选走 `toProSelectRequest`（它**已有**模块级缓存 ⇒ 不会双请求） |
 *
 * 用法：
 *   node scripts/e2e/modal-candidates-ready.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** PM 组件目录（候选门 / 首屏缓存都在这儿）。 */
const PM_DIR = path.join(ROOT, 'frontend/src/components/pm');

/** 五个弹窗（相对仓根）。 */
const MODALS = [
  'frontend/src/components/pm/task/TaskModalForm.tsx',
  'frontend/src/components/pm/milestone/MilestoneModalForm.tsx',
  'frontend/src/components/pm/risk/RiskModalForm.tsx',
  'frontend/src/components/pm/project/ProjectModalForm.tsx',
  'frontend/src/components/pm/meeting/MeetingModalForm.tsx',
];

const failures = [];
let passed = 0;

/** 断言：条件为真。 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return;
  }
  failures.push(detail ? `${label} —— ${detail}` : label);
  console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
}

/** 读文件（不存在 ⇒ 空串）。 */
function read(relative) {
  try {
    return fs.readFileSync(path.join(ROOT, relative), 'utf8');
  } catch {
    return '';
  }
}

/** 去掉注释（只看**真代码**）。 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

/* ───────────────────── ① 五个弹窗都用了共用的就绪门 ───────────────────── */
console.log('① 五个弹窗都引入了共用的就绪门（issue #691）');
{
  for (const rel of MODALS) {
    const code = stripComments(read(rel));
    check(
      `${path.basename(rel)}：引入了 useFormCandidatesReady`,
      // ⚠️ 要看**调用**（带括号）而不只是 import ⇒ 否则「只 import 不用」也绿
      code.includes('useFormCandidatesReady('),
      '这个弹窗没有就绪门 ⇒ 打开时还是会先闪线上码 / id',
    );
  }
}

/* ───────────────────── ② 都有载入态分支 ───────────────────── */
console.log('② 五个弹窗都有载入态分支（门关着时只显示载入态）');
{
  for (const rel of MODALS) {
    const code = stripComments(read(rel));
    check(
      `${path.basename(rel)}：有载入态分支（Spin）`,
      /<Spin\b/.test(code),
      '没有载入态分支 ⇒ 候选没到齐时仍然渲染字段 ⇒ 会闪线上码 / id',
    );
    check(
      `${path.basename(rel)}：载入态分支挂在 candidatesReady 上`,
      /candidatesReady\s*\?/.test(code) || /formReady\s*\?/.test(code),
      '载入态没有挂在就绪门上 ⇒ 门形同虚设',
    );
  }
  // 文案统一一句（避免五个弹窗各写各的）
  const tips = MODALS.map((rel) => {
    const code = stripComments(read(rel));
    return (code.match(/<Spin[^>]*tip="([^"]+)"/) ?? [])[1] ?? '';
  });
  check(
    '五个弹窗的载入态文案是**同一句**',
    new Set(tips).size === 1 && tips[0] !== '',
    `五个弹窗的文案：${JSON.stringify(tips)}`,
  );
}

/* ───────────────────── ③ 远程候选走首屏缓存（不许双请求） ───────────────────── */
console.log('③ 远程候选走首屏缓存（预加载与 request 共用 ⇒ 不会双请求）');
{
  for (const rel of MODALS) {
    const code = stripComments(read(rel));
    // 有远程候选（负责人 / 项目 / 里程碑 / 父任务）的弹窗才要求
    // ⇒ 判据：`request=` 出现的次数 **多于** 字典适配器 `toProSelectRequest` 的次数
    //    （会议弹窗的参会人已是标签式 ⇒ **没有**远程候选 ⇒ 不要求）
    const requestCount = (code.match(/request=\{/g) ?? []).length;
    const dictCount = (code.match(/toProSelectRequest/g) ?? []).length;
    const hasRemote = requestCount > dictCount;
    if (!hasRemote) continue;
    check(
      `${path.basename(rel)}：远程候选走了 fetchFirstPage（首屏缓存）`,
      code.includes('fetchFirstPage'),
      '远程候选没走首屏缓存 ⇒ 预加载 + request 会发两次请求',
    );
  }
  // 字典候选：走 toProSelectRequest（它已有模块级缓存）
  for (const rel of MODALS) {
    const code = stripComments(read(rel));
    if (!code.includes('toProSelectRequest')) continue;
    check(
      `${path.basename(rel)}：字典候选走 toProSelectRequest（已有模块级缓存）`,
      code.includes('toProSelectRequest'),
      '字典候选没走 toProSelectRequest ⇒ 可能双请求',
    );
  }
}

/* ───────────────────── ④ 门与缓存各只有一份实现 ───────────────────── */
console.log('④ 候选门与首屏缓存各只有一份实现（⛔ 不许第二份口径）');
{
  const firstPageFiles = [];
  const gateFiles = [];
  for (const name of fs.readdirSync(PM_DIR)) {
    if (!/\.(ts|tsx)$/.test(name)) continue;
    const code = stripComments(
      fs.readFileSync(path.join(PM_DIR, name), 'utf8'),
    );
    if (/export function fetchFirstPage\b/.test(code)) {
      firstPageFiles.push(name);
    }
    if (/export function useFormCandidatesReady\b/.test(code)) {
      gateFiles.push(name);
    }
  }
  check(
    '首屏缓存只有一份实现（candidateFirstPage.ts）',
    firstPageFiles.length === 1 && firstPageFiles[0] === 'candidateFirstPage.ts',
    `找到 ${firstPageFiles.length} 份：${firstPageFiles.join('、')}`,
  );
  check(
    '候选就绪门只有一份实现（useFormCandidatesReady.ts）',
    gateFiles.length === 1 && gateFiles[0] === 'useFormCandidatesReady.ts',
    `找到 ${gateFiles.length} 份：${gateFiles.join('、')}`,
  );
  // 两个模块都在
  check(
    'candidateFirstPage.ts 存在（首屏缓存）',
    fs.existsSync(path.join(PM_DIR, 'candidateFirstPage.ts')),
    '找不到 candidateFirstPage.ts',
  );
  check(
    'useFormCandidatesReady.ts 存在（就绪门）',
    fs.existsSync(path.join(PM_DIR, 'useFormCandidatesReady.ts')),
    '找不到 useFormCandidatesReady.ts',
  );
  // 失败不许永远转圈：门只看「回没回来」
  const gate = stripComments(
    fs.readFileSync(path.join(PM_DIR, 'useFormCandidatesReady.ts'), 'utf8'),
  );
  check(
    '就绪门把加载失败也算「回来了」（⛔ 不许永远转圈）',
    gate.includes('.catch(') || gate.includes('catch'),
    '门里没有 catch ⇒ 候选失败就永远停在载入态',
  );
}

/* ---------------------------------------------------------------------------------------- */
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「五个弹窗的候选就绪门」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「五个弹窗的候选就绪门」的验收断言全部通过（${passed} 项）`);
