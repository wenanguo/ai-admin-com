/**
 * 四个业务弹窗的**表单布局**验收断言（issue #312）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ⚠️ **issue #317 更新**：人 2026-12-10 说「**不要分组**」⇒ ② 那组断言
 * **反转**（从「每个弹窗至少两个分区」改成「一个分区都不许有」），
 * 并钉死「分区组件 / 类型 / class 常量**不留死代码**」⇒ 其余各组**一条不许动**。
 *
 * ⚠️ **issue #327 更新**：**任务**弹窗的两处改动 ⇒ ③ 里「任务」那一行改了
 * （两个日期框合成一个「计划起止」）⇒ 并**新增 ⑦**（三列并排 + 范围框 +
 * 后端契约零改动）⇒ 其余各组**一条不许动**。
 *
 * ⚠️ **issue #618 更新**：**里程碑**弹窗 ⇒ ③ 里「里程碑」那行 label 顺序不变，
 * **新增 ⑧**（字段顺序 + 项目详情页签的所属项目）。
 *
 * ⚠️ **issue #659 更新**：⑧ 里「项目详情页签隐藏所属项目」的口径改成
 * 「**显示但 disabled**」（原先「不渲染」⇒ 下面的输入框顶上来 ⇒ 行位置不固定）。
 *
 * ⚠️ **issue #622 更新**：**里程碑**弹窗的日期也合成一个「计划起止」范围框
 * （照抄任务表单 issue #327 的做法）⇒ ③ 里「里程碑」那一行改了（同任务）·
 * ⑥ 的 rules 文案只留「项目」（里程碑的合成「请选择计划起止日期」）·
 * **新增 ⑨**（范围框 + 回填合并 / 提交拆分 + 后端契约零改动）。
 *
 * ⚠️ **issue #626 更新**：**项目**弹窗的日期也合成一个「计划起止」范围框 +
 * 新增默认值（规划中 / 低 / 公开）⇒ ③ 里「项目」那一行改了（同任务）·
 * ⑥ 的两条旧日期文案合成一句「请选择计划起止日期」⇒ **新增 ⑩**
 * （范围框 + 默认值 + 后端契约零改动）。
 *
 * ## 为什么要有它
 *
 * 这次改的是**四个弹窗（任务 / 项目 / 里程碑 / 风险）**的表单布局。
 * 这些改动全是**结构性的**：
 *
 * - 把 `labelCol={{span:5}}` / `wrapperCol={{span:19}}` 换成共享的常量
 *   ⇒ 改回去**不会有编译错误**，只会有体验回退（label 不右对齐、控件不铺满）；
 * - 把过长的 label 改短 ⇒ 改回去也没人拦得住；
 * - 把里程碑只读那一项改名 ⇒ 改回去就又是两个「状态」同名。
 *
 * ⇒ 光靠「肉眼看截图」守不住 ⇒ 用一个脚本钉死**结构**。
 *
 * ## 与浏览器模式单测的分工
 *
 * - **本脚本（静态）**：钉**结构**——四个弹窗的布局参数**必须来自同一个文件**
 *   （不许各写各的 ⇒ 「四个一致」是结构保证）、旧文案不许回来、
 *   `rules` 文案一字不许动、不许动的那些不许动。
 * - **`frontend/src/components/pm/modalFormLayout.test.tsx`（浏览器模式）**：
 *   钉**量出来的效果**——`getComputedStyle` 的 `text-align`、
 *   `getBoundingClientRect()` 的宽度（控件铺满 / 数值限宽）。
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 *
 * 用法：
 *   node scripts/e2e/modal-form-layout.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 共享的布局定义（四个弹窗的唯一布局来源）。 */
const LAYOUT_FILE = 'frontend/src/components/pm/ModalFormLayout.tsx';

