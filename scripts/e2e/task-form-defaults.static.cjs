/**
 * 任务弹窗的**默认值 + 预估工时自动算 + 评审人移除**（issue #365）
 * 与**编辑时保留历史预估工时**（issue #376）的**结构断言**
 * —— **静态断言**（不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一单的五条验收标准里，有几条**回退了也不会有编译错误**：
 *
 * 1. **默认值必须是线上码** —— 类型 `feature` / 状态 `todo` / 优先级 `P3`
 *    ⇒ 写成中文（`功能` / `待办` / `低`）**照样能编译**、照样能提交
 *    ⇒ 但后端不认中文 ⇒ 提交出去就是 422（或者更糟：静默存成别的意思）；
 * 2. **预估工时要自动算** —— 公式是 `(截止 - 开始 + 1) × 8`（**含首尾**）
 *    ⇒ 少那个 `+ 1`（变成 9 天 = 72 小时）**照样能编译**；
 * 3. **新增时预估工时只读** —— 去掉 `readOnly` **照样能编译** ⇒ 人又手填了一遍；
 * 4. **弹窗里不许有「评审人」** —— 留一个**隐藏**的字段（`hidden` / `display: none`）
 *    ⇒ 验收标准第 6 条（「弹窗里没有该 label」）就破了；
 * 5. **当前项目只预填一次** —— 两个入口（独立页 / 项目详情页的页签）
 *    口径必须**一样** ⇒ 漏传一个 ⇒ 同一个功能两个样子。
 *
 * ⇒ 这里钉的是**结构**（改回去不会有编译错误的那几条）；
 *   **长相**（默认显示成中文、算出来的数字对不对）由 vitest 浏览器模式与
 *   Playwright 负责（见 `frontend/src/components/pm/task/TaskModalForm.test.tsx`
 *   与 `frontend/e2e/pm-task.spec.ts`）。
 *
 * ## issue #376 新增的那几条（编辑态）
 *
 * 6. **编辑态不自动覆盖** —— 自动回填的副作用里没有「编辑就跳过」这一句
 *    ⇒ **照样能编译** ⇒ 人手工填过的历史工时又被覆盖了；
 * 7. **编辑态可手改** —— 只读与否没跟着新增/编辑走 ⇒ **照样能编译**
 *    ⇒ 用户永远改不了工时。
 *
 * 用法：
 *   node scripts/e2e/task-form-defaults.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  modal: 'frontend/src/components/pm/task/TaskModalForm.tsx',
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  service: 'frontend/src/services/api/pm/task.ts',
};

/**
 * 默认值用的**线上码**（后端种子数据里的真实值）。
 *
 * ⚠️ **不是中文** —— 后端只认码 ⇒ 断言的就是这三个码本身。
 */
const DEFAULT_CODES = {
  type: 'feature',
  status: 'todo',
  priority: 'P3',
};

/**
 * 默认值**不许**写成中文（写中文 ⇒ 后端不认 ⇒ 提交就 422）。
 *
 * ⚠️ 这三个词在**注释**里是允许出现的（「类型 `feature`(功能)」这种说明）
 *    ⇒ 断言前**先去掉注释**。
 */
const FORBIDDEN_CHINESE_DEFAULTS = ['功能', '待办'];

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
 *    （比如「类型 `feature`(功能)」）⇒ 直接 `includes('功能')` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

