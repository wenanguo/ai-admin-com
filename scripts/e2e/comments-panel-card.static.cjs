#!/usr/bin/env node
/**
 * **评论区改版（卡片式 + 嵌套回复）**的验收断言 —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * issue #564 的几条验收标准**回退了也不会有编译错误**：
 *
 * 1. ⛔ **不许留假占位**（点赞 / 角色标签 / 附件卡片 / 「AI 总结」卡片）
 *    —— 这些后端**都没有**（点赞表、附件接口、`/pm/comment/ai-summarize` 都不存在）
 *    ⇒ ⇒ 前端留一个按钮/数字/卡片就是**骗人的**⇒ ⇒ 只能靠断言钉；
 * 2. ⛔ **@ 的人不许退回灰色 `Tag`** —— 旧口径用的是 antd `Tag`
 *    ⇒ ⇒ 现在必须是**蓝色行内**（⇒ ⇒ 组件文件里不许再 import `Tag`）；
 * 3. ⭐ **回复必须真的带 `parent_id`** —— 后端 `ModulePmCommentCreateSchema`
 *    **已有**这个字段 ⇒ ⇒ 前端得**传**它 ⇒ ⇒ 不传就永远是根评论；
 * 4. ⛔ **既有 testid 一个都不许少** —— 既有 e2e（`frontend/e2e/pm-task-comments.spec.ts`）
 *    靠 `task-*` 前缀的 testid 定位 ⇒ ⇒ 少一个 ⇒ 既有 e2e 直接红。
 *
 * ## 断言的都是**事实存在 / 不存在**（不查代码风格、不扫业务逻辑）
 *
 * 用法：
 *   node scripts/e2e/comments-panel-card.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 评论面板的目录（改动都在这儿 ⇒ 扫目录而不是单个文件） */
const COMMENT_DIR = path.join(ROOT, 'frontend/src/components/pm/comment');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  panel: 'frontend/src/components/pm/comment/CommentsPanel.tsx',
  card: 'frontend/src/components/pm/comment/CommentCard.tsx',
  thread: 'frontend/src/components/pm/comment/commentThread.ts',
  hook: 'frontend/src/components/pm/comment/useCommentPanel.ts',
  editor: 'frontend/src/components/pm/comment/CommentEditor.tsx',
  input: 'frontend/src/components/pm/comment/CommentInput.tsx',
  css: 'frontend/src/components/pm/comment/CommentsPanel.css',
  service: 'frontend/src/services/api/pm/comment.ts',
};

/** 读文件（不存在 ⇒ 空串）。 */
function read(relative) {
  try {
    return fs.readFileSync(path.join(ROOT, relative), 'utf8');
  } catch {
    return '';
  }
}

/** 目录里的全部源文件拼成一个大字符串（扫 testid 用）。 */
function readDir() {
  try {
    return fs
      .readdirSync(COMMENT_DIR)
      .filter((name) => /\.(tsx?|css)$/.test(name))
      .map((name) =>
        fs.readFileSync(path.join(COMMENT_DIR, name), 'utf8'),
      )
      .join('\n');
  } catch {
    return '';
  }
}

const panel = read(FILES.panel);
const card = read(FILES.card);
const thread = read(FILES.thread);
const hook = read(FILES.hook);
const editor = read(FILES.editor);
const input = read(FILES.input);
const css = read(FILES.css);
const service = read(FILES.service);
const dir = readDir();

/** 渲染层的两个文件（⛔ 不许出现假占位 / 灰色 Tag 的就是它们）。 */
const renderSources = `${panel}\n${card}`;

/**
 * **去掉注释**（只看**真代码**）。
 *
 * ⚠️ 面板的文档注释里会提到「`ai_summary` 不显示」这类**说明**
 *    ⇒ ⇒ 那不是占位 ⇒ ⇒ 扫之前先把注释剥掉。
 *
 * @param source 源码
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

/** 剥掉注释后的渲染层代码（扫假占位用）。 */
const renderCode = stripComments(renderSources);

const failures = [];
let passed = 0;

/** 断言：条件为真。 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return;
  }
  failures.push(`${label} —— ${detail}`);
  console.log(`  ✗ ${label}`);
}

/** 断言：条件为假。 */
function checkAbsent(label, ok, detail) {
  check(label, !ok, detail);
}

