/**
 * **甘特视图的操作入口**（issue #417）—— **静态断言**（不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * issue #417 的验收标准里有几条是**「不许回退」**的，而且**回退了也不会有编译错误**：
 *
 * 1. **甘特左表格要有「详情」按钮**（与列表操作列同名同序：详情 / 编辑 / 删除）
 *    ⇒ 少了它 ⇒ 甘特里没有详情入口（退回 issue #375 之前的形态）；
 * 2. **顺序不许乱**（详情在前）⇒ 只读入口在前、写操作在后（与 `useCrudColumns` 同一口径）；
 * 3. **详情入口要按权限门控**（沿用**已有的** `…:query`）
 *    ⇒ 不门控 ⇒ 只读角色也会看到入口；**新造权限码** ⇒ 没人有这个码 ⇒ 入口点不开；
 * 4. **点条形开详情不许退化**（issue #375）⇒ 两处入口必须是**同一个**抽屉；
 * 5. **按钮观感与列表一致**（主色文字 / 无边框 / hover 浅色底 / 危险项错误色）
 *    ⇒ 且**颜色来自 antd token**（写死色值 ⇒ 暗色主题下瞎掉）；
 * 6. **删除二次确认的文案与按钮语义**与列表**逐字一致**
 *    ⇒ ⇒ 两边**必须共用同一份常量**（各写各的 ⇒ 迟早走偏）。
 *
 * ## 断言的都是**结构**，不是**长相**
 *
 * 像素 / 观感由 Playwright（`frontend/e2e/pm-task-gantt.spec.ts`）与人眼负责；
 * 这里钉的是**改回去不会有编译错误**的那几条。
 *
 * 用法：
 *   node scripts/e2e/gantt-actions.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  chart: 'frontend/src/components/pm/gantt/GanttChart.tsx',
  css: 'frontend/src/components/pm/gantt/gantt.css',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  crud: 'frontend/src/components/CrudTable/index.tsx',
  crudText: 'frontend/src/components/CrudTable/deleteConfirmText.ts',
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  drawer: 'frontend/src/components/pm/task/TaskDetailDrawer.tsx',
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
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释
 *    （比如「这里**不**写输入框」）⇒ 直接 `includes('Input')` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

// ───────────── ① 甘特左表格的操作列：详情 / 编辑 / 删除（同名同序）─────────────
console.log('① 甘特操作列：有「详情」按钮 · 顺序 详情 / 编辑 / 删除 · 与列表同名同序');
{
  const chart = stripComments(read(FILES.chart));

  check(
    'GanttChart：行操作类型里有「detail」',
    /export type GanttRowAction\s*=\s*'detail'\s*\|\s*'edit'\s*\|\s*'delete'/.test(
      chart,
    ),
    'GanttRowAction 里没有 detail ⇒ 操作列点不出详情',
  );
  check(
    'GanttChart：操作权限里有 canDetail（详情入口要门控）',
    /export interface GanttActionPermissions\s*\{[\s\S]*?canDetail:\s*boolean/.test(
      chart,
    ),
    'GanttActionPermissions 里没有 canDetail ⇒ 详情入口没法按权限门控',
  );
  check(
    'GanttChart：操作列渲染了「详情」按钮（data-pm-action="detail"）',
    /data-pm-action="detail"[^>]*>详情</.test(chart),
    '操作列没有「详情」按钮 ⇒ 甘特里没有详情入口（issue #417 验收标准甲）',
  );

  /*
    ⚠️ **顺序**：只读入口在前、写操作在后 ⇒ 与 `useCrudColumns`（列表）同一个口径。
    ⇒ 断言三个按钮在源码里的**出现次序**。
  */
  const detailAt = chart.indexOf('data-pm-action="detail"');
  const editAt = chart.indexOf('data-pm-action="edit"');
  const deleteAt = chart.indexOf('data-pm-action="delete"');
  check(
    'GanttChart：三个按钮的顺序是 详情 → 编辑 → 删除',
    detailAt > -1 && editAt > detailAt && deleteAt > editAt,
    `顺序不对（详情 ${detailAt} / 编辑 ${editAt} / 删除 ${deleteAt}）⇒ 与列表操作列不一致`,
  );
  check(
    'GanttChart：详情按钮**不带**危险色 class（危险项只有「删除」）',
    /class="pm-gantt-action" data-pm-action="detail"/.test(chart),
    '「详情」被当成危险项了 ⇒ 观感与列表不一致',
  );
  check(
    'GanttChart：删除按钮带危险色 class（pm-gantt-action--danger）',
    /pm-gantt-action--danger" data-pm-action="delete"/.test(chart),
    '「删除」没有危险色 ⇒ 观感与列表不一致',
  );
}

