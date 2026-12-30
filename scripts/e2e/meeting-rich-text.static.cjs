#!/usr/bin/env node
/**
 * **会议纪要 = 富文本**（issue #675）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一条里有三件**回退了也不会有编译错误**的事：
 *
 * 1. ⛔ **纪要渲染必须走净化组件** —— 纪要现在存的是 **HTML**（用户输入）
 *    ⇒ 直接 `dangerouslySetInnerHTML` 就是 **XSS 漏洞**
 *    ⇒ ⇒ 必须有一处**净化**（DOMPurify）⇒ 且**只有一处**（不许两处各写一遍）。
 * 2. ⛔ **不许出现裸 `dangerouslySetInnerHTML`** —— 除了那个净化组件，
 *    任何地方都不许直接塞 HTML（详情抽屉、列表、弹窗都不许）。
 * 3. ⛔ **不许装 `react-quill`** —— 它与**本仓的 React 19 不兼容**
 *    （`ReactDOM.findDOMNode` 在 React 19 里被移除了 ⇒ 装上去直接抛）
 *    ⇒ ⇒ 只用 `quill`（无 React 绑定）自己写的薄壳。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `SanitizedHtml.tsx` 存在 ⇒ 且**用了 DOMPurify 净化** ⇒ 且**只有它**允许 `dangerouslySetInnerHTML` |
 * | ② | 会议目录里**没有第二处** `dangerouslySetInnerHTML` |
 * | ③ | 富文本编辑器走 **`quill`**（不是 `react-quill`）⇒ `package.json` 里有 `quill` 与 `dompurify`，**没有** `react-quill` |
 * | ④ | 纪要字段（`content`）在弹窗里用**富文本编辑器**，⛔ 不是 `ProFormTextArea` |
 * | ⑤ | 参会人是**标签式自由输入**（`mode="tags"`）⇒ ⛔ 不许再有远程搜索（`listUsers` / `loadAssigneeOptions`） |
 *
 * 用法：
 *   node scripts/e2e/meeting-rich-text.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 会议模块的目录。 */
const MEETING_DIR = path.join(ROOT, 'frontend/src/components/pm/meeting');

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

const modal = stripComments(
  read('frontend/src/components/pm/meeting/MeetingModalForm.tsx'),
);
const drawer = stripComments(
  read('frontend/src/components/pm/meeting/MeetingDetailDrawer.tsx'),
);
const sanitized = stripComments(
  read('frontend/src/components/pm/meeting/SanitizedHtml.tsx'),
);
const editor = stripComments(
  read('frontend/src/components/pm/meeting/RichTextEditor.tsx'),
);
const payload = stripComments(
  read('frontend/src/components/pm/meeting/meetingPayload.ts'),
);
const pkg = read('frontend/package.json');

