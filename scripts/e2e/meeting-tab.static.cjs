/**
 * **「会议记录」页签**（issue #471）的验收断言 —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一单的验收标准里有几条是**「不许回退」**的，且改回去**不会有编译错误**
 * （只会让人以为坏了）：
 *
 * 1. **路由前缀是两段的** `/pm_meeting/pm_meeting`
 *    （容器前缀 + controller 自己的 `/pm_meeting`）—— 写错就是 404；
 * 2. ⛔ **`attendees` 必须是对象**
 *    —— 发数组后端 pydantic 直接 **422**（与 #470 的 `mentions` 同一个坑）
 *    ⇒ ⭐ **issue #675**：形状改成 **`{"names": [...]}`**（参会人是自由文本标签）
 *    ⇒ 且**兼容老数据** `{"user_ids": [...], "user_names": {...}}`；
 * 3. ⚠️ **不显示** `audio_url` / `transcript_url` / `ai_summary` /
 *    `ai_action_items` —— 本仓**没有对应能力**（没有上传通道 · AI 线已删）
 *    ⇒ 显示空位只会让人以为坏了；
 * 4. **没有 `…:create` 权限 ⇒「新增」按钮整个不渲染**（**不是 disabled**）；
 * 5. **没有 `…:query` 权限 ⇒ 页签里是空态提示**（不是白屏、不报错）；
 * 6. **删除二次确认**走共用的 `components/CrudTable/deleteConfirmText.ts`。
 *
 * 用法：
 *   node scripts/e2e/meeting-tab.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 本单涉及的实现文件（相对仓根）。 */
const FILES = {
  paths: 'frontend/src/services/api/pm/paths.ts',
  service: 'frontend/src/services/api/pm/meeting.ts',
  list: 'frontend/src/components/pm/meeting/MeetingListView.tsx',
  modal: 'frontend/src/components/pm/meeting/MeetingModalForm.tsx',
  drawer: 'frontend/src/components/pm/meeting/MeetingDetailDrawer.tsx',
  columns: 'frontend/src/components/pm/meeting/meetingColumns.tsx',
  payload: 'frontend/src/components/pm/meeting/meetingPayload.ts',
  detail: 'frontend/src/pages/module_pm/project/detail.tsx',
};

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

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉源码里的注释（行注释 + 块注释）。
 *
 * ⚠️ 必须去：本单的组件注释里**到处**写着「不许显示 `audio_url`」
 *    ⇒ 不剥注释就会把那句提醒当成真代码 ⇒ 断言假红。
 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/** 组件目录下的全部 .ts/.tsx 源文件。 */
function meetingComponentFiles() {
  const dir = path.join(ROOT, 'frontend/src/components/pm/meeting');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
    .map((f) => `frontend/src/components/pm/meeting/${f}`);
}

// ───────────────────────────── ① 路由前缀 ─────────────────────────────
console.log('① 路由前缀：两段的 /pm_meeting/pm_meeting');
{
  const paths = read(FILES.paths);
  check(
    'paths.ts：PM_MEETING_PREFIX = /pm_meeting/pm_meeting',
    /PM_MEETING_PREFIX\s*=\s*'\/pm_meeting\/pm_meeting'/.test(paths),
    '前缀不是两段的 /pm_meeting/pm_meeting',
  );

  const service = read(FILES.service);
  check(
    'meeting.ts：service 层用 PM_MEETING_PREFIX 拼 URL（不写第二份字面量）',
    service.includes('${PM_MEETING_PREFIX}') &&
      !/\/pm_meeting\/pm_meeting\/(list|create|update|delete)/.test(
        stripComments(service),
      ),
    'service 里出现了写死的路径',
  );
}

// ───────────────────────────── ② attendees 的形状 ─────────────────────────────
console.log('② attendees：必须是**对象**（issue #675：新形状 `{"names": [...]}`）');
{
  const payload = read(FILES.payload);
  const code = stripComments(payload);
  /*
    ⭐ issue #675：参会人改成**自由文本标签** ⇒ 载荷是 `{"names": [...]}`
    （⛔ 仍然是**对象** ⇒ 发数组后端会 422）。
    ⇒ 口径从「复用 `toMentionsPayload`」改成「**新形状 + 兼容老形状**」。
  */
  check(
    'meetingPayload.ts：attendees 是**对象** `{"names": [...]}`（新形状）',
    /attendees:\s*\{\s*names\s*\}/.test(code),
    'attendees 不是 `{"names": [...]}` ⇒ 与 #675 的「自由文本标签」不符',
  );
  check(
    'meetingPayload.ts：**没有**直接把数组塞进 attendees',
    !/attendees:\s*(values|ids|attendee_names)\b/.test(code),
    'attendees 被直接赋成了数组 ⇒ 后端会 422',
  );
  check(
    'meetingPayload.ts：**兼容老形状**（`user_ids` / `user_names` 仍能解出名字）',
    code.includes('extractMentionedUserNames'),
    '老数据的参会人解不出名字 ⇒ 列表 / 详情会显示空白',
  );

  const service = read(FILES.service);
  check(
    'meeting.ts：attendees 的类型是 `MeetingAttendeesPayload`（对象，不是数组）',
    /attendees\?:\s*MeetingAttendeesPayload/.test(stripComments(service)),
    'attendees 的类型不是 MeetingAttendeesPayload',
  );
}