// ───────────────────────── ① 不许留假占位 ─────────────────────────
console.log('\n① ⛔ 不许留假占位（点赞 / 角色标签 / 附件 / AI 总结）');

/**
 * **假占位的标记**（后端**都没有**这些 ⇒ 前端不许画）。
 *
 * ⚠️ 只扫**渲染层**（面板 + 卡片）⇒ service 里的 `ai_summary` 字段**不算**
 *    （那是后端返回的字段，我们只是**不显示**它）。
 */
const FORBIDDEN_MARKERS = [
  { token: '点赞', why: '后端没有点赞表 / 点赞接口' },
  { token: 'like', why: '后端没有点赞表 / 点赞接口', wordOnly: true },
  { token: 'thumb', why: '后端没有点赞表 / 点赞接口', wordOnly: true },
  { token: '附件', why: '本仓没有附件上传 / 下载接口' },
  { token: 'attachment', why: '本仓没有附件上传 / 下载接口', wordOnly: true },
  { token: 'ai_summary', why: '后端没有 AI 总结接口（#499 B20 交接）' },
  { token: 'aiSummary', why: '后端没有 AI 总结接口（#499 B20 交接）' },
  { token: 'ai-summarize', why: '后端没有 AI 总结接口（#499 B20 交接）' },
  { token: 'AI 总结', why: '后端没有 AI 总结接口（#499 B20 交接）' },
  { token: 'AI总结', why: '后端没有 AI 总结接口（#499 B20 交接）' },
];

for (const marker of FORBIDDEN_MARKERS) {
  const pattern = marker.wordOnly
    ? new RegExp(`\\b${marker.token}\\b`, 'i')
    : new RegExp(marker.token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  checkAbsent(
    `渲染层里没有「${marker.token}」的假占位`,
    pattern.test(renderCode),
    marker.why,
  );
}

/** ⛔ 灰色 `Tag`：@ 的人现在必须是**蓝色行内** ⇒ ⇒ 不许再 import `Tag`。 */
checkAbsent(
  '渲染层没有 import antd 的 `Tag`（@ 的人改成蓝色行内）',
  /import\s*\{[^}]*\bTag\b[^}]*\}\s*from\s*'antd'/.test(renderCode),
  '旧的灰色 Tag 口径又回来了 ⇒ @ 的人又变成灰色标签了',
);

check(
  '@ 的人用**蓝色行内**样式渲染（#1677ff）',
  /#1677ff/.test(renderCode),
  '找不到蓝色的 @ 样式 ⇒ @ 的人不是蓝色行内',
);

// ───────────────────────── ② 回复要真的带 parent_id ─────────────────────────
console.log('\n② ⭐ 回复要真的带 `parent_id`');

check(
  '`CommentCreateParams` 里有 `parent_id`（前端可直接传）',
  /parent_id\?:\s*number\s*\|\s*null/.test(service),
  'comment.ts 的 CommentCreateParams 里没有 parent_id ⇒ 发不出回复',
);

check(
  '发**回复**时 `createComment` 的载荷带上了父评论 id',
  /parent_id:\s*(replyingToId|sentFor)/.test(panel + hook),
  '面板里发回复没传 parent_id ⇒ 后端会把它当根评论',
);

check(
  '发**根评论**时 `parent_id` 显式为 null',
  /parent_id:\s*null/.test(panel + hook),
  '根评论的 parent_id 没显式置 null ⇒ 可能被当成回复',
);

check(
  '面板里有「回复」的交互（`comment-reply` 这个 testid）',
  dir.includes('comment-reply'),
  '面板里没有回复入口 ⇒ 没法发回复',
);

check(
  '组树逻辑在（先排序 ⇒ 再组树 ⇒ 孤儿当根）',
  thread.includes('buildCommentTree') &&
    thread.includes('sortCommentsByTime') &&
    thread.includes('orphan'),
  'commentThread.ts 里没有组树 / 排序 / 孤儿处理 ⇒ 嵌套回复没法显示',
);

// ───────────────────────── ③ 既有 testid 一个都不许少 ─────────────────────────
console.log('\n③ ⛔ 既有 testid 一个都不许少（既有 e2e 靠它们定位）');