// ───────────── ② 详情入口：权限门控 + 复用同一个抽屉 ─────────────
console.log('② 详情入口：权限用已有的 `…:query` · 没权限不给入口 · 与点条形同一个抽屉');
{
  const gantt = stripComments(read(FILES.gantt));

  check(
    'TaskGantt：详情入口的权限码是**已有的** `module_pm_project:pm_task:query`',
    /canOpenDetail = access\.hasPermission\('module_pm_project:pm_task:query'\)/.test(
      gantt,
    ),
    '详情入口没用 query ⇒ 与列表/看板口径不一致（或新造了权限码）',
  );
  check(
    'TaskGantt：把详情权限传给了图表（canDetail={canOpenDetail}）',
    /canDetail=\{canOpenDetail\}/.test(gantt),
    '没把 canDetail 传给 GanttChart ⇒ 操作列永远没有「详情」按钮',
  );
  check(
    'TaskGantt：「详情」动作会打开详情抽屉（setDetailRecord）',
    /action === 'detail'[\s\S]{0,200}?setDetailRecord\(/.test(gantt),
    '「详情」动作没有开抽屉 ⇒ 点了没反应',
  );
  check(
    'TaskGantt：详情抽屉渲染了（复用现有的 TaskDetailDrawer）',
    gantt.includes('<TaskDetailDrawer'),
    '甘特没挂详情抽屉 ⇒ 点「详情」什么都不会发生',
  );
  /*
    ⚠️ **点条形不许退化**（issue #375）⇒ 两处入口都还在。
  */
  check(
    'TaskGantt：点条形仍能开详情（onTaskBarClick 还在）',
    /onTaskBarClick=\{canOpenDetail \? handleBarClick : undefined\}/.test(gantt),
    '点条形开详情被这次改动弄坏了 ⇒ issue #375 的行为退化',
  );
  check(
    'TaskGantt：渲染了 <TaskDetailDrawer（复用现有的抽屉，不新建）',
    gantt.includes('<TaskDetailDrawer'),
    '甘特没有挂详情抽屉 ⇒ 点条形什么都不会发生',
  );
}

// ───────────── ③ 按钮观感：antd 链接按钮（token 变量，不写死颜色）─────────────
console.log('③ 按钮观感：主色文字 · 无边框 · hover 浅色底 · 危险项错误色（颜色来自 token）');
{
  const css = read(FILES.css);
  const chart = stripComments(read(FILES.chart));

  check(
    'gantt.css：操作按钮用 `var(--pm-gantt-link)`（主色文字）',
    /color:\s*var\(--pm-gantt-link\)/.test(css),
    '按钮文字色不是链接色 ⇒ 与列表操作列不一致',
  );
  check(
    'gantt.css：hover 有浅色底（var(--pm-gantt-link-hover-bg)）',
    /background:\s*var\(--pm-gantt-link-hover-bg\)/.test(css),
    'hover 没有浅色底 ⇒ 与列表操作列不一致',
  );
  check(
    'gantt.css：操作按钮**无边框**',
    /\.pm-gantt-root \.pm-gantt-action\s*\{[^}]*border:\s*none/.test(css),
    '操作按钮有边框 ⇒ 与 antd 的链接按钮不一致',
  );
  check(
    'gantt.css：危险项用错误色（var(--pm-gantt-error)）',
    /\.pm-gantt-action--danger\s*\{[^}]*color:\s*var\(--pm-gantt-error\)/.test(css),
    '危险项没用错误色 ⇒ 与列表操作列不一致',
  );
  check(
    'gantt.css：操作按钮的样式里**没有写死的色值**',
    !/\.pm-gantt-root \.pm-gantt-action[^{]*\{[^}]*#[0-9a-fA-F]{3,8}/.test(css) &&
      !/\.pm-gantt-root \.pm-gantt-action[^{]*\{[^}]*rgba?\(/.test(css),
    '操作按钮里写死了颜色 ⇒ 暗色主题下会瞎掉',
  );
  check(
    'GanttChart：注入了 --pm-gantt-link（colorLink）',
    /'--pm-gantt-link':\s*token\.colorLink/.test(chart),
    '没有把 antd 的链接色注成 CSS 变量 ⇒ 按钮颜色无处可取',
  );
  check(
    'GanttChart：注入了 --pm-gantt-link-hover-bg（浅色底）',
    /'--pm-gantt-link-hover-bg':\s*token\.colorPrimaryBg/.test(chart),
    '没有注入 hover 底色变量 ⇒ 按钮的 hover 底色不是 token 来的',
  );
  /*
    ⚠️ **列表那一侧也要给同样的 hover 底色** ⇒ 两边才真的「一致」。
  */
  check(
    'CrudTable：列表操作列的链接按钮也给了 hover 底色（--ant-btn-bg-color-hover）',
    /'--ant-btn-bg-color-hover':\s*token\.colorPrimaryBg/.test(
      stripComments(read(FILES.crud)),
    ),
    '列表那一侧没有 hover 底色 ⇒ 甘特与列表 hover 时观感不一致',
  );
  check(
    '两边用的是**同一个** token（不许一个浅灰一个浅蓝）',
    /'--pm-gantt-link-hover-bg':\s*token\.colorPrimaryBg/.test(chart) &&
      /'--ant-btn-bg-color-hover':\s*token\.colorPrimaryBg/.test(
        stripComments(read(FILES.crud)),
      ),
    '两边的 hover 底色不是同一个 token ⇒ 观感不一致',
  );
}

// ───────────── ④ 删除二次确认：两边共用同一份常量 ─────────────
console.log('④ 删除二次确认：标题 / 内容 / 危险按钮「删除」+「取消」—— 两边共用一份常量');
{
  const text = stripComments(read(FILES.crudText));
  const crud = stripComments(read(FILES.crud));
  const gantt = stripComments(read(FILES.gantt));

  check(
    '共用常量文件存在（deleteConfirmText.ts）',
    fs.existsSync(path.join(ROOT, FILES.crudText)),
    '共用常量文件没了 ⇒ 列表与甘特各写各的 ⇒ 文案迟早走偏',
  );
  check(
    '共用常量：标题是「确认删除该{实体名}?」',
    /deleteConfirmTitle[\s\S]*?确认删除该\$\{entityName\}\?/.test(text),
    '标题口径变了 ⇒ 与列表的老文案不一致',
  );
  check(
    '共用常量：内容带这一行的名字',
    /deleteConfirmContent[\s\S]*?删除后不可恢复/.test(text),
    '内容不带名字 ⇒ 用户不知道删的是哪一条',
  );
  check(
    '共用常量：确认按钮是「删除」、取消是「取消」',
    text.includes("'删除'") && text.includes("'取消'"),
    '按钮语义变了 ⇒ 与列表不一致',
  );
  check(
    'CrudTable：Popconfirm 的标题调共用常量',
    /title=\{deleteConfirmTitle\(entityName\)\}/.test(crud),
    '列表的 Popconfirm 标题没走共用常量 ⇒ 两边会走偏',
  );
  check(
    'CrudTable：Popconfirm 的确认按钮是危险的「删除」+「取消」',
    crud.includes('okText={DELETE_CONFIRM_OK_TEXT}') &&
      crud.includes('cancelText={DELETE_CONFIRM_CANCEL_TEXT}') &&
      /okButtonProps=\{\{ danger: true \}\}/.test(crud),
    '列表的删除确认按钮语义变了 ⇒ 与甘特不一致',
  );
  check(
    'TaskGantt：删除确认的标题调共用常量',
    /deleteConfirmTitle\('任务'\)/.test(gantt),
    '甘特的删除确认标题没走共用常量 ⇒ 与列表不一致',
  );
  check(
    'TaskGantt：删除确认的内容调共用常量（带任务名）',
    /deleteConfirmContent\(task\.title/.test(gantt),
    '甘特的删除确认内容没走共用常量 ⇒ 与列表不一致',
  );
  check(
    'TaskGantt：删除确认的按钮语义与列表一致（危险的「删除」+「取消」）',
    gantt.includes('okText: DELETE_CONFIRM_OK_TEXT') &&
      gantt.includes('cancelText: DELETE_CONFIRM_CANCEL_TEXT') &&
      /okButtonProps:\s*\{\s*danger:\s*true\s*\}/.test(gantt),
    '甘特的删除确认按钮语义与列表不一致',
  );
  check(
    'TaskListView：删除确认的内容带任务名（与甘特同一句）',
    /deleteContent:\s*\(record\)\s*=>\s*deleteConfirmContent\(/.test(
      stripComments(read(FILES.list)),
    ),
    '列表的删除确认内容没带任务名 ⇒ 与甘特不一致',
  );
}

// ───────────── ⑤ 抽屉文案：视图无关 ─────────────
console.log('⑤ 详情抽屉：顶部提示**视图无关**（三个视图里都读得通）');
{
  const drawer = stripComments(read(FILES.drawer));

  check(
    'TaskDetailDrawer：顶部标注「数据来自当前视图快照」',
    drawer.includes('数据来自当前视图快照'),
    '顶部还写死「列表快照」⇒ 在甘特里读着别扭',
  );
  check(
    'TaskDetailDrawer：顶部**不再**写「数据来自列表快照」',
    !drawer.includes('数据来自列表快照'),
    '还留着「列表快照」⇒ 文案没改成视图无关',
  );
  check(
    'TaskDetailDrawer：说明里写「所在视图（列表 / 看板 / 甘特）」',
    drawer.includes('所在视图（列表 / 看板 / 甘特）'),
    '说明里还是「列表 / 看板」⇒ 在甘特里读着别扭',
  );
  check(
    'TaskDetailDrawer：刷新后的说明写「其他视图仍是各自取数时的那一份」',
    drawer.includes('其他视图仍是各自取数时的那一份'),
    '刷新后的说明还写「列表 / 看板」⇒ 在甘特里读着别扭',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 甘特操作入口的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 甘特操作入口的验收断言全部通过（${passed} 项）`);
