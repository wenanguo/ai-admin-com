/**
 * **项目详情页签里的「所属项目」下拉框：显示但不可操作**（issue #621 → #659）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 背景
 *
 * 人 2026-12-24 的原话：
 * 「新增/修改任务，新增/修改风险也是一样的逻辑，在项目详情页里面，
 *   默认就是当前项目，不应该再进行选择所属项目」
 *
 * ⇒ 项目详情页的「任务」页签 / 「风险」页签里，**新增 / 修改都显示**
 *   「所属项目」下拉框，但**不可操作**（`disabled` ⇒ 灰底、点不开、搜不了）
 *   ⇒ `project_id` 自动填；
 *   菜单页 `/pm/task` · `/pm/risk`（不传 `projectId`）**照旧显示可搜索的下拉框**。
 *
 * 口径与 **issue #618**（里程碑弹窗）**完全一致**：
 * **判据是「传没传 `projectId`」**（不是 `embedded` —— `embedded` 管的是布局）。
 *
 * ## ⭐ issue #659 把口径从「**不渲染**」改成「**渲染但 disabled**」
 *
 * 人 2026-12-28 的原话：
 * 「…但是下面的输入框会自动跳到隐藏的所属项目一行，我觉得这个地方应该是固定的，
 *   把原来的不显示改成显示，但是是不可操作的」
 *
 * ⇒ 「不渲染」⇒ 那一行空出来 ⇒ **后面的输入框顶上来占那一行**（行位置不固定）；
 * ⇒ 现在**渲染出来但 disabled** ⇒ 行位置与菜单页**完全一致**。
 *
 * ## 为什么要有它
 *
 * 这几条**回退了也不会有编译错误**：
 *
 * 1. 改回「不渲染」⇒ 行位置又不固定了（验收标准就破了）；
 * 2. 忘记在提交时补 `project_id` ⇒ 后端 422（而且只在真提交时才炸）；
 * 3. 列表页**忘了把 `projectId` 传下去** ⇒ 弹窗不知道自己在项目详情页里；
 * 4. 菜单页也一起 disabled 了 ⇒ 独立页新增任务时没法选项目（静默的功能回归）。
 *
 * ⇒ 用一个脚本钉死**结构**（行为由 vitest 浏览器模式负责）。
 *
 * ## 与浏览器模式单测的分工
 *
 * - **本脚本（静态）**：钉**结构** —— 锁的判据、disabled、提交补值、列表接线、菜单页不受影响。
 * - **`frontend/src/components/pm/task/TaskModalForm.test.tsx`** 与
 *   **`frontend/src/components/pm/risk/RiskModalForm.test.tsx`**（浏览器模式）：
 *   钉**量出来的效果** —— DOM 里那个表单项在不在、是不是 disabled、提交载荷里 `project_id` 是多少。
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 *
 * 用法：
 *   node scripts/e2e/modal-project-lock.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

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
 * ⚠️ 源码里到处是解释性注释（「项目详情页签模式」这类）⇒ 直接 `includes`
 * 会把注释里的字当成代码 ⇒ 断言前先去掉注释。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/* -------------------------------------------------------------------------- */
