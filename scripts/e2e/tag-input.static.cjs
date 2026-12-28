/**
 * **项目 / 任务的「标签」字段是标签输入框**（issue #607）的**结构断言**
 * —— **静态断言**（不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一单的验收标准里，有几条**回退了也不会有编译错误**：
 *
 * 1. **标签字段不是 TextArea 了** —— 改回 `<ProFormTextArea name="tags" …>`
 *    ⇒ **照样能编译**、照样能提交（只是让人又手写 JSON）；
 * 2. **不是 `mode="tags"`** —— 写成一个普通的单选下拉 ⇒ **照样能编译**
 *    ⇒ 人输入不进去标签；
 * 3. **没有「JSON 数组」字样** —— 占位符里留着「标签的 JSON 数组,如 […]」
 *    ⇒ **照样能编译** ⇒ 验收标准第 1 条破了（用户还是被要求写 JSON）；
 * 4. **旧的校验器还在** —— `validateTags` / `validateLabels` 留着（死代码）
 *    ⇒ **照样能编译** ⇒ 页面里还挂着「标签必须是合法的 JSON 数组」的文案；
 * 5. **提交时序列化成 JSON 字符串** —— 直接把数组发给后端 ⇒ **照样能编译**
 *    ⇒ 后端收到的是数组不是字符串 ⇒ 语义变了（后端仓一个字都不改）。
 *
 * ⇒ 这里钉的是**结构**；**长相**（回车能加 chip、点 `x` 能删、提交体是
 *   JSON 字符串）由 vitest 浏览器模式与 Playwright 负责
 *   （见 `frontend/src/components/pm/{project,task}/*ModalForm.test.tsx`
 *   与 `frontend/e2e/pm-{project,task}.spec.ts`）。
 *
 * 用法：
 *   node scripts/e2e/tag-input.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  project: 'frontend/src/components/pm/project/ProjectModalForm.tsx',
  task: 'frontend/src/components/pm/task/TaskModalForm.tsx',
  helper: 'frontend/src/components/pm/tagInput.ts',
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
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释 ⇒ 直接
 *    `includes('JSON 数组')` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * 某个字段所在的**元素**（`name="xxx"` 那一行的 JSX 元素）。
 *
 * ⚠️ **不能**简单地从 `name="xxx"` 往后取 —— 那会把**下一个**元素也带进来
 *    （例如下面紧跟着的 `<ProFormTextArea name="blocked_reason" …>`）。
 * ⇒ 往前找**最近的那个** `<ProFormXxx`（元素的开头），往后找**第一个** `/>`
 *    （自闭合标签的结尾）。
 */
function elementBlock(source, name) {
  const idx = source.indexOf(`name="${name}"`);
  if (idx < 0) return '';
  const before = source.slice(Math.max(0, idx - 300), idx);
  const starts = [...before.matchAll(/<ProForm[A-Za-z]+/g)];
  const start = starts.length > 0 ? idx - 300 + (starts[starts.length - 1].index ?? 0) : idx;
  const end = source.indexOf('/>', idx);
  return source.slice(Math.max(0, start), end < 0 ? idx + 400 : end + 2);
}

// ───────────────────── ① 两个表单：标签字段不是 TextArea 了 ─────────────────────
console.log('① 项目 / 任务表单：标签字段是 Select（mode="tags"），不是 TextArea');
for (const [key, label] of [
  ['project', '项目'],
  ['task', '任务'],
]) {
  const source = stripComments(read(FILES[key]));

  const block = elementBlock(source, key === 'project' ? 'tags' : 'labels');

  check(
    `${label}表单：标签字段用的是 \`ProFormSelect\``,
    /<ProFormSelect/.test(block),
    '标签字段不是 ProFormSelect ⇒ 又变回普通输入框了',
  );
  check(
    `${label}表单：标签字段**没有** \`ProFormTextArea\``,
    !/ProFormTextArea/.test(block),
    '标签字段还是 ProFormTextArea ⇒ 用户还得手写 JSON',
  );
  check(
    `${label}表单：标签字段是 \`mode: 'tags'\``,
    /mode:\s*'tags'/.test(block),
    "标签字段不是 mode: 'tags' ⇒ 输入不进去标签",
  );
  check(
    `${label}表单：标签字段的占位符是友好文案`,
    /placeholder:\s*'输入标签后按回车添加'/.test(block),
    '占位符不是「输入标签后按回车添加」⇒ 验收标准第 1 条破了',
  );
}