/* ───────────────────── ① 纪要渲染必须走净化组件 ───────────────────── */
console.log('① ⛔ 纪要渲染必须走净化组件（issue #675）');
{
  check(
    '净化组件存在（SanitizedHtml.tsx）',
    sanitized.length > 0,
    '找不到 SanitizedHtml.tsx ⇒ 纪要没有净化的地方',
  );
  check(
    '净化组件**真的调了 DOMPurify.sanitize**',
    /DOMPurify\.sanitize\(/.test(sanitized),
    '净化组件里没有 DOMPurify.sanitize ⇒ 内容没被净化',
  );
  check(
    '净化组件里**有** dangerouslySetInnerHTML（净化之后才渲染）',
    /dangerouslySetInnerHTML/.test(sanitized),
    '净化组件里没有渲染 HTML ⇒ 纪要显示不出来',
  );
  check(
    '详情抽屉的纪要**走净化组件**（不是自己 dangerouslySetInnerHTML）',
    drawer.includes('SanitizedHtml') &&
      !drawer.includes('dangerouslySetInnerHTML'),
    '详情抽屉要么没用净化组件、要么自己塞了 HTML ⇒ 两处各写一遍 ⇒ 容易漏净化',
  );
}

/* ───────────────────── ② 不许有第二处裸 dangerouslySetInnerHTML ───────────────────── */
console.log('② ⛔ 不许有第二处裸 dangerouslySetInnerHTML');
{
  let extra = 0;
  const offenders = [];
  for (const name of fs.readdirSync(MEETING_DIR)) {
    if (!/\.(ts|tsx)$/.test(name)) continue;
    if (name === 'SanitizedHtml.tsx') continue; // 唯一允许的那一处
    const code = stripComments(
      fs.readFileSync(path.join(MEETING_DIR, name), 'utf8'),
    );
    if (code.includes('dangerouslySetInnerHTML')) {
      extra += 1;
      offenders.push(name);
    }
  }
  check(
    '会议目录里只有净化组件那一处 dangerouslySetInnerHTML',
    extra === 0,
    offenders.length
      ? `这些文件里也有 dangerouslySetInnerHTML：${offenders.join('、')} ⇒ 纪要渲染没有净化`
      : '',
  );
}

/* ───────────────────── ③ 富文本编辑器：quill（不是 react-quill） ───────────────────── */
console.log('③ ⭐ 富文本编辑器走 quill（⛔ 不是 react-quill · 与 React 19 不兼容）');
{
  check(
    'package.json 里有 `quill`',
    /"quill"\s*:/.test(pkg),
    'package.json 里没有 quill ⇒ 富文本编辑器从哪来',
  );
  check(
    'package.json 里有 `dompurify`',
    /"dompurify"\s*:/.test(pkg),
    'package.json 里没有 dompurify ⇒ 净化从哪来',
  );
  check(
    '⛔ package.json 里**没有** `react-quill`（与 React 19 不兼容）',
    !/"react-quill"\s*:/.test(pkg),
    '装了 react-quill ⇒ React 19 下 `ReactDOM.findDOMNode` 会抛',
  );
  check(
    '编辑器组件里 `new Quill(...)`（自己写的薄壳）',
    /new Quill\(/.test(editor),
    '编辑器不是自己写的 Quill 薄壳 ⇒ 大概率用了 react-quill',
  );
  check(
    '编辑器组件里**没有** `react-quill` 的引用',
    !/from 'react-quill'/.test(editor),
    '编辑器引了 react-quill ⇒ React 19 下会崩',
  );
  check(
    '编辑器组件里有工具栏配置（加粗 / 斜体 / 列表 …）',
    /toolbar/.test(editor),
    '编辑器没有工具栏 ⇒ 不是「所见即所得」',
  );
}

/* ───────────────────── ④ 纪要字段用富文本编辑器 ───────────────────── */
console.log('④ 纪要字段用富文本编辑器（⛔ 不是 ProFormTextArea）');
{
  check(
    '弹窗里引了 RichTextEditor',
    modal.includes('RichTextEditor'),
    '弹窗没用富文本编辑器 ⇒ 纪要还是纯文本框',
  );
  check(
    '⛔ 弹窗里**没有** `ProFormTextArea`（纪要不再是纯文本框）',
    !modal.includes('ProFormTextArea'),
    '弹窗里还有 ProFormTextArea ⇒ 纪要还在用纯文本框',
  );
  check(
    '⛔ **没有** `react-quill` 的依赖残留（lock 里也不该有）',
    !/react-quill/.test(pkg),
    'package.json 里还有 react-quill',
  );
}

/* ───────────────────── ⑤ 参会人是标签式自由输入 ───────────────────── */
console.log('⑤ 参会人是标签式自由输入（⛔ 不再绑系统成员）');
{
  check(
    '参会人字段是 `mode="tags"`',
    /name="attendee_names"[\s\S]{0,200}?mode="tags"/.test(modal),
    '参会人不是 tags 模式 ⇒ 还是绑定系统成员的下拉',
  );
  check(
    '⛔ 弹窗里**不再**远程搜参会人（没有 `loadAssigneeOptions` / `listUsers`）',
    !modal.includes('loadAssigneeOptions') && !modal.includes('listUsers'),
    '弹窗还在远程搜参会人 ⇒ 还是绑系统成员',
  );
  check(
    '载荷里参会人是 `{"names": [...]}`',
    /attendees:\s*\{\s*names\s*\}/.test(payload),
    '载荷不是 `{"names": [...]}` ⇒ 与人要的「自由文本标签」不符',
  );
  check(
    '载荷层**兼容老形状**（`user_ids` / `user_names` 仍能解出名字）',
    payload.includes('extractMentionedUserNames') &&
      payload.includes('names'),
    '老数据的参会人解不出名字 ⇒ 列表/详情会显示空白',
  );
}

/* ---------------------------------------------------------------------------------------- */
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「会议纪要富文本 + 参会人标签化」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(
  `✅ 「会议纪要富文本 + 参会人标签化」的验收断言全部通过（${passed} 项）`,
);