// ───────────────────── ① 默认值：三个线上码 ─────────────────────
console.log('① 默认值：类型 / 状态 / 优先级用的是**线上码**（不是中文）');
{
  const source = stripComments(read(FILES.modal));

  check(
    `TaskModalForm：类型默认值是 \`${DEFAULT_CODES.type}\``,
    new RegExp(`DEFAULT_TYPE_CODE\\s*=\\s*'${DEFAULT_CODES.type}'`).test(source),
    `默认值常量不是 ${DEFAULT_CODES.type} ⇒ 类型/状态/优先级的默认值跑偏了`,
  );
  check(
    `TaskModalForm：状态默认值是 \`${DEFAULT_CODES.status}\``,
    new RegExp(`DEFAULT_STATUS_CODE\\s*=\\s*'${DEFAULT_CODES.status}'`).test(
      source,
    ),
    `默认值常量不是 ${DEFAULT_CODES.status} ⇒ 状态默认值跑偏了`,
  );
  check(
    `TaskModalForm：优先级默认值是 \`${DEFAULT_CODES.priority}\``,
    new RegExp(
      `DEFAULT_PRIORITY_CODE\\s*=\\s*'${DEFAULT_CODES.priority}'`,
    ).test(source),
    `默认值常量不是 ${DEFAULT_CODES.priority} ⇒ 优先级默认值跑偏了`,
  );

  for (const word of FORBIDDEN_CHINESE_DEFAULTS) {
    check(
      `TaskModalForm：代码里没有把默认值写成中文「${word}」`,
      !source.includes(`'${word}'`) && !source.includes(`"${word}"`),
      `默认值写成了中文「${word}」⇒ 后端只认线上码 ⇒ 提交就 422`,
    );
  }

  check(
    'TaskModalForm：默认值是通过 `defaultFormValues` 铺进表单的',
    source.includes('defaultFormValues') &&
      source.includes('initialValues={initialValues}'),
    '默认值没走 initialValues ⇒ 打开弹窗还是空的',
  );
  check(
    'TaskModalForm：负责人默认值是**当前登录用户**',
    /assignee_id:\s*params\.currentUserId/.test(source),
    '负责人默认值不是当前登录用户 ⇒ 每个人都要手选一次负责人',
  );
  check(
    'TaskModalForm：当前登录用户取自 `initialState.currentUser`',
    source.includes('initialState?.currentUser'),
    '没取当前登录用户 ⇒ 负责人默认值拿不到',
  );
}

// ───────────────────── ② 预估工时：自动算 + 只读 ─────────────────────
console.log('② 预估工时：按计划起止自动算（含首尾 × 8）· 新增态只读 / 编辑态可手改');
{
  const source = stripComments(read(FILES.modal));

  check(
    'TaskModalForm：一天按 8 小时算（`HOURS_PER_DAY = 8`）',
    /HOURS_PER_DAY\s*=\s*8/.test(source),
    '不是每天 8 小时 ⇒ 算出来的工时跟人预期对不上',
  );
  check(
    'TaskModalForm：天数**含首尾**（`dueDay - startDay + 1`）',
    /dueDay\s*-\s*startDay\s*\+\s*1/.test(source),
    '少了那个 `+ 1` ⇒ 8/1→8/10 会算成 72 小时（应为 80）',
  );
  check(
    'TaskModalForm：算出来的是天数 × 8（`days * HOURS_PER_DAY`）',
    /days\s*\*\s*HOURS_PER_DAY/.test(source),
    '工时不是天数 × 8 ⇒ 公式跑偏了',
  );
  check(
    'TaskModalForm：只填一个日期 ⇒ 不算（留空）',
    /if\s*\(!start\s*\|\|\s*!due\)\s*return undefined/.test(source),
    '只填一个日期也去算 ⇒ 半个区间会算出一个没意义的工时',
  );
  check(
    'TaskModalForm：有个 `AutoEstimateHours` 组件盯着「计划起止」回填',
    source.includes('AutoEstimateHours') &&
      source.includes('Form.useWatch') &&
      source.includes('setFieldsValue'),
    '没有自动回填 ⇒ 预估工时永远是空的',
  );

  // ⭐ **issue #376**：编辑态**不自动覆盖**（保留行里的原值）——
  //    改回去不会有编译错误 ⇒ 用结构断言钉住。
  check(
    'TaskModalForm：编辑态**不自动覆盖**预估工时（保留原值）',
    /if\s*\(\s*editing\s*\)\s*return/.test(source),
    '编辑态也自动回填 ⇒ 人手工填过的历史工时会被覆盖 ⇒ 拍板不许这样',
  );
  check(
    'TaskModalForm：自动回填组件拿得到「是不是编辑态」',
    /<AutoEstimateHours\s+editing=\{editing\}/.test(source),
    '自动回填组件没拿到编辑态 ⇒ 没法区分新增/编辑',
  );
  check(
    'TaskModalForm：`editing` 是按「行里有没有 id」判的',
    /const\s+editing\s*=\s*taskId\s*!=\s*null/.test(source),
    '编辑态不是按行的 id 判的 ⇒ 新增/编辑分不开',
  );

  // 预估工时那个数字框：**新增态只读 · 编辑态可手改**（issue #376）
  const estimateBlock = /name="estimate_hours"[\s\S]{0,600}?\/>/.exec(source);
  check(
    'TaskModalForm：「预估工时」**新增态只读 / 编辑态可手改**',
    Boolean(estimateBlock) && /readOnly:\s*!\s*editing/.test(estimateBlock[0]),
    '预估工时的只读与否没跟着新增/编辑走 ⇒ 编辑时用户永远改不了工时',
  );
  check(
    'TaskModalForm：「实际工时」还是能手填的（不许一起锁死）',
    !/name="actual_hours"[\s\S]{0,600}?readOnly:\s*true/.test(source),
    '实际工时被锁成只读了 ⇒ 录不了真实工时',
  );
}

