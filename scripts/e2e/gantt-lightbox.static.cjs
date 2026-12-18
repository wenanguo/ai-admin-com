/**
 * **甘特视图不许弹 dhtmlx 自带的「任务编辑器」**（issue #422）—— **静态断言**。
 *
 * ## 为什么要有它
 *
 * dhtmlx 社区版的默认 config 里 `lightbox` / `drag_lightbox` /
 * `details_on_dblclick` **全是开的** ⇒ 我们只要**忘了关**，
 * 双击（左表格里的任务名）就会弹出一个带「保存 / 取消 / 删除」的编辑框
 * —— 而这类回退**不会有编译错误**，只能靠断言钉住。
 *
 * 另外两条也是「改回去不会有编译错误」的：
 *
 * 1. **抖动点击零写回**：`onBeforeTaskChanged` 里那一段「位移 < 8px ⇒
 *    取消这次改动」被删掉 ⇒ 按下抖一下就会改数据（dhtmlx 按天取整），
 *    而**没有任何报错**；
 * 2. **不许用 CSS 隐藏 `.gantt_cal_light`**（DOM 还在、键盘可达、还能被拖）
 *    ⇒ 必须从 **config** 上关掉。
 *
 * 像素 / 观感由 Playwright（`frontend/e2e/pm-task-gantt-lightbox.spec.ts`）
 * 与人眼负责；这里钉的是**结构**。
 *
 * 用法：
 *   node scripts/e2e/gantt-lightbox.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  chart: 'frontend/src/components/pm/gantt/GanttChart.tsx',
  spec: 'frontend/e2e/pm-task-gantt-lightbox.spec.ts',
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
 *    ⇒ 直接 `includes('...')` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

// ───────────── ① 自带编辑器：三个开关都在 config 上关掉 ─────────────
console.log('① 自带编辑器：details_on_dblclick / drag_lightbox 都关 · lightbox 区段清空');
{
  const chart = stripComments(read(FILES.chart));

  check(
    'GanttChart：details_on_dblclick 置 false（双击不许弹自带编辑器）',
    /inst\.config\.details_on_dblclick\s*=\s*false/.test(chart),
    'details_on_dblclick 没关 ⇒ 双击会弹 dhtmlx 自带的「任务编辑器」',
  );
  check(
    'GanttChart：drag_lightbox 置 false',
    /inst\.config\.drag_lightbox\s*=\s*false/.test(chart),
    'drag_lightbox 没关',
  );
  check(
    'GanttChart：lightbox 的区段清空（sections: []）',
    /inst\.config\.lightbox\s*=\s*\{\s*sections:\s*\[\]\s*\}/.test(chart),
    'lightbox 的区段没清空 ⇒ 自带编辑器里还有「描述 / 时间」表单',
  );
  check(
    'GanttChart：挂了 onBeforeLightbox ⇒ 一律不许开（键盘入口也堵住）',
    /attachEvent\(\s*'onBeforeLightbox'\s*,\s*\(\)\s*=>\s*false\s*\)/.test(chart),
    '没有 onBeforeLightbox 这道闸 ⇒ 键盘入口（ctrl+enter）还能弹自带编辑器',
  );
  check(
    'GanttChart：**没有**用 CSS 隐藏 .gantt_cal_light（必须从 config 关）',
    !/display:\s*none[^;]*gantt_cal_light|gantt_cal_light[^{]*\{[^}]*display:\s*none/.test(
      read(FILES.chart),
    ),
    '不许用 CSS 隐藏 .gantt_cal_light：DOM 还在、键盘可达、还可能被拖动',
  );
}

// ───────────── ② 抖动点击：零写回 ─────────────
console.log('② 抖动点击：位移小于阈值 ⇒ 取消这次改动（不改数据、不写回）');
{
  const chart = stripComments(read(FILES.chart));

  check(
    'GanttChart：有抖动阈值常量（DRAG_JITTER_PX）',
    /const DRAG_JITTER_PX\s*=\s*\d+/.test(chart),
    '没有抖动阈值 ⇒ 抖动与真拖拽分不开',
  );
  check(
    'GanttChart：onBeforeTaskChanged 里按位移取消这次改动',
    /attachEvent\(\s*'onBeforeTaskChanged'[\s\S]{0,600}?isJitterPress/.test(
      chart,
    ),
    'onBeforeTaskChanged 里没有「抖动 ⇒ 取消」⇒ 抖一下就会改数据',
  );
  check(
    'GanttChart：onAfterTaskDrag 里「日期没变 ⇒ 不写回」（兜底）',
    /sameChange\(snapshot\.before,\s*change\)\)\s*return/.test(chart),
    'onAfterTaskDrag 没有「日期没变就不写回」的兜底',
  );
}

// ───────────── ③ e2e：四种姿势都有断言 ─────────────
console.log('③ e2e：单击 / 双击 / 抖动 / 真拖拽 四种姿势都有断言');
{
  const spec = read(FILES.spec);

  const cases = [
    ['单击条形', /单击任务条形/],
    ['双击条形', /双击任务条形/],
    ['双击左表格任务名', /双击左表格里的任务名/],
    ['抖动点击', /点击带轻微抖动/],
    ['真拖拽改期', /真拖拽改期/],
  ];
  for (const [label, re] of cases) {
    check(`e2e：有「${label}」的用例`, re.test(spec), `e2e 里找不到「${label}」`);
  }

  check(
    'e2e：断言了 dhtmlx 自带编辑器不存在（.gantt_cal_light）',
    /\.gantt_cal_light/.test(spec),
    'e2e 没有断言 .gantt_cal_light 不存在',
  );
  check(
    'e2e：断言了写回请求计数（PUT …/update/**）',
    /pm_task\/update|TASK_UPDATE_URL/.test(spec),
    'e2e 没有断言写回请求的条数',
  );
}

// ───────────── 汇总 ─────────────
console.log('');
if (failures.length > 0) {
  console.error(`✗ ${failures.length} 条断言失败：`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`✓ 全部 ${passed} 条断言通过（issue #422）`);