// ───────────────────── ② 页面上不许再出现「JSON 数组」字样 ─────────────────────
console.log('② 页面与表单里：不再出现「JSON 数组」字样');
for (const [key, label] of [
  ['project', '项目'],
  ['task', '任务'],
]) {
  const source = stripComments(read(FILES[key]));

  check(
    `${label}表单：代码里没有「JSON 数组」字样`,
    !source.includes('JSON 数组'),
    '还留着「JSON 数组」字样 ⇒ 用户还是被要求写 JSON',
  );
  check(
    `${label}表单：代码里没有「JSON」错误提示`,
    !/标签必须是/.test(source),
    '还留着 JSON 校验的错误提示 ⇒ 用户会看到「标签必须是合法的 JSON 数组」',
  );
}

// ───────────────────── ③ 旧的 JSON 校验器清理掉了 ─────────────────────
console.log('③ 旧的标签校验器（validateTags / validateLabels）已清理');
{
  const project = stripComments(read(FILES.project));
  const task = stripComments(read(FILES.task));

  check(
    'ProjectModalForm：没有 `validateTags` 了',
    !project.includes('validateTags'),
    '`validateTags` 还在 ⇒ 死代码 + 页面里还挂着 JSON 校验',
  );
  check(
    'TaskModalForm：没有 `validateLabels` 了',
    !task.includes('validateLabels'),
    '`validateLabels` 还在 ⇒ 死代码 + 页面里还挂着 JSON 校验',
  );
}

// ───────────────────── ④ 值用 string[] 进出 · 后端契约一字不改 ─────────────────────
console.log('④ 值用 string[] 进出（解析 / 序列化）· 后端契约一字不改');
{
  const project = stripComments(read(FILES.project));
  const task = stripComments(read(FILES.task));
  const helper = stripComments(read(FILES.helper));

  check(
    'ProjectModalForm：打开编辑时把后端的 JSON 字符串**解析成数组**',
    /tags:\s*parseTagList\(/.test(project),
    '编辑回填没走 parseTagList ⇒ 表单里拿到的还是 JSON 文本',
  );
  check(
    'ProjectModalForm：提交时把数组**序列化回 JSON 字符串**',
    /tags:\s*serializeTagList\(/.test(project),
    '提交时没序列化 ⇒ 发给后端的是数组（后端契约被改了）',
  );
  check(
    'TaskModalForm：打开编辑时把后端的 JSON 字符串**解析成数组**',
    /labels:\s*parseTagList\(/.test(task),
    '编辑回填没走 parseTagList ⇒ 表单里拿到的还是 JSON 文本',
  );
  check(
    'TaskModalForm：提交时把数组**序列化回 JSON 字符串**',
    /labels:\s*serializeTagList\(/.test(task),
    '提交时没序列化 ⇒ 发给后端的是数组（后端契约被改了）',
  );

  // 空值口径：**null**（⛔ 不是 "[]"、不是 ""）
  check(
    'tagInput：没有标签 ⇒ 序列化结果是 `null`',
    /if\s*\(normalized\.length\s*===\s*0\)\s*return null/.test(helper),
    '空标签不是 null ⇒ 会发出 "[]" 或 ""（后端语义变了）',
  );
  check(
    'tagInput：解析容错（坏 JSON ⇒ 空数组，不抛错）',
    helper.includes('catch') && helper.includes('return []'),
    '解析没有容错 ⇒ 老数据里的坏 JSON 会把弹窗炸了',
  );

  // service 层：原样透传（一个字都不改）
  const service = read('frontend/src/services/api/pm/project.ts');
  const taskService = read('frontend/src/services/api/pm/task.ts');
  check(
    '服务层：`tags` 仍是**字符串**（后端契约没改）',
    /tags\?:\s*string/.test(service),
    '服务层里 tags 不是 string 了 ⇒ 后端契约被改了',
  );
  check(
    '服务层：`labels` 仍是**字符串**（后端契约没改）',
    /labels\?:\s*string/.test(taskService),
    '服务层里 labels 不是 string 了 ⇒ 后端契约被改了',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 标签输入框（issue #607）的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 标签输入框（issue #607）的验收断言全部通过（${passed} 项）`);