/* ① 任务弹窗                                                                   */
/* -------------------------------------------------------------------------- */
console.log('① 任务弹窗：项目详情页签「所属项目」显示但不可操作（issue #621 · #659）');
{
  const source = stripComments(read('frontend/src/components/pm/task/TaskModalForm.tsx'));

  check(
    '任务弹窗：接 `projectId` 入参（当前项目）',
    /projectId\??:\s*number/.test(source),
    '弹窗不接 projectId ⇒ 不知道自己在不在项目详情页签里',
  );
  check(
    '任务弹窗：有「隐藏项目」的判据（`projectId != null`）',
    /lockProject\s*=\s*projectId\s*!=\s*null/.test(source),
    '没有按 projectId 判「是不是项目详情页签视角」',
  );
  check(
    '任务弹窗：传了 projectId 就把「所属项目」渲染成 disabled（不是不渲染）',
    /lockProject\s*\?\s*\(/.test(source) && /LockedProjectSelect/.test(source),
    '没有按 projectId 锁定「所属项目」下拉框（issue #659：要显示但不可操作）',
  );
  check(
    '任务弹窗：接 `projectName` 入参（显示当前项目名，不是裸 id）',
    /projectName\??:\s*string\s*\|\s*null/.test(source),
    '弹窗不接 projectName ⇒ 「所属项目」只能显示裸 id',
  );
  check(
    '任务弹窗：锁定时提交**补回** `project_id`（新增用当前项目 / 编辑用记录自身的）',
    /project_id:\s*fixedProjectId/.test(source),
    '锁定下拉框后提交载荷里没有 project_id ⇒ 后端 422',
  );
  check(
    '任务弹窗：编辑用记录自身的 project_id（记录优先于传入的）',
    /fixedProjectId\s*=\s*record\?\.project_id\s*\?\?\s*projectId/.test(source),
    '编辑时没有用记录自身的 project_id ⇒ 会把记录挂到别的项目上',
  );
  check(
    '任务弹窗：锁定时**不加**只读提示文字',
    !/当前项目|不可修改/.test(source),
    '加了只读提示文字（issue 明确不要）',
  );
  // 依赖 project_id 的字段（里程碑 / 父任务候选）不能被顺手改掉
  check(
    '任务弹窗：里程碑候选仍按 project_id 请求（依赖没被拆掉）',
    /dependencies=\{\['project_id'\]\}/.test(source) &&
      /listMilestones\(\{[\s\S]{0,120}project_id/.test(source),
    '里程碑候选不再按项目拉 ⇒ 跨项目的里程碑会出现在下拉里',
  );
}

/* -------------------------------------------------------------------------- */
/* ② 任务列表：把 projectId 传给弹窗                                               */
/* -------------------------------------------------------------------------- */
console.log('② 任务列表：把 projectId / projectName 传给弹窗（issue #621 · #659）');
{
  const list = stripComments(read('frontend/src/components/pm/task/TaskListView.tsx'));
  const gantt = stripComments(read('frontend/src/components/pm/task/TaskGantt.tsx'));
  const workspace = stripComments(
    read('frontend/src/components/pm/task/TaskWorkspace.tsx'),
  );

  check(
    'TaskListView：把 projectId 传给 TaskModalForm',
    /<TaskModalForm[\s\S]{0,400}?projectId=\{projectId\}/.test(list),
    '列表页没把 projectId 传下去 ⇒ 弹窗不知道自己在项目详情页签里',
  );
  check(
    'TaskGantt：把 projectId 传给 TaskModalForm（与列表视图同一口径）',
    /<TaskModalForm[\s\S]{0,400}?projectId=\{projectId\}/.test(gantt),
    '甘特视图没传 projectId ⇒ 同一个功能两个样子',
  );
  check(
    'TaskListView：把 projectName 传给 TaskModalForm（显示项目名）',
    /<TaskModalForm[\s\S]{0,400}?projectName=\{projectName\}/.test(list),
    '列表页没把 projectName 传下去 ⇒ 「所属项目」只能显示裸 id',
  );
  check(
    'TaskGantt：把 projectName 传给 TaskModalForm（与列表视图同一口径）',
    /<TaskModalForm[\s\S]{0,400}?projectName=\{projectName\}/.test(gantt),
    '甘特视图没传 projectName ⇒ 同一个功能两个样子',
  );
  check(
    'TaskWorkspace：projectId / projectName 都只是往下传（不自己造默认值）',
    /projectId=\{projectId\}/.test(workspace) &&
      /projectName=\{projectName\}/.test(workspace),
    '工作台没把当前项目传给视图 ⇒ 详情页里的弹窗不知道当前项目',
  );
}

/* -------------------------------------------------------------------------- */
/* ③ 风险弹窗                                                                   */
/* -------------------------------------------------------------------------- */
console.log('③ 风险弹窗：项目详情页签「所属项目」显示但不可操作（issue #621 · #659）');
{
  const source = stripComments(read('frontend/src/components/pm/risk/RiskModalForm.tsx'));

  check(
    '风险弹窗：接 `projectId` 入参（当前项目）',
    /projectId\??:\s*number/.test(source),
    '弹窗不接 projectId ⇒ 不知道自己在不在项目详情页签里',
  );
  check(
    '风险弹窗：有「隐藏项目」的判据（`projectId != null`）',
    /lockProject\s*=\s*projectId\s*!=\s*null/.test(source),
    '没有按 projectId 判「是不是项目详情页签视角」',
  );
  check(
    '风险弹窗：传了 projectId 就把「所属项目」渲染成 disabled（不是不渲染）',
    /lockProject\s*\?\s*\(/.test(source) && /LockedProjectSelect/.test(source),
    '没有按 projectId 锁定「所属项目」下拉框（issue #659：要显示但不可操作）',
  );
  check(
    '风险弹窗：接 `projectName` 入参（显示当前项目名，不是裸 id）',
    /projectName\??:\s*string\s*\|\s*null/.test(source),
    '弹窗不接 projectName ⇒ 「所属项目」只能显示裸 id',
  );
  check(
    '风险弹窗：锁定时提交**补回** `project_id`',
    /project_id:\s*fixedProjectId/.test(source),
    '锁定下拉框后提交载荷里没有 project_id ⇒ 后端 422',
  );
  check(
    '风险弹窗：编辑用记录自身的 project_id（记录优先于传入的）',
    /fixedProjectId\s*=\s*record\?\.project_id\s*\?\?\s*projectId/.test(source),
    '编辑时没有用记录自身的 project_id ⇒ 会把记录挂到别的项目上',
  );
  check(
    '风险弹窗：锁定时**不加**只读提示文字',
    !/当前项目|不可修改/.test(source),
    '加了只读提示文字（issue 明确不要）',
  );
}

/* -------------------------------------------------------------------------- */
/* ④ 风险列表：把 projectId 传给弹窗                                               */
/* -------------------------------------------------------------------------- */
console.log('④ 风险列表：把 projectId / projectName 传给弹窗（issue #621 · #659）');
{
  const list = stripComments(read('frontend/src/components/pm/risk/RiskListView.tsx'));

  check(
    'RiskListView：把 projectId 传给 RiskModalForm',
    /<RiskModalForm[\s\S]{0,400}?projectId=\{projectId\}/.test(list),
    '列表页没把 projectId 传下去 ⇒ 弹窗不知道自己在项目详情页签里',
  );
  check(
    'RiskListView：把 projectName 传给 RiskModalForm（显示项目名）',
    /<RiskModalForm[\s\S]{0,400}?projectName=\{projectName\}/.test(list),
    '列表页没把 projectName 传下去 ⇒ 「所属项目」只能显示裸 id',
  );
}

/* -------------------------------------------------------------------------- */
/* ⑤ 菜单页不受影响                                                              */
/* -------------------------------------------------------------------------- */
console.log('⑤ 菜单页（/pm/task · /pm/risk）：不传 projectId ⇒ 行为不变（issue #621）');
{
  const taskWorkspace = stripComments(
    read('frontend/src/components/pm/task/TaskWorkspace.tsx'),
  );
  const riskWorkspace = stripComments(
    read('frontend/src/components/pm/risk/RiskWorkspace.tsx'),
  );
  const taskPage = stripComments(read('frontend/src/pages/module_pm/task/index.tsx'));
  const riskPage = stripComments(read('frontend/src/pages/module_pm/risk/index.tsx'));

  check(
    '任务菜单页：`<TaskWorkspace />` **不传** projectId',
    /<TaskWorkspace\s*\/>/.test(taskPage) &&
      !/projectId/.test(taskPage),
    '菜单页传了 projectId ⇒ 独立页也会隐藏「所属项目」⇒ 用户没法选项目',
  );
  check(
    '风险菜单页：`<RiskWorkspace />` **不传** projectId',
    /<RiskWorkspace\s*\/>/.test(riskPage) && !/projectId/.test(riskPage),
    '菜单页传了 projectId ⇒ 独立页也会隐藏「所属项目」⇒ 用户没法选项目',
  );
  check(
    'TaskWorkspace：projectId 只是往下传（不自己造默认值）',
    /projectId=\{projectId\}/.test(taskWorkspace),
    '工作台没把 projectId 传给视图 ⇒ 详情页里的弹窗不知道当前项目',
  );
  check(
    'RiskWorkspace：projectId 只是往下传（不自己造默认值）',
    /projectId=\{projectId\}/.test(riskWorkspace) ||
      !/projectId/.test(riskWorkspace),
    '工作台不该自己造 projectId（菜单页没有「当前项目」这回事）',
  );
}

/* -------------------------------------------------------------------------- */
/* ⑥ 后端契约零改动                                                              */
/* -------------------------------------------------------------------------- */
console.log('⑥ 后端契约：services/api/pm/{task,risk}.ts 一行未改（issue #621）');
{
  const taskService = read('frontend/src/services/api/pm/task.ts');
  const riskService = read('frontend/src/services/api/pm/risk.ts');

  check(
    '任务服务层里 `project_id` 照旧（必填）',
    taskService.includes('project_id'),
    '任务服务层里没有 project_id ⇒ 后端契约被动过',
  );
  check(
    '风险服务层里 `project_id` 照旧（必填）',
    riskService.includes('project_id'),
    '风险服务层里没有 project_id ⇒ 后端契约被动过',
  );
}

/* -------------------------------------------------------------------------- */
/* ⑦ 共享组件：锁定的「所属项目」只有一份口径                                        */
/* -------------------------------------------------------------------------- */
console.log('⑦ 共享组件 LockedProjectSelect：disabled + 显示项目名 + 值仍是 id（issue #659）');
{
  const shared = stripComments(
    read('frontend/src/components/pm/LockedProjectSelect.tsx'),
  );

  check(
    '共享组件存在（三个弹窗共用一份口径）',
    shared.includes('LockedProjectSelect'),
    '共享组件不见了 ⇒ 三个弹窗各写一份 ⇒ 迟早漂',
  );
  check(
    '共享组件：字段名仍是 `project_id`（表单值 = id，提交形状不变）',
    /name="project_id"/.test(shared),
    '字段名变了 ⇒ 提交载荷的形状变了 ⇒ 后端 422',
  );
  check(
    '共享组件：不可操作（disabled ⇒ 灰底、点不开、搜不了）',
    /disabled:\s*true/.test(shared),
    '没 disabled ⇒ 用户能改「所属项目」⇒ 记录会挂到别的项目上',
  );
  check(
    '共享组件：显示的是**项目名**（不是裸 id）',
    /label:\s*projectName/.test(shared),
    '显示的是裸 id ⇒ 人看不懂这一栏是哪个项目',
  );
  check(
    '共享组件：值仍是那个 id（选项的 value）',
    /value:\s*projectId/.test(shared),
    '选项的 value 不是 id ⇒ 表单里存的是名字 ⇒ 提交形状变了',
  );
}

/* ---------------------------------------------------------------------------------------- */
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「项目详情页签的所属项目（显示但不可操作）」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(
  `✅ 「项目详情页签的所属项目（显示但不可操作）」的验收断言全部通过（${passed} 项）`,
);