/** 四个弹窗（顺序 = 报告里的顺序）。 */
const MODALS = [
  { key: '任务', file: 'frontend/src/components/pm/task/TaskModalForm.tsx' },
  {
    key: '项目',
    file: 'frontend/src/components/pm/project/ProjectModalForm.tsx',
  },
  {
    key: '里程碑',
    file: 'frontend/src/components/pm/milestone/MilestoneModalForm.tsx',
  },
  { key: '风险', file: 'frontend/src/components/pm/risk/RiskModalForm.tsx' },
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

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释
 *    （比如「规则状态：规则引擎判定的状态」）⇒ 直接 `includes('状态')`
 *    会把注释里的字当成代码。
 * ⇒ 只看**真正被渲染出来**的东西。
 *
 * ⚠️ 行注释的正则不碰 `://`（`https://` 之类）⇒ 前一个字符是 `:` 就不当注释。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 源码里 `label="xxx"` 的全部取值。 */
function labelValues(source) {
  return Array.from(source.matchAll(/label="([^"]*)"/g)).map((m) => m[1]);
}

/** 源码里 `message: 'xxx'` 的全部取值（校验规则文案）。 */
function messageValues(source) {
  return Array.from(source.matchAll(/message:\s*'([^']*)'/g)).map((m) => m[1]);
}

// ───────────────────── ① 布局参数：四个弹窗共用同一份 ─────────────────────
console.log('① 布局参数：四个弹窗的 labelCol/wrapperCol 来自同一个文件');
{
  const layout = stripComments(read(LAYOUT_FILE));

  check(
    `${LAYOUT_FILE}：存在（四个弹窗的唯一布局来源）`,
    layout.includes('MODAL_FORM_LABEL_COL') &&
      layout.includes('MODAL_FORM_WRAPPER_COL'),
    '共享的布局文件不见了 ⇒ 四个弹窗只能各写各的 ⇒ 「四个一致」没了保证',
  );
  check(
    'label 列固定 96px（flex: 96px ⇒ antd 解析成 flex: 0 0 96px）',
    /flex:\s*'96px'/.test(layout),
    'label 列的宽度不是固定 96px ⇒ 长短 label 的右边线会参差',
  );
  check(
    'label 列右对齐（style.textAlign = right）',
    /textAlign:\s*'right'/.test(layout),
    'label 没有钉死右对齐 ⇒ antd 换了默认值就会跑偏',
  );
  check(
    '控件列 flex: auto（吃掉 label 之外的全部宽度）',
    /flex:\s*'auto'/.test(layout),
    '控件列不是 flex: auto ⇒ 控件铺不满自己那一格',
  );
  check(
    '数值字段限宽 160px',
    /MODAL_FORM_NUMERIC_WIDTH\s*=\s*160/.test(layout),
    '限宽常量不是 160 ⇒ 数值字段的宽度没有单一来源',
  );
  check(
    '日期框铺满自己那一格（width: 100% —— antd 的日期框默认是自适应宽）',
    /MODAL_FORM_DATE_PICKER_STYLE[\s\S]{0,200}?width:\s*'100%'/.test(layout),
    '日期框没有显式给 100% ⇒ 它只占一百多像素 ⇒ 跟输入框排在一起参差',
  );

  for (const { key, file } of MODALS) {
    const source = stripComments(read(file));
    check(
      `${key}弹窗：labelCol={MODAL_FORM_LABEL_COL}`,
      source.includes('labelCol={MODAL_FORM_LABEL_COL}'),
      '没用共享的 labelCol ⇒ 这个弹窗的 label 又跟别人不一样了',
    );
    check(
      `${key}弹窗：wrapperCol={MODAL_FORM_WRAPPER_COL}`,
      source.includes('wrapperCol={MODAL_FORM_WRAPPER_COL}'),
      '没用共享的 wrapperCol ⇒ 这个弹窗的控件宽度又跟别人不一样了',
    );
    check(
      `${key}弹窗：不再自己写 labelCol/wrapperCol 的内联值`,
      !/labelCol=\{\{/.test(source) && !/wrapperCol=\{\{/.test(source),
      '这个弹窗自己写了一份布局参数 ⇒ 四个弹窗又要各写各的了',
    );
    check(
      `${key}弹窗：不再写 labelAlign（antd v6.7+ 的 right 已改名 end，默认就是 end）`,
      !source.includes('labelAlign'),
      '还写着 labelAlign ⇒ 右/左对齐变成两处来源 ⇒ 迟早打架',
    );
  }
}

// ───────────────────── ② 分区：已去掉（issue #317） ─────────────────────
console.log('② 分区：四个弹窗都不再分区（issue #317：人「不要分组」）');
{
  const layout = stripComments(read(LAYOUT_FILE));
  check(
    `${LAYOUT_FILE}：分区组件 / 类型 / class 常量都已删（不留死代码）`,
    !layout.includes('ModalFormSection') &&
      !layout.includes('MODAL_FORM_SECTION_CLASS'),
    '分区组件还在共享布局文件里 ⇒ 人说「不要分组」但分区还留着 ⇒ 死代码',
  );

  for (const { key, file } of MODALS) {
    const source = stripComments(read(file));
    check(
      `${key}弹窗：不再有 <ModalFormSection 用法`,
      !source.includes('<ModalFormSection'),
      '这个弹窗还在用分区组件 ⇒ 分区没去掉',
    );
  }
}

// ───────────────────── ③ 过长的 label 已缩短 ─────────────────────
console.log('③ 长 label：已缩短（旧的文案不许回来）');
{
  /** 每个弹窗要有的 label / 不许再有的 label。 */
  const EXPECT = {
    // ⚠️ 任务弹窗的两个日期框**合成一个**了（issue #327）
    //    ⇒ 不再是「开始日期」「截止日期」两个表单项
    任务: {
      has: ['计划起止'],
      not: ['开始日期', '截止日期', '计划开始日期', '计划截止日期'],
    },
    // ⚠️ 项目弹窗的两个日期框也**合成一个**了（issue #626，同任务 #327 / 里程碑 #622）
    项目: {
      has: ['计划起止'],
      not: ['开始日期', '截止日期', '计划开始日期', '计划截止日期'],
    },
    // ⚠️ 里程碑弹窗的两个日期框也**合成一个**了（issue #622，照抄任务 #327）
    里程碑: {
      has: ['计划起止'],
      not: ['开始日期', '截止日期', '计划开始日期', '计划截止日期'],
    },
    风险: { has: ['缓解截止', '升级触发'], not: ['缓解措施截止', '升级触发时间'] },
  };

  for (const { key, file } of MODALS) {
    const labels = labelValues(stripComments(read(file)));
    for (const want of EXPECT[key].has) {
      check(
        `${key}弹窗：label 有「${want}」`,
        labels.includes(want),
        `没有这个 label（现有的：${labels.join(' / ')}）`,
      );
    }
    for (const unwanted of EXPECT[key].not) {
      check(
        `${key}弹窗：label 不再有「${unwanted}」`,
        !labels.includes(unwanted),
        '旧的长 label 又回来了 ⇒ 跟 96px 的 label 列不匹配',
      );
    }
  }
}

// ───────────────────── ④ 数值字段限宽 ─────────────────────
console.log('④ 数值字段：限宽 160px（靠左，不居中）');
{
  /** 每个弹窗里要限宽的字段个数。 */
  const EXPECT = { 任务: 2, 项目: 0, 里程碑: 1, 风险: 2 };

  for (const { key, file } of MODALS) {
    const source = stripComments(read(file));
    const count = (source.match(/width=\{MODAL_FORM_NUMERIC_WIDTH\}/g) || []).length;
    check(
      `${key}弹窗：限宽字段 ${count} 个（期望 ${EXPECT[key]} 个）`,
      count === EXPECT[key],
      '限宽字段的个数对不上 ⇒ 要么漏了，要么多限了一个',
    );
  }
}

// ───────────────────── ⑤ 里程碑的两个「状态」不再同名 ─────────────────────
console.log('⑤ 里程碑：规则引擎独占的那个叫「规则状态」，可编辑的还叫「状态」');
{
  const source = stripComments(
    read('frontend/src/components/pm/milestone/MilestoneModalForm.tsx'),
  );
  const labels = labelValues(source);
  check(
    '里程碑弹窗：只读那一项的 label 是「规则状态」',
    labels.includes('规则状态'),
    '只读那一项不叫「规则状态」⇒ 跟可编辑的「状态」同名 ⇒ 用户分不清哪个能改',
  );
  check(
    '里程碑弹窗：可编辑的那一项仍然叫「状态」',
    labels.includes('状态'),
    '可编辑的那一项不叫「状态」⇒ 字段名/文案被改动了（不该改）',
  );
}

// ───────────────────── ⑥ 不许动的东西 ─────────────────────
console.log('⑥ 不许动的东西：弹窗宽度 / 两列栅格 / 校验规则文案');
{
  for (const { key, file } of MODALS) {
    const source = stripComments(read(file));
    check(
      `${key}弹窗：弹窗宽度还是 920`,
      source.includes('width={920}'),
      '弹窗宽度被改了（issue 不许改宽度）',
    );
    check(
      `${key}弹窗：还是两列栅格（colProps={{ span: 12 }}）`,
      source.includes('colProps={{ span: 12 }}'),
      '两列栅格被改了（issue 不许改列数）',
    );
  }

  // 校验规则的文案**一字不动**（label 改了，rules 没改 ⇒ 两边对不上是故意的）
  // ⚠️ issue #622：里程碑的日期合成范围框后，两条日期文案合成一句
  //    「请选择计划起止日期」
  // ⚠️ issue #626：项目的日期也合成范围框（同里程碑）⇒ 两条旧日期文案
  //    也合成一句「请选择计划起止日期」⇒ 旧文案不许回来（见 ⑩）
  {
    const messages = messageValues(
      stripComments(
        read('frontend/src/components/pm/project/ProjectModalForm.tsx'),
      ),
    );
    check(
      '项目弹窗：日期 rules 文案合成一句「请选择计划起止日期」',
      messages.includes('请选择计划起止日期'),
      `rules 文案被改了（现有的：${messages.join(' / ')}）`,
    );
    check(
      '项目弹窗：旧的两条日期文案不再出现（请选择计划开始日期 / 请选择计划截止日期）',
      !messages.includes('请选择计划开始日期') &&
        !messages.includes('请选择计划截止日期'),
      '旧的两条日期文案又回来了 ⇒ 跟一个范围框对不上',
    );
  }
}

// ───────────────────── ⑦ 任务弹窗：三列并排 + 计划起止一个范围框（issue #327） ─────────────────────
console.log('⑦ 任务弹窗：类型/状态/优先级一行三列 + 计划起止一个范围框（issue #327）');
{
  const TASK_FILE = 'frontend/src/components/pm/task/TaskModalForm.tsx';
  const source = stripComments(read(TASK_FILE));

  check(
    '任务弹窗：三列常量是 { span: 8 }（8 + 8 + 8 = 24 栅格 = 正好一行）',
    /THIRD_WIDTH\s*=\s*\{\s*span:\s*8\s*\}/.test(source),
    '三列常量不是 span: 8 ⇒ 类型/状态/优先级放不满一行',
  );
  check(
    '任务弹窗：类型/状态/优先级三个字段都用 colProps={THIRD_WIDTH}',
    (source.match(/colProps=\{THIRD_WIDTH\}/g) || []).length === 3,
    '三个字典下拉没有**都**改成三列（数出来的个数对不上）',
  );
  check(
    '任务弹窗：不再有独立的 ProFormDatePicker（两个日期框已经合成一个）',
    !source.includes('ProFormDatePicker'),
    '还有 ProFormDatePicker ⇒ 开始/截止还是两个独立日期框',
  );
  check(
    '任务弹窗：有一个 ProFormDateRangePicker（name="date_range"）',
    /ProFormDateRangePicker[\s\S]{0,400}?name="date_range"/.test(source),
    '没有范围选择器 ⇒ 不是「一个输入口选时间范围」',
  );
  check(
    '任务弹窗：表单里不再有 start_date / due_date 两个字段',
    !/name="start_date"/.test(source) && !/name="due_date"/.test(source),
    '表单里还有两个日期字段 ⇒ 还是两个输入口',
  );
  check(
    '任务弹窗：编辑回填把两个日期合成一个范围（toDateRange）',
    /date_range:\s*toDateRange\(/.test(source),
    '回填没走 toDateRange ⇒ 编辑时范围框里是空的',
  );
  check(
    '任务弹窗：提交时把范围**拆成**后端的 start_date / due_date 两个字段',
    /start_date:\s*values\.date_range\?\.\[0\]\s*\?\?\s*null/.test(source) &&
      /due_date:\s*values\.date_range\?\.\[1\]\s*\?\?\s*null/.test(source),
    '提交没把范围拆成 start_date / due_date ⇒ 后端收不到日期',
  );

  // ⭐ **后端契约零改动**（issue 不许改 services/api/pm/task.ts）
  const service = read('frontend/src/services/api/pm/task.ts');
  check(
    '后端契约零改动：services/api/pm/task.ts 里没有 date_range',
    !service.includes('date_range'),
    'service 层出现了 date_range ⇒ 后端契约被改了（issue 明令不许改）',
  );
  check(
    '后端契约零改动：start_date / due_date 两个字段照旧',
    service.includes('start_date?:') && service.includes('due_date?:'),
    'service 层的两个日期字段不见了',
  );
}

// ─────────────── ⑧ 里程碑弹窗：字段顺序 + 项目详情页签的所属项目（issue #618 · #659） ───────────────
console.log('⑧ 里程碑弹窗：名称在左 / 所属项目在右 + 项目详情页签的所属项目（issue #618 · #659）');
{
  const MILESTONE_FILE =
    'frontend/src/components/pm/milestone/MilestoneModalForm.tsx';
  const source = stripComments(read(MILESTONE_FILE));
  const labels = labelValues(source);

  check(
    '里程碑弹窗：label 有「里程碑名称」',
    labels.includes('里程碑名称'),
    `没有「里程碑名称」label（现有的：${labels.join(' / ')}）`,
  );
  check(
    '里程碑弹窗：label 有「所属项目」',
    labels.includes('所属项目'),
    `没有「所属项目」label（现有的：${labels.join(' / ')}）`,
  );
  // 源码里「里程碑名称」的 label 必须在「所属项目」之前 ⇒ 渲染出来名称在左
  const nameAt = source.indexOf('label="里程碑名称"');
  const projectAt = source.indexOf('label="所属项目"');
  check(
    '里程碑弹窗：里程碑名称排在所属项目之前（同一行里名称在左）',
    nameAt >= 0 && projectAt >= 0 && nameAt < projectAt,
    '字段顺序反了（或少了其中一个）⇒ 所属项目又跑到左边去了',
  );
  check(
    '里程碑弹窗：接 projectId prop（项目详情页签传下来）',
    /projectId\?:\s*number/.test(source),
    '弹窗不接 projectId ⇒ 没法知道当前是哪个项目',
  );
  check(
    '里程碑弹窗：传了 projectId 就把「所属项目」渲染成 disabled（不是不渲染）',
    /lockProject\s*\?\s*\(/.test(source) && /LockedProjectSelect/.test(source),
    '没有按 projectId 锁定所属项目下拉框（issue #659：要显示但不可操作）',
  );
  check(
    '里程碑弹窗：接 projectName prop（显示当前项目名，不是裸 id）',
    /projectName\??:\s*string\s*\|\s*null/.test(source),
    '弹窗不接 projectName ⇒ 「所属项目」只能显示裸 id',
  );
  check(
    '里程碑弹窗：锁定时提交补 project_id（新增用当前项目 / 编辑用记录自身的）',
    /project_id:\s*fixedProjectId/.test(source),
    '锁定下拉框后提交载荷里没有 project_id ⇒ 后端 422',
  );
  check(
    '里程碑弹窗：锁定时**不加**只读提示文字',
    !source.includes('当前项目') && !source.includes('不可修改'),
    '加了只读提示文字（issue 明确不要）',
  );

  const listSource = stripComments(
    read('frontend/src/components/pm/milestone/MilestoneListView.tsx'),
  );
  check(
    'MilestoneListView：把 projectId 传给 MilestoneModalForm',
    /<MilestoneModalForm[\s\S]{0,400}?projectId=\{projectId\}/.test(listSource),
    '列表页没把 projectId 传下去 ⇒ 弹窗不知道自己在项目详情页签里',
  );
}

// ─────────────── ⑨ 里程碑弹窗：计划起止一个范围框（issue #622） ───────────────
console.log('⑨ 里程碑弹窗：开始/截止日期合成一个「计划起止」范围框（issue #622）');
{
  const MILESTONE_FILE =
    'frontend/src/components/pm/milestone/MilestoneModalForm.tsx';
  const source = stripComments(read(MILESTONE_FILE));

  check(
    '里程碑弹窗：不再有独立的 ProFormDatePicker（两个日期框已经合成一个）',
    !source.includes('ProFormDatePicker'),
    '还有 ProFormDatePicker ⇒ 开始/截止还是两个独立日期框',
  );
  check(
    '里程碑弹窗：有一个 ProFormDateRangePicker（name="date_range"）',
    /ProFormDateRangePicker[\s\S]{0,400}?name="date_range"/.test(source),
    '没有范围选择器 ⇒ 不是「一个输入口选时间范围」',
  );
  check(
    '里程碑弹窗：label 是「计划起止」（与任务表单一致）',
    /label="计划起止"/.test(source),
    'label 不是「计划起止」⇒ 与任务表单不一致',
  );
  check(
    '里程碑弹窗：占位文案是 [开始日期, 截止日期]',
    /placeholder:\s*\[\s*'开始日期',\s*'截止日期'\s*\]/.test(source),
    '占位文案不对（要与任务表单一致）',
  );
  check(
    '里程碑弹窗：表单里不再有 start_date / due_date 两个字段',
    !/name="start_date"/.test(source) && !/name="due_date"/.test(source),
    '表单里还有两个日期字段 ⇒ 还是两个输入口',
  );
  check(
    '里程碑弹窗：编辑回填把两个日期合成一个范围（toDateRange）',
    /date_range:\s*toDateRange\(/.test(source),
    '回填没走 toDateRange ⇒ 编辑时范围框里是空的',
  );
  check(
    '里程碑弹窗：提交时把范围**拆成**后端的 start_date / due_date 两个字段',
    /start_date:\s*date_range\?\.\[0\]/.test(source) &&
      /due_date:\s*date_range\?\.\[1\]/.test(source),
    '提交没把范围拆成 start_date / due_date ⇒ 后端收不到日期',
  );
  check(
    '里程碑弹窗：date_range 是纯前端字段，不许漏进提交体',
    /const\s*\{[^}]*date_range[^}]*\.\.\.rest\s*\}\s*=\s*values/.test(
      source,
    ),
    '提交体是 ...values ⇒ 会把 date_range 一起发给后端（后端不认识它）',
  );
  check(
    '里程碑弹窗：必填校验保留（文案「请选择计划起止日期」）',
    /请选择计划起止日期/.test(source),
    '范围框没有必填规则 ⇒ 不选日期也能提交',
  );

  // ⭐ **后端契约零改动**（issue 不许改 services/api/pm/milestone.ts）
  const service = read('frontend/src/services/api/pm/milestone.ts');
  check(
    '后端契约零改动：services/api/pm/milestone.ts 里没有 date_range',
    !service.includes('date_range'),
    'service 层出现了 date_range ⇒ 后端契约被改了（issue 明令不许改）',
  );
  check(
    '后端契约零改动：start_date / due_date 两个字段照旧',
    service.includes('start_date:') && service.includes('due_date:'),
    'service 层的两个日期字段不见了',
  );
}

// ─────────────── ⑩ 项目弹窗：计划起止一个范围框 + 新增默认值（issue #626） ───────────────
console.log('⑩ 项目弹窗：开始/截止日期合成一个「计划起止」范围框 + 新增默认值（issue #626）');
{
  const PROJECT_FILE = 'frontend/src/components/pm/project/ProjectModalForm.tsx';
  const source = stripComments(read(PROJECT_FILE));

  check(
    '项目弹窗：不再有独立的 ProFormDatePicker（两个日期框已经合成一个）',
    !source.includes('ProFormDatePicker'),
    '还有 ProFormDatePicker ⇒ 开始/截止还是两个独立日期框',
  );
  check(
    '项目弹窗：有一个 ProFormDateRangePicker（name="date_range"）',
    /ProFormDateRangePicker[\s\S]{0,400}?name="date_range"/.test(source),
    '没有范围选择器 ⇒ 不是「一个输入口选时间范围」',
  );
  check(
    '项目弹窗：label 是「计划起止」（与任务/里程碑一致）',
    /label="计划起止"/.test(source),
    'label 不是「计划起止」⇒ 与任务/里程碑不一致',
  );
  check(
    '项目弹窗：占位文案是 [开始日期, 截止日期]',
    /placeholder:\s*\[\s*'开始日期',\s*'截止日期'\s*\]/.test(source),
    '占位文案不对（要与任务/里程碑一致）',
  );
  check(
    '项目弹窗：表单里不再有 start_date / due_date 两个字段',
    !/name="start_date"/.test(source) && !/name="due_date"/.test(source),
    '表单里还有两个日期字段 ⇒ 还是两个输入口',
  );
  check(
    '项目弹窗：编辑回填把两个日期合成一个范围（toDateRange）',
    /date_range:\s*toDateRange\(/.test(source),
    '回填没走 toDateRange ⇒ 编辑时范围框里是空的',
  );
  check(
    '项目弹窗：提交时把范围**拆成**后端的 start_date / due_date 两个字段',
    /start_date:\s*date_range\?\.\[0\]/.test(source) &&
      /due_date:\s*date_range\?\.\[1\]/.test(source),
    '提交没把范围拆成 start_date / due_date ⇒ 后端收不到日期',
  );
  check(
    '项目弹窗：date_range 是纯前端字段，不许漏进提交体',
    /const\s*\{[^}]*date_range[^}]*\.\.\.rest\s*\}\s*=\s*values/.test(
      source,
    ),
    '提交体是 ...values ⇒ 会把 date_range 一起发给后端（后端不认识它）',
  );
  check(
    '项目弹窗：新增默认 状态=规划中（planning，编辑态不覆盖）',
    /status_code:\s*record\?\.status_code\s*\?\?\s*\(editing\s*\?\s*undefined\s*:\s*'planning'\)/.test(
      source,
    ),
    '状态没有新增默认 planning / 或编辑态会被覆盖',
  );
  check(
    '项目弹窗：新增默认 优先级=低（P3，编辑态不覆盖）',
    /priority_code:\s*record\?\.priority_code\s*\?\?\s*\(editing\s*\?\s*undefined\s*:\s*'P3'\)/.test(
      source,
    ),
    '优先级没有新增默认 P3 / 或编辑态会被覆盖',
  );
  check(
    '项目弹窗：新增默认 可见性=公开（public，编辑态不覆盖）',
    /visibility_code:\s*record\?\.visibility_code\s*\?\?\s*\(editing\s*\?\s*undefined\s*:\s*'public'\)/.test(
      source,
    ),
    '可见性没有新增默认 public / 或编辑态会被覆盖',
  );

  // ⭐ **后端契约零改动**（issue 不许改 services/api/pm/project.ts）
  const service = read('frontend/src/services/api/pm/project.ts');
  check(
    '后端契约零改动：services/api/pm/project.ts 里没有 date_range',
    !service.includes('date_range'),
    'service 层出现了 date_range ⇒ 后端契约被改了（issue 明令不许改）',
  );
  check(
    '后端契约零改动：start_date / due_date 两个字段照旧',
    service.includes('start_date:') && service.includes('due_date:'),
    'service 层的两个日期字段不见了',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 四个业务弹窗表单布局的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 四个业务弹窗表单布局的验收断言全部通过（${passed} 项）`);