// ───────────────────── ③ 评审人：弹窗里整个去掉 · 原值保留 ─────────────────────
console.log('③ 评审人：弹窗里没有这个字段 · 但编辑保存时原值不许丢');
{
  const source = stripComments(read(FILES.modal));

  check(
    'TaskModalForm：表单里**没有** `reviewers` 这个字段',
    !/name="reviewers"/.test(source),
    '表单里还有 reviewers 字段 ⇒ 弹窗里还是有「评审人」这一项',
  );
  check(
    'TaskModalForm：弹窗里**没有**「评审人」这个 label',
    !source.includes('评审人'),
    '还留着「评审人」的 label ⇒ 验收标准第 6 条破了',
  );
  check(
    'TaskModalForm：提交时**仍然带上** reviewers（编辑时是行里的原值）',
    /reviewers:\s*reviewers\s*\?\?\s*null/.test(source),
    '载荷里没有 reviewers ⇒ 编辑保存一次就把原值清空了',
  );
  check(
    'TaskModalForm：编辑时把行里的 reviewers 带回去',
    source.includes('record?.reviewers'),
    '编辑时没带行里的 reviewers ⇒ 原值会丢',
  );
}

// ───────────────────── ④ 当前项目：两个入口口径一致 ─────────────────────
console.log('④ 所属项目：默认当前项目 · 独立任务页不预填');
{
  const modal = stripComments(read(FILES.modal));
  const list = stripComments(read(FILES.list));
  const gantt = stripComments(read(FILES.gantt));

  check(
    'TaskModalForm：有一个 `projectId` 入参（当前项目）',
    /projectId\??:\s*number/.test(modal),
    '没有 projectId 入参 ⇒ 弹窗不知道「当前项目」是谁',
  );
  check(
    'TaskModalForm：新增时用当前项目预填「所属项目」',
    /project_id:\s*params\.projectId/.test(modal),
    '默认值里没有 project_id ⇒ 「所属项目」不会被预填',
  );
  check(
    'TaskModalForm：编辑态用行里的项目（不用默认值）',
    modal.includes('toFormValues(record)'),
    '编辑态没走 toFormValues ⇒ 编辑时项目会被默认值盖掉',
  );
  check(
    'TaskListView：把当前项目传给弹窗',
    list.includes('projectId={projectId}'),
    '列表视图没传 projectId ⇒ 项目详情页里新增任务不会预填项目',
  );
  check(
    'TaskGantt：把当前项目传给弹窗（与列表视图同一口径）',
    gantt.includes('projectId={projectId}'),
    '甘特视图没传 projectId ⇒ 同一个功能两个样子',
  );
}

// ───────────────────── ⑤ 后端契约零改动 ─────────────────────
console.log('⑤ 后端契约：services/api/pm/task.ts 一行未改');
{
  const service = read(FILES.service);

  check(
    '服务层里没有 `date_range`（范围框是纯前端字段）',
    !service.includes('date_range'),
    '服务层里出现 date_range ⇒ 后端契约被改了',
  );
  check(
    '服务层里 `estimate_hours` 照旧',
    service.includes('estimate_hours'),
    '服务层里没有 estimate_hours ⇒ 预估工时提交不上去',
  );
  check(
    '服务层里 `reviewers` 照旧（弹窗里不显示，后端契约不删）',
    service.includes('reviewers'),
    '服务层里没有 reviewers ⇒ 编辑保存会把后端那一列弄丢',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 任务弹窗默认值/预估工时的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 任务弹窗默认值/预估工时的验收断言全部通过（${passed} 项）`);