/** 既有 testid（issue #470 / #493 的口径 ⇒ **一个字都不许改**）。 */
const REQUIRED_TESTIDS = [
  'comments-panel',
  'comments-panel-embedded',
  'comments-list',
  'comment-item',
  'comment-author',
  'comment-time',
  'comment-content',
  'comment-mention',
  'comment-mentions',
  'comment-delete',
  'comment-send',
  'comment-editor',
  'comment-save',
  'comment-editing-hint',
];

for (const testid of REQUIRED_TESTIDS) {
  check(
    `既有 testid「${testid}」还在`,
    dir.includes(testid),
    `评论目录里找不到「${testid}」⇒ 既有 e2e / 单测会红`,
  );
}

/** ⭐ 新增的 testid（issue #564 的卡片 / 回复）—— 也要在（不然没法验收）。 */
const NEW_TESTIDS = [
  'comment-card',
  'comment-avatar',
  'comment-replies',
  'comment-reply-editor',
  'comment-reply-send',
  // ⭐ issue #584：单输入框（输入框内 @）
  'comment-input',
  'comment-reply-input',
];
for (const testid of NEW_TESTIDS) {
  check(
    `新增 testid「${testid}」在`,
    dir.includes(testid),
    `评论目录里找不到「${testid}」⇒ 卡片 / 回复没法验收`,
  );
}

/* ───────────────── ④ ⛔ 评论卡片里不许再有「编辑」按钮（issue #654） ───────────────── */
console.log('\n③ 之三 ⛔ 评论卡片里不许再有「编辑」按钮（issue #654：留言不能编辑）');
{
  /*
    ⚠️ **只看代码，不看注释** ⇒ 先剥掉注释（注释里会提到「编辑」这两个字）。
    ⚠️ `comment-edit` 要**精确**匹配（`comment-editing-hint` 里也含这四个字母）
       ⇒ 用负向断言（后面不许跟 `ing`）。
  */
  const cardCode = stripComments(card);
  check(
    '评论卡片里**没有**「编辑」按钮（testid `comment-edit` 不许出现）',
    !/comment-edit(?!ing)/.test(cardCode),
    '卡片里又出现了 `comment-edit` ⇒ 留言能编辑了（与人的口径相反）',
  );
  check(
    '评论卡片里**没有**「编辑」这个按钮文案',
    !/^\s*编辑\s*$/m.test(cardCode),
    '卡片里又出现了「编辑」按钮 ⇒ 留言能编辑了（与人的口径相反）',
  );
  check(
    '编辑链路的代码**还留着**（`comment-editing-hint` / `comment-save` 仍在）',
    dir.includes('comment-editing-hint') && dir.includes('comment-save'),
    '编辑链路被顺手清了 ⇒ 超出 issue 的范围（人明确「只删按钮，编辑链路留着」）',
  );
}