// ───────────────────────────── ③ 不显示的那四项 ─────────────────────────────
console.log('③ 不显示 audio_url / transcript_url / ai_summary / ai_action_items');
{
  const forbidden = ['audio_url', 'transcript_url', 'ai_summary', 'ai_action_items'];
  for (const rel of [
    FILES.list,
    FILES.modal,
    FILES.drawer,
    FILES.columns,
    FILES.payload,
  ]) {
    const code = stripComments(read(rel));
    for (const field of forbidden) {
      check(
        `${rel}：没有引用 ${field}`,
        !code.includes(field),
        '组件里出现了这个字段 ⇒ 会显示一个永远空着的位置',
      );
    }
  }
}

// ───────────────────────────── ④ 权限门控 ─────────────────────────────
console.log('④ 权限门控：新增按钮不渲染（不是 disabled）· 没查询权限是空态');
{
  const list = read(FILES.list);
  const code = stripComments(list);

  check(
    'MeetingListView：create 权限码是 module_pm_meeting:pm_meeting:create',
    code.includes('module_pm_meeting:pm_meeting:create'),
    '权限码不对',
  );
  check(
    'MeetingListView：query 权限码是 module_pm_meeting:pm_meeting:query',
    code.includes('module_pm_meeting:pm_meeting:query'),
    '权限码不对',
  );
  check(
    'MeetingListView：「新增」按钮是**条件渲染**（hasPermission ⇒ 才渲染）',
    /hasPermission\(MEETING_CREATE_PERMISSION\)/.test(code) &&
      /toolBarRender/.test(code),
    '新增按钮不是条件渲染',
  );
  check(
    'MeetingListView：「新增」按钮**不是** disabled（没有 disabled={!...}）',
    !/disabled=\{\s*!access\.hasPermission/.test(code),
    '新增按钮被 disabled 了 ⇒ 验收标准要求「整个不渲染」',
  );
  check(
    'MeetingListView：没有 query 权限 ⇒ 渲染**空态**（Empty）',
    code.includes('<Empty') && code.includes('MEETING_QUERY_PERMISSION'),
    '没 query 权限时不是空态',
  );
  check(
    'MeetingListView：没有 query 权限 ⇒ **不发列表请求**（提前返回）',
    /if\s*\(!access\.hasPermission\(MEETING_QUERY_PERMISSION\)\)/.test(code),
    '没 query 权限时仍然会发请求 ⇒ 会 403',
  );
}

// ───────────────────────────── ⑤ 删除二次确认 ─────────────────────────────
console.log('⑤ 删除二次确认：走共用的 deleteConfirmText');
{
  const list = stripComments(read(FILES.list));
  check(
    'MeetingListView：删��确认内容用 deleteConfirmContent（共用文案）',
    list.includes('deleteConfirmContent'),
    '没有用共用的二次确认文案',
  );
  check(
    'MeetingListView：实体名是「会议记录」',
    list.includes("entityName: '会议记录'"),
    '实体名不对 ⇒ 二次确认的标题不对',
  );
}

// ───────────────────────────── ⑥ 项目详情页的页签 ─────────────────────────────
console.log('⑥ 项目详情页：多一个「会议记录」页签（限定到当前项目）');
{
  const detail = read(FILES.detail);
  const code = stripComments(detail);
  check(
    'detail.tsx：有「会议记录」页签',
    code.includes("label: '会议记录'"),
    '页签不见了',
  );
  check(
    'detail.tsx：会议记录页签**限定到当前项目**（传 projectId）',
    /<MeetingListView[^>]*projectId=\{projectId\}/.test(code),
    '没有传 projectId ⇒ 会显示全部项目的会议记录',
  );
  check(
    'detail.tsx：会议记录页签与其它页签同一口径（embedded）',
    /<MeetingListView[^>]*embedded/.test(code),
    '没有传 embedded ⇒ 详情页里它会多套一张白卡',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「会议记录」页签的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「会议记录」页签的验收断言全部通过（${passed} 项）`);