// ───────────────────── ③ 之二 · issue #584：单输入框（输入框内 @） ─────────────────────
console.log('\n③ 之二 ⭐ issue #584：评论输入区**只有「一个」输入框**（输入框内 @）');
{
  check(
    'CommentInput：用 antd 的 `Mentions`（输入 @ 触发候选人）',
    /import\s*\{[^}]*\bMentions\b[^}]*\}\s*from\s*'antd'/.test(input) &&
      /<Mentions/.test(input),
    '评论输入框不是 antd `Mentions` ⇒ 输入 @ 选不了人',
  );
  check(
    'CommentEditor：用的是**同一个** `CommentInput`（不再自己写一个 TextArea）',
    /<CommentInput/.test(editor) &&
      !/Input\.TextArea/.test(editor) &&
      !/<Select/.test(editor),
    '评论输入区没复用 `CommentInput` ⇒ 有两套输入框实现',
  );
  check(
    '⛔ CommentEditor：**那个独立的「@ 某人」多选下拉没有了**',
    !/comment-mention-select/.test(editor) && !/<Select/.test(editor),
    '独立的「@ 某人」下拉又回来了 ⇒ 人要的是「一个输入框」',
  );
  check(
    'CommentCard：回复框也复用**同一个** `CommentInput`',
    /<CommentInput/.test(card) && !/Input\.TextArea/.test(card),
    '回复框不是同一个组件 ⇒ 改一处要改两处',
  );
  check(
    'useCommentPanel：@ 的人**按文字里还有没有**过滤（删掉 `@名字` 就不算被 @）',
    /activeMentions/.test(hook) && /includes\(`@\$\{/.test(hook),
    '删掉文字里的 `@某人` 后仍被算作被 @ ⇒ `user_ids` 里会有幽灵',
  );
}

// ───────────────────────── ④ 卡片 + 深色代码块 ─────────────────────────
console.log('\n④ 卡片式渲染 + 代码块深色背景');

check(
  '有卡片的样式（边框 / 圆角）',
  /borderRadius/.test(renderSources) && /border:/.test(renderSources),
  '评论没有卡片样式（边框 / 圆角）⇒ 还是「一行 + 分隔线」',
);

check(
  '代码块是**深色背景**（CSS 里有深底 + 浅字）',
  /#1f1f1f/.test(css) && /#e6edf3/.test(css),
  'CommentsPanel.css 里没有深色代码块 ⇒ 截图里的深底代码块没有',
);

check(
  '深色代码块只作用于评论面板（挂上了 `pm-comment-markdown` 钩子）',
  css.includes('.pm-comment-markdown') &&
    renderSources.includes('pm-comment-markdown'),
  '深色代码块的 CSS 选择器没有作用域 ⇒ 会污染别处的 x-markdown',
);

// ───────────────── ⑤ 线程式嵌套（issue #574） ─────────────────
console.log('\n⑤ 线程式嵌套：子回复嵌进父卡片 + 左侧竖线（issue #574）');

/** 剥掉注释后的卡片代码（扫结构用）。 */
const cardCode = stripComments(card);

check(
  '子回复走**另一套样式**（`isReply` ⇒ 不再用卡片边框样式 `CARD_STYLE`）',
  /isReply/.test(cardCode) && /REPLY_STYLE/.test(cardCode),
  '子回复还是套 `CARD_STYLE`（带边框）⇒ 又变成一张张独立卡片了',
);

/** 子回复那套样式（`REPLY_STYLE` 的定义体） */
const replyStyleBody = cardCode.match(/const REPLY_STYLE[\s\S]*?\};/)?.[0] ?? '';

check(
  '子回复的样式里**没有**边框 / 圆角 / 背景块',
  replyStyleBody.length > 0 &&
    !/border|borderRadius|background/.test(replyStyleBody),
  '子回复样式里还有 border / borderRadius / background ⇒ 还是带框卡片',
);

check(
  '子回复渲染在**父卡片内部**（`comment-replies` 在 `comment-card` 的 JSX 里）',
  /comment-card[\s\S]*comment-replies[\s\S]*<\/div>/.test(cardCode),
  '`comment-replies` 又挂到卡片外面了 ⇒ 看起来还是「另起一行」',
);

check(
  '有 **2px 浅灰竖线**（线程线）',
  /THREAD_LINE_WIDTH\s*=\s*2/.test(cardCode) &&
    /rgba\(5,\s*5,\s*5,\s*0\.08\)/.test(cardCode),
  '找不到 2px / rgba(5,5,5,0.08) 的线程线 ⇒ 子回复没有左侧竖线',
);

check(
  '缩进步长仍是 24px（`INDENT_STEP`）',
  /INDENT_STEP\s*=\s*24/.test(cardCode),
  '缩进步长不是 24px ⇒ 与 #564 的排版不一致',
);

check(
  '子回复头像 **24px**（主评论 28px）',
  /SUB_AVATAR_STYLE[\s\S]*?width:\s*24/.test(cardCode) &&
    /(?<!SUB_)AVATAR_STYLE[\s\S]*?width:\s*28/.test(cardCode),
  '子回复头像不是 24px（或主评论不是 28px）',
);

check(
  '⛔ 没有「回复 @某人」前缀（人已确认按推荐方案）',
  !/回复\s*@/.test(cardCode) && !/repl(?:y|ying)[- ]?prefix/i.test(cardCode),
  '出现了「回复 @某人」的前缀 ⇒ 超出人在 #574 里拍板的口径',
);

check(
  '填深的层数**不写死一层**（递归渲染 `children`）',
  /children\.map\(/.test(cardCode) && /RECURSE/.test(cardCode),
  '子回复没有再往下递归 ⇒ 只会显示一层',
);

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 评论区改版的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 评论区改版的验收断言全部通过（${passed} 项）`);
