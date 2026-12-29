/**
 * 甘特图组件 —— dhtmlx-gantt(Community Edition,MIT)的 **vanilla 封装**。
 *
 * ## 为什么是 vanilla 封装,而不是官方 React wrapper
 *
 * 官方 React wrapper 是**商业版**(npm 上的评估版带水印),不能进生产 ⇒
 * 只能自己拿 `init / parse / destructor` 这三步把 dhtmlx 包成 React 组件。
 *
 * ## 三条硬约束(都踩过坑)
 *
 * 1. **config 必须全部设完再 `init`**:dhtmlx 在 init 时建网格,之后再改
 *    `config.columns` 会被忽略(实测标题列被压成 90px)。
 * 2. **实例是全局的**:dhtmlx 导出的 `gantt` 是模块级单例,`destructor()`
 *    之后**不能再 init**(实测抛 `Cannot read properties of undefined`)⇒
 *    这里每次挂载都 `Gantt.getGanttInstance()` 拿一个**新实例**,卸载时
 *    销毁自己那一个。好处是卸载干净、多个测试之间互不污染。
 * 3. **模板返回的 HTML 不会被转义**:dhtmlx 直接把模板返回值塞进 DOM
 *    (实测 `<img onerror=alert(1)>` 原样执行)⇒ 模板里所有动态文本
 *    必须自己转义。
 *
 * ## 今天线为什么自己画
 *
 * 社区版**没有** `addMarker`(那是 Pro 的能力,实测 `addMarker` 是
 * `undefined`)⇒ 今天线用一条绝对定位的 div 画在时间轴上,位置由
 * `posFromDate` 换算。
 *
 * ## 左表格的宽度:自己算(不是 dhtmlx 算的)
 *
 * 社区版**没有**「网格 ↔ 时间轴」的分隔条(PRO 才有)⇒ 分隔条自己实现;
 * 宽度口径也自己算(见 `layout.ts`):
 * - **网格总宽跟着容器走**(容器窄 ⇒ 网格窄),但**标题列的最小宽度(160)
 *   优先保住** ⇒ 标题永远能看清任务名(以前被压成 `AIP...`,见 F1);
 * - dhtmlx 的网格宽度 = 各列宽度之和(实测:请求 320px 时它按列宽之和
 *   撑到 580px)⇒ 所以**列宽必须自己算准**,不能指望 `grid_width` 生效。
 *
 * ## 颜色从哪来(以及「不自己造字典」)
 *
 * 颜色**一律**是 antd token:组件用 `theme.useToken()` 取 token,注成
 * `--pm-gantt-*` CSS 变量,css 文件里只写 `var(--pm-gantt-*)` ⇒
 * 主题切换自动跟上,css 文件里没有一个色值。
 *
 * ⚠️ 变量挂在 **`document.documentElement`** 上(不是组件根元素):
 * dhtmlx 的 tooltip 挂在 `document.body` 下 ⇒ 挂在根元素上它拿不到,
 * tooltip 会永远是默认配色。
 *
 * **线上码 → 颜色的对照表只在 `gantt.css` 里**(按 `.pm-gantt-<线上码>`
 * 选择器写)。本文件**不造任何码表**:状态只把映射层给的
 * `statusCssClass(status_code)`(带线上码的 class)发出去,具体颜色由 css
 * 决定;优先级后端的线上码无从得知(规格也没要求语义色)⇒ 只发**中性**
 * 标签,文案查 `labels`,查不到回退线上码。
 */
import { theme } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import type {
  GanttStatic,
  GridColumn,
  Scales,
  SerializedTask,
  Task,
  ZoomLevel,
} from 'dhtmlx-gantt';
import { Gantt } from 'dhtmlx-gantt';
import 'dhtmlx-gantt/codebase/dhtmlxgantt.css';
import type React from 'react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import './gantt.css';
import type { ColumnWidths } from './layout';
import {
  COLUMN_SPECS,
  computeColumnWidths,
  computeGridWidth,
  maxGridWidth,
} from './layout';
import { GANTT_LOCALE_ZH } from './locale';
import type { GanttRow } from './mapping';
import {
  formatRange,
  isGroupRowId,
  isTaskRowId,
  statusCssClass,
} from './mapping';
import type { TaskDateChange } from './payload';

/** dhtmlx 的日期格式 —— 与后端契约一致(YYYY-MM-DD) */
const DATE_FORMAT = '%Y-%m-%d';

/** 「周」视图的刻度:上 month、下 week */
const WEEK_SCALES: Scales = [
  { unit: 'month', step: 1, format: '%F %Y' },
  { unit: 'week', step: 1, format: '%d' },
];

/** 缩放级别:日 / 周 / 月(默认落在「周」) */
const ZOOM_LEVELS: ZoomLevel[] = [
  {
    name: 'day',
    label: '日',
    scales: [{ unit: 'day', step: 1, format: '%m/%d' }],
  },
  { name: 'week', label: '周', scales: WEEK_SCALES },
  {
    name: 'month',
    label: '月',
    scales: [{ unit: 'month', step: 1, format: '%F %Y' }],
  },
];

/** 行操作:详情 / 编辑 / 删除（issue #417：与列表操作列同名同序） */
export type GanttRowAction = 'detail' | 'edit' | 'delete';

/** 操作列的权限(能不能渲染详情 / 编辑 / 删除按钮) */
export interface GanttActionPermissions {
  /**
   * 能不能看详情（**只读**入口）。
   *
   * ⚠️ 沿用**已有的** `module_pm_project:pm_task:query`
   *    （与列表 / 看板同一口径）⇒ **不新造权限码**。
   */
  canDetail: boolean;
  /** 能不能编辑 */
  canEdit: boolean;
  /** 能不能删除 */
  canDelete: boolean;
}

/**
 * 灌给 dhtmlx 的行:在 dhtmlx 的行之外带上负责人/状态/优先级与条形 class。
 *
 * 日期给**字符串**:`SerializedTask` 就是这个形态,dhtmlx 按
 * `config.date_format` 自己解析。
 */
interface GanttTaskData extends SerializedTask {
  /** 负责人显示名 */
  assignee?: string;
  /** 状态线上码 */
  status?: string;
  /** 优先级线上码 */
  priority?: string;
  /** 条形 class(映射层给的:带线上码,色值在 gantt.css) */
  css?: string;
}

/**
 * 一次拖动的快照:拖动**前**与拖动**后**的日期。
 *
 * 为什么两份都要:
 * - `before`:写回失败时回滚到这儿;
 * - `after`:写回还在飞的时候,数据刷新了也要**保住用户拖到的位置**
 *   (否则条形会先「弹回」旧位置,再在写回成功后跳回去 —— 闪一下)。
 */
interface DragSnapshot {
  /** 拖动前的日期 */
  before: TaskDateChange;
  /** 拖动后的日期(拖动结束时补上) */
  after?: TaskDateChange;
}

/** 命令式句柄:页面上的按钮直接调它 */
export interface GanttChartHandle {
  /** 回滚到拖动前的日期(写回失败时用,调用方不用知道旧日期) */
  revertTask(rowId: string): void;
  /** 切换缩放级别 */
  setZoom(level: 'day' | 'week' | 'month'): void;
  /** 时间轴自适应全部任务 */
  zoomToFit(): void;
  /** 滚到今天 */
  scrollToToday(): void;
}

/** 线上码 → 显示文案(页面用字典选项组装) */
export interface GanttChartLabels {
  /** 状态:线上码 → 显示文案 */
  status?: Record<string, string>;
  /** 优先级:线上码 → 显示文案 */
  priority?: Record<string, string>;
}

/**
 * **线上码 → 显示文案**的解析器（issue #663）。
 *
 * ⚠️ **为什么是「解析器」而不是一张表**：
 *    列模板是在 dhtmlx **init 时**建的（模板闭包把当时的 labels 固化了）
 *    ⇒ 字典后到时，模板里的那张表是**空的** ⇒ 状态/优先级永远回退成线上码。
 * ⇒ ⇒ 模板里改成**每次渲染都问一次**（问的是**最新**的字典）
 *    ⇒ `render()` 一次就够（不必重建网格、不必重建实例）。
 *
 * @param kind 状态还是优先级
 * @param code 线上码（空 ⇒ 分组行 ⇒ 「-」）
 */
export type GanttTextResolver = (
  kind: keyof GanttChartLabels,
  code?: string,
) => string;

/** 组件 props */
export interface GanttChartProps {
  /** 甘特行(项目/里程碑分组行 + 任务行) */
  data: GanttRow[];
  /** 只读(没有 update 权限)⇒ 不给拖、不给内联编辑 */
  readOnly?: boolean;
  /** 拖拽结束:行 id + 新的起止日期 */
  onTaskDragEnd?: (rowId: string, change: TaskDateChange) => void;
  /** 图表高度(px) */
  height?: number;
  /** 状态/优先级的显示文案(查不到就回退线上码) */
  labels?: GanttChartLabels;
  /**
   * **字典还在加载中**（issue #663）——
   *
   * ⇒ 状态/优先级两列显示「**-**」（**不是**线上码）
   * ⇒ ⇒ 避免一闪而过的 `todo` / `P3` 被当成真值。
   *
   * ⛔ 字典**失败**（或某个码查不到）时**回退显示线上码**（与列表视图一致）。
   */
  labelsLoading?: boolean;
  /** 行操作(编辑 / 删除)—— 行的 id 原样传出(任务行是 `t-{id}`) */
  onRowAction?: (action: GanttRowAction, rowId: string) => void;
  /** 能不能编辑(不能就不渲染「编辑」按钮) */
  canEdit?: boolean;
  /** 能不能删除(不能就不渲染「删除」按钮) */
  canDelete?: boolean;
  /**
   * **能不能看详情**（issue #417）—— 不能就不渲染「详情」按钮
   * （与列表口径一致：**没权限就不给入口**，不是 disabled）。
   */
  canDetail?: boolean;
  /**
   * **单击条形** ⇒ 报出那一行的 id(issue #375)。
   *
   * ⚠️ **只有「点」才报**:拖拽(改日期)**不算** —— 判定用**拖拽快照**
   *    (`dragSnapshotsRef` 的 `before` / `after`),**不另造阈值机制**。
   * ⚠️ **分组行(项目/里程碑)不报**(人 2026-12-16 拍板):它们没有计划起止。
   */
  onTaskBarClick?: (rowId: string) => void;
}

/** 默认高度 */
const DEFAULT_HEIGHT = 520;

/**
 * **条形**的选择器(时间轴上的那根条)。
 *
 * ⚠️ **为什么不用 `[data-task-id]`**:dhtmlx 给**左表格的行**也打了
 *    `data-task-id` ⇒ 那样会把「点左表格里的任务名」也算成「点条形」。
 *    ⇒ 只认时间轴上的 `.gantt_task_line`。
 */
const BAR_SELECTOR = '.gantt_task_line[data-task-id]';

/**
 * **抖动阈值(px)**（issue #422）—— 指针按下到松开的位移不到这么多 ⇒ 算「点」。
 *
 * ⚠️ dhtmlx 的拖拽起手条件是「按住超过 50ms **或** 移动超过 20px」
 *    ⇒ 人手最自然的点击姿势（按下 → 抖一下 → 松手）**也会起一次拖拽**
 *    ⇒ 而 dhtmlx 是按**天**取整的（`round_dnd_dates`）⇒ 抖 1px 就能把
 *    任务挪一天 ⇒ 一次本该是「查看」的点击变成了改数据。
 *
 * ⇒ 本单把「抖动」判为「点」：**取消这次改动**（条形回原位、不写回）。
 * ⇒ 真拖拽（真的挪 ≥ 一个格子，≥ 40px）**不受影响**。
 */
const DRAG_JITTER_PX = 8;

/**
 * 这次交互是「抖动」吗（issue #422）。
 *
 * @param press 按下时记下的位置（没有 ⇒ 不判）
 * @param rowId 正在拖的行（与按下的行不是同一条 ⇒ 不判）
 * @param release 松开时的位置（没有 ⇒ 不判）
 */
function isJitterPress(
  press: { rowId: string; clientX: number; clientY: number } | null,
  rowId: string,
  release: { clientX: number; clientY: number } | null,
): boolean {
  if (!press || !release) return false;
  if (!press.rowId || press.rowId !== rowId) return false;
  const dx = Math.abs(release.clientX - press.clientX);
  const dy = Math.abs(release.clientY - press.clientY);
  return Math.max(dx, dy) < DRAG_JITTER_PX;
}

/** HTML 转义 —— dhtmlx 的模板不转义,动态文本必须自己转 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 标签的 HTML。
 *
 * `extraClass` 决定颜色:状态标签带**线上码** class(映射层给的
 * `statusCssClass` ⇒ `pm-gantt-in_progress`),颜色由 gantt.css 按这个
 * class 上色;优先级标签带中性 class(`pm-gantt-tag--neutral`)。
 */
function tagHtml(text: string, extraClass: string): string {
  return `<span class="pm-gantt-tag ${extraClass}">${escapeHtml(text)}</span>`;
}

/** Date → YYYY-MM-DD(缺值给空串) */
function toDateString(date?: Date): string {
  return date ? dayjs(date).format('YYYY-MM-DD') : '';
}

/**
 * 两份日期快照一样吗(「点 vs 拖」的判定用)。
 *
 * ⚠️ **缺一端就算「不一样」**:缺值意味着「没拖完 / 没拖过」⇒ 不能当成
 *    「拖了但没挪动」⇒ 宁可当作拖过(不开抽屉),也不误弹。
 */
function sameChange(a?: TaskDateChange, b?: TaskDateChange): boolean {
  if (!a || !b) return false;
  return (
    (a.start_date ?? '') === (b.start_date ?? '') &&
    (a.end_date ?? '') === (b.end_date ?? '')
  );
}

/**
 * 时间轴要显示的区间:[数据最早 ~ 今天 - 7 天, 数据最晚 ~ 今天 + 7 天]。
 *
 * 为什么固定区间:dhtmlx 默认按数据算区间(前后各留一截),**今天常常在
 * 区间外** ⇒ 今天线会贴在边上、看起来像坏了。固定区间把今天框进来,
 * 「今天线 / 滚到今天」才有意义。
 */
function computeRange(data: GanttRow[]): { start: Date; end: Date } {
  const today = dayjs().startOf('day');
  let min: Dayjs | null = null;
  let max: Dayjs | null = null;

  for (const row of data) {
    if (!row.start_date || !row.end_date) continue;
    const start = dayjs(row.start_date);
    const end = dayjs(row.end_date);
    if (!min || start.isBefore(min)) min = start;
    if (!max || end.isAfter(max)) max = end;
  }

  const from = min?.isBefore(today) ? min : today;
  const to = max?.isAfter(today) ? max : today;
  return {
    start: from.subtract(7, 'day').toDate(),
    end: to.add(7, 'day').toDate(),
  };
}

/**
 * 本周起点(以 **dhtmlx 自己的**周起点为准)。
 *
 * ⚠️ 不能用 dayjs 的 `startOf('week')`:dayjs 的周起点跟着 **locale** 走
 * (缺省周日、`dayjs/locale/zh-cn` 是周一),而仓库里别的文件 import 了
 * `dayjs/locale/zh-cn` ⇒ 同一份代码的「周锚点」会随 import 顺序变;
 * dhtmlx 的列却**总是**按 `config.start_on_monday`(默认 true ⇒ 周一)排
 * ⇒ 锚点必须跟 dhtmlx 一致,不能跟 dayjs 的 locale 走。
 *
 * 这里优先用 dhtmlx 自己的 `date.week_start()`(它读的就是
 * `config.start_on_monday`);拿不到时按同一个 config 推导。
 */
function weekStart(inst: GanttStatic, today: Dayjs): Dayjs {
  const dhtmlxWeekStart = inst.date?.week_start;
  if (typeof dhtmlxWeekStart === 'function') {
    return dayjs(dhtmlxWeekStart.call(inst.date, today.toDate())).startOf(
      'day',
    );
  }
  // 兜底:dhtmlx 的 config.start_on_monday(默认 true ⇒ 周一)
  const monday = inst.config.start_on_monday !== false;
  const offset = monday ? (today.day() + 6) % 7 : today.day();
  return today.subtract(offset, 'day').startOf('day');
}

/**
 * 今天在时间轴上的像素位置。
 *
 * `posFromDate` 给的是**所在列**的起点:日视图下就是今天零点,周/月
 * 视图下是本周/本月的起点 ⇒ 直接拿来画线会偏。这里按当前刻度单位算出
 * 今天在列内的比例,再插值到列宽里。
 */
function todayPosition(inst: GanttStatic, today: Dayjs): number {
  const unit = inst.getState().scale_unit;
  const base =
    unit === 'month'
      ? today.startOf('month')
      : unit === 'week'
        ? weekStart(inst, today)
        : today.startOf('day');
  const span =
    unit === 'month'
      ? base.add(1, 'month').diff(base, 'day')
      : unit === 'week'
        ? 7
        : 1;

  const basePos = inst.posFromDate(base.toDate());
  const nextPos = inst.posFromDate(base.add(span, 'day').toDate());
  const width = nextPos - basePos;
  if (width <= 0) return basePos;

  const ratio = Math.min(Math.max(today.diff(base, 'day') / span, 0), 1);
  return basePos + width * ratio;
}

/** 甘特行 → dhtmlx 的 task(分组行没有日期,dhtmlx 自己画汇总条) */
function toGanttTasks(data: GanttRow[]): GanttTaskData[] {
  return data.map((row) => {
    // 条形 class:**只发线上码 class**(映射层给的),颜色由 gantt.css 按
    // `.pm-gantt-<线上码>` 上色;分组行没有状态 ⇒ 不给 class,走 dhtmlx
    // 自己的汇总条配色
    const css =
      row.css ?? (row.status ? statusCssClass(row.status) : undefined);
    return {
      id: row.id,
      text: row.text,
      parent: row.parent,
      start_date: row.start_date,
      end_date: row.end_date,
      // 分组行默认展开:不然子任务在树里是收着的,页面上看不到行
      open: true,
      assignee: row.assignee,
      status: row.status,
      priority: row.priority,
      css,
    };
  });
}

export const GanttChart = forwardRef<GanttChartHandle, GanttChartProps>(
  function GanttChart(
    {
      data,
      readOnly = false,
      onTaskDragEnd,
      height = DEFAULT_HEIGHT,
      labels,
      labelsLoading = false,
      onRowAction,
      canEdit = false,
      canDelete = false,
      canDetail = false,
      onTaskBarClick,
    },
    ref,
  ) {
    const { token } = theme.useToken();
    const boxRef = useRef<HTMLDivElement | null>(null);
    const instRef = useRef<GanttStatic | null>(null);
    /** 拖动前后的日期快照:行 id → 快照(回滚用) */
    const dragSnapshotsRef = useRef(new Map<string, DragSnapshot>());
    /** 最新的 props:模板与事件回调都从这里读,避免重建实例 */
    const labelsRef = useRef<GanttChartLabels | undefined>(labels);
    /** 字典还在加载中?(issue #663：加载中那两列显示「-」) */
    const labelsLoadingRef = useRef<boolean>(labelsLoading ?? false);
    /** 操作列的权限(模板拿不到 React 闭包 ⇒ 存 ref) */
    const actionPermsRef = useRef<GanttActionPermissions>({
      canDetail,
      canEdit,
      canDelete,
    });
    /** 行操作回调(同样存 ref) */
    const onRowActionRef = useRef(onRowAction);
    /** 点条形的回调(同样存 ref) */
    const onBarClickRef = useRef(onTaskBarClick);
    /**
     * **按下条形那一刻的拖拽证据**(行 id + 那时的快照对象)。
     *
     * ⚠️ **为什么要在「按下」时记一份**(issue #375):
     *    拖拽快照(`dragSnapshotsRef`)是**长期存在**的 —— 拖完写回成功后它还留着
     *    (数据刷新时靠它把条形保持在用户拖到的位置,见下面那个 data 副作用)
     *    ⇒ **只看快照**的话,「拖过一次之后再点那条形」会被误判成「又是拖拽」
     *    ⇒ 详情抽屉**再也点不开**。
     *    ⇒ 按下时记一份快照**对象** ⇒ 点击时对比「换没换过」
     *    ⇒ 只有**本次交互**进过拖拽流程,才算拖拽。
     */
    const barPressRef = useRef<{
      rowId: string;
      snapshot: DragSnapshot | undefined;
      /** 按下时的指针位置(判「抖动」用,issue #422) */
      clientX: number;
      clientY: number;
    } | null>(null);
    /**
     * **松开时的指针位置**(判「抖动」用,issue #422)。
     *
     * ⚠️ 必须**比 dhtmlx 的 mouseup 处理更早**拿到位置
     *    (dhtmlx 的 mouseup 监听挂在 `document.body` 的**冒泡**阶段)
     *    ⇒ 我们的监听挂在 `document` 的**捕获**阶段 ⇒ 先到。
     */
    const releaseRef = useRef<{ clientX: number; clientY: number } | null>(
      null,
    );
    const readOnlyRef = useRef(readOnly);
    const onDragEndRef = useRef(onTaskDragEnd);
    /** 当前网格(左表格)总宽(px)—— 分隔条的位置与 dhtmlx 的 grid_width */
    const [gridWidth, setGridWidth] = useState(0);
    const gridWidthRef = useRef(0);
    /** 图表容器的宽度(px)—— 网格总宽跟着它走 */
    const containerWidthRef = useRef(0);
    /** 用户拖分隔条拖出来的网格宽(null = 跟着容器走) */
    const manualGridWidthRef = useRef<number | null>(null);
    /** 当前悬停的条形 tooltip(内容 + 位置) */
    const [tip, setTip] = useState<{
      text: string;
      from: string;
      to: string;
      x: number;
      y: number;
    } | null>(null);

    /** 把今天线挪到今天的位置(渲染/缩放之后都要重算) */
    const syncTodayLine = () => {
      const inst = instRef.current;
      const box = boxRef.current;
      if (!inst || !box) return;
      const area = box.querySelector<HTMLElement>('.gantt_data_area');
      if (!area) return;
      let line = box.querySelector<HTMLElement>('.pm-gantt-today');
      if (!line) {
        line = document.createElement('div');
        line.className = 'pm-gantt-today';
        area.appendChild(line);
      }
      line.style.left = `${todayPosition(inst, dayjs())}px`;
    };

    /**
     * 把「网格总宽」落到 dhtmlx 上。
     *
     * ⚠️ dhtmlx 的网格宽度 = **各列宽度之和**(实测:请求 320px 时它按
     * 列宽之和撑开)⇒ 必须**自己把列宽算准**,不能只设 `grid_width`。
     */
    const applyGridWidth = useCallback((target: number) => {
      const inst = instRef.current;
      if (!inst) return;
      const widths = computeColumnWidths(target);
      inst.config.columns = buildColumns(
        (kind, code) =>
          resolveText(labelsRef.current, labelsLoadingRef.current, kind, code),
        widths,
        actionPermsRef.current,
      );
      inst.config.grid_width = target;
      inst.setSizes();
      gridWidthRef.current = target;
      setGridWidth(target);
      syncTodayLine();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 最新的 props 同步到 ref(声明在最前面:挂载时初始化用的就是最新值)
    useEffect(() => {
      labelsRef.current = labels;
      labelsLoadingRef.current = labelsLoading ?? false;
      readOnlyRef.current = readOnly;
      onDragEndRef.current = onTaskDragEnd;
      onRowActionRef.current = onRowAction;
      onBarClickRef.current = onTaskBarClick;
      actionPermsRef.current = { canDetail, canEdit, canDelete };
    });

    // 挂载:建实例 → 设全部 config → 建缩放扩展 → init → 挂事件
    useEffect(() => {
      const box = boxRef.current;
      if (!box) return;

      // 每次挂载拿一个**新实例**:dhtmlx 导出的 gantt 是全局单例,
      // destructor 之后不能再 init(实测会抛)
      const inst = Gantt.getGanttInstance();
      instRef.current = inst;

      // 中文本地化:月份/星期名与 dhtmlx 自带文案
      //
      // ⚠️ API 是 `gantt.i18n.setLocale(locale)`,**不是** `gantt.setLocale`
      // (社区版的实例上没有那个方法,实测会抛 "setLocale is not a function";
      //  .d.ts 里那个 `setLocale` 声明在别的接口上)。
      // ⚠️ 必须在 init 之前:setLocale 只换 `gantt.locale`,刻度文案是
      // 渲染时按 locale 现算的 ⇒ init 之前换掉即可。
      inst.i18n.setLocale(GANTT_LOCALE_ZH);

      const containerWidth = box.clientWidth || 900;
      containerWidthRef.current = containerWidth;
      const target = computeGridWidth(containerWidth);

      // ⚠️ 顺序:config 必须全部设完再 init(dhtmlx 在 init 时建网格)
      //
      // ⭐ issue #663 **实测更正**：以前这里写着「之后再改 columns 会被忽略」
      // ⇒ ⇒ **对 cell 模板而言不准确**：init 之后**重建** `config.columns`
      //    再 `render()` ⇒ 单元格**确实会用新模板重画**
      //    （实测：模板闭包里换成新字典 ⇒ 状态列立刻变中文）
      // ⇒ ⇒ 字典后到时**可以**靠重建列模板刷新文案（见下面 labels 那个副作用）。
      inst.config.date_format = DATE_FORMAT;
      inst.config.columns = buildColumns(
        (kind, code) =>
          resolveText(labelsRef.current, labelsLoadingRef.current, kind, code),
        computeColumnWidths(target),
        actionPermsRef.current,
      );
      inst.config.scales = WEEK_SCALES;
      inst.config.row_height = 36;
      inst.config.scale_height = 44;
      inst.config.grid_width = target;
      // 时间轴上一列的最小宽度(格子太小刻度看不清)
      inst.config.min_column_width = 40;
      inst.config.readonly = readOnlyRef.current;
      inst.config.drag_move = !readOnlyRef.current;
      inst.config.drag_resize = !readOnlyRef.current;
      inst.config.drag_progress = false;
      inst.config.drag_links = false;
      inst.config.show_links = false;

      /**
       * **关掉 dhtmlx 自带的「任务编辑器」**（issue #422）。
       *
       * ⚠️ dhtmlx 社区版的默认 config 里这仨都是「开的」:
       *    `lightbox`（自带编辑器的区段:描述 / 时间 / 类型 / 截止日期）
       *    `drag_lightbox` / `details_on_dblclick` ⇒
       *    **双击条形就会弹出带「保存 / 取消 / 删除」的编辑框**
       *    （我们从来不用它 ⇒ 我们有自己的只读详情抽屉 `TaskDetailDrawer`）。
       *
       * ⇒ 三个开关都在**config 上**关掉（不许用 CSS 隐藏 `.gantt_cal_light`:
       *    DOM 还在、键盘可达、还可能被拖动）。
       */
      inst.config.details_on_dblclick = false;
      inst.config.drag_lightbox = false;
      inst.config.lightbox = { sections: [] };

      // 缩放是**扩展**(不是 config):要在 init 之前把级别准备好
      inst.ext.zoom.init({ levels: ZOOM_LEVELS });

      // 条形的 class 走模板:dhtmlx v10 不再把 task.css 直接挂到条上
      // (实测 class 丢失)⇒ 用 task_class 模板把映射层给的 class 贴回去
      inst.templates.task_class = (_start, _end, task) =>
        (task as GanttTaskData).css ?? '';

      // 分组行(项目/里程碑)加一个 class:字重加粗,层级一眼能分出来
      inst.templates.grid_row_class = (_start, _end, task) =>
        isGroupRowId(String(task?.id ?? '')) ? 'pm-gantt-row--group' : '';

      // 条形上的文字(= 标题)也要转义:dhtmlx 默认的 task_text 模板直接
      // 把 task.text 塞进 DOM ⇒ 标题里的尖括号会被当 HTML
      inst.templates.task_text = (_start, _end, task) =>
        escapeHtml(task.text ?? '');

      // 条形的 tooltip 文案:列里只显示 `MM-DD ~ MM-DD`(省宽度),
      // **完整日期在这里给**(规格 §5.3)。
      // ⚠️ 这份模板同时被 dhtmlx 用作条形的 aria-label(可访问名)⇒
      // 读屏也能听到完整日期。
      inst.templates.tooltip_text = (start, end, task) => {
        const title = escapeHtml(task?.text ?? '');
        const from = toDateString(start);
        const to = toDateString(end);
        return `<div class="pm-gantt-tooltip-title">${title}</div><div class="pm-gantt-tooltip-dates">${from} ~ ${to}</div>`;
      };

      inst.init(box);
      gridWidthRef.current = target;
      setGridWidth(target);

      // 操作列的按钮:捕获阶段的原生监听(dhtmlx 会吞掉冒泡阶段的事件)
      box.addEventListener('mousedown', handleActionMouseDown, true);
      box.addEventListener('click', handleActionClick, true);

      // 条形的「点」:同样是捕获阶段的原生监听(issue #375)
      // ⚠️ 「按下」也要听:要记住这一刻的拖拽证据,才能把「点」与「拖」分开
      box.addEventListener('mousedown', handleBarMouseDown, true);
      box.addEventListener('click', handleBarClick, true);

      // 松开时的指针位置(判「抖动」用,issue #422)
      // ⚠️ 挂在 document 的**捕获**阶段 ⇒ 比 dhtmlx 的 mouseup
      //    (document.body 的冒泡阶段)先拿到位置
      const handleRelease = (event: Event) => {
        const mouse = event as MouseEvent;
        releaseRef.current = {
          clientX: mouse.clientX,
          clientY: mouse.clientY,
        };
      };
      document.addEventListener('mouseup', handleRelease, true);

      // 拖动前:把旧日期存下来,回滚时用(调用方不用知道旧日期)
      inst.attachEvent('onBeforeTaskDrag', (id) => {
        const rowId = String(id);
        // 分组行(项目/里程碑)**不可拖**(规格 §6.3):汇总条只反映
        // 子任务窗口,拖它没有意义,而且写回会缺字段 ⇒ 必然失败。
        // 返回 false = 取消这次拖动(dhtmlx 的 onBeforeTaskDrag 语义)。
        if (isGroupRowId(rowId)) return false;
        const task = inst.getTask(id);
        dragSnapshotsRef.current.set(rowId, {
          before: {
            start_date: toDateString(task.start_date),
            end_date: toDateString(task.end_date),
          },
        });
        return true;
      });
      /**
       * **抖动点击 ⇒ 取消这次改动**（issue #422）。
       *
       * ⚠️ **为什么在这里拦（而不是在拖拽起手时拦）**：
       *    dhtmlx 的拖拽起手条件是「按住超过 50ms **或** 移动超过 20px」
       *    ⇒ 「真拖拽」与「抖动」在**起手那一刻**长得一样（第一步都只移动几像素）
       *    ⇒ 起手时判不了 ⇒ 只能等**松手**时看**总位移**。
       *
       * ⚠️ **为什么能取消**：dhtmlx 在落定前会问 `onBeforeTaskChanged`
       *    ⇒ 返回 false ⇒ dhtmlx **把条形恢复原样**、**不触发**
       *    `onAfterTaskDrag` ⇒ 于是既不改数据、也不写回。
       *
       * ⚠️ 快照的 `after` 照样要写（与「拖动前」相同）⇒ 单击判定靠它
       *    把这一下认成「点」⇒ **我们的只读抽屉照常打开**。
       */
      inst.attachEvent('onBeforeTaskChanged', (id, mode) => {
        const rowId = String(id);
        if (!isJitterPress(barPressRef.current, rowId, releaseRef.current)) {
          return true;
        }
        const snapshot = dragSnapshotsRef.current.get(rowId);
        if (snapshot) snapshot.after = { ...snapshot.before };
        /**
         * **这一下就是「点」** ⇒ 报给页面（开我们的只读抽屉）。
         *
         * ⚠️ **为什么要自己报**：条形在拖拽过程中被 dhtmlx 挪了一下
         *    ⇒ 浏览器看到「按下」与「松开」的目标不一致 ⇒ **不派发 click**
         *    ⇒ 靠 click 事件开抽屉就开不成了 ⇒ 这里补一刀。
         *
         * ⚠️ 只在 **move**（拖条形改期）时补：拖的是「改时长」的手柄时
         *    不该顺带开抽屉。
         */
        if (mode === 'move') onBarClickRef.current?.(rowId);
        return false;
      });
      // 拖动后:把新日期报给页面
      inst.attachEvent('onAfterTaskDrag', (id) => {
        const rowId = String(id);
        const task = inst.getTask(id);
        const change: TaskDateChange = {
          start_date: toDateString(task.start_date),
          end_date: toDateString(task.end_date),
        };
        const snapshot = dragSnapshotsRef.current.get(rowId);
        if (snapshot) snapshot.after = change;
        /**
         * **抖动点击 ⇒ 零写回**（issue #422）。
         *
         * dhtmlx 把「按下 → 抖一下 → 松手」（人手最自然的点击姿势）也走一遍
         * 拖拽流程 ⇒ `onAfterTaskDrag` 会触发 ⇒ 但**日期没变** ⇒
         * 那只是一次「查看」⇒ **不许**发写回请求
         * （一次本该是「查看」的点击不该变成改数据）。
         *
         * ⚠️ 快照的 `after` 照样要写:单击判定靠它区分「拖走了」与「只是抖了一下」
         *    （`before` 与 `after` 相同 ⇒ 算「点」⇒ 开我们的抽屉）。
         */
        if (snapshot && sameChange(snapshot.before, change)) return;
        onDragEndRef.current?.(rowId, change);
      });
      // 每次重绘后重算今天线的位置(缩放/改尺寸都会重绘)
      inst.attachEvent('onGanttRender', () => {
        syncTodayLine();
      });

      /**
       * **自带编辑器：最后一道闸**（issue #422）。
       *
       * config 里的三个开关已经把「双击 / 拖动」两条路关掉了；
       * 但 dhtmlx 还有键盘入口（选中任务后 `ctrl+enter`）也会 `showLightbox`
       * ⇒ 这里再挂一个「一律不许开」的闸 ⇒ 页面上**任何时候**都不会出现
       * 带「保存 / 取消 / 删除」的编辑框。
       */
      inst.attachEvent('onBeforeLightbox', () => false);

      inst.ext.zoom.setLevel('week');

      return () => {
        inst.destructor();
        instRef.current = null;
        // 摘掉自己挂的原生监听(dhtmlx 的骨架会被清空,但监听器在 box 上)
        box.removeEventListener('mousedown', handleActionMouseDown, true);
        box.removeEventListener('click', handleActionClick, true);
        box.removeEventListener('mousedown', handleBarMouseDown, true);
        box.removeEventListener('click', handleBarClick, true);
        document.removeEventListener('mouseup', handleRelease, true);
        // dhtmlx 销毁后可能还留着骨架,清干净免得下一个图表被顶掉
        box.innerHTML = '';
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 容器宽度变了 ⇒ 网格总宽跟着变(标题列的最小宽度优先保住)
    useEffect(() => {
      const box = boxRef.current;
      if (!box) return;
      const observer = new ResizeObserver(() => {
        const width = box.clientWidth;
        if (width === containerWidthRef.current) return;
        containerWidthRef.current = width;
        applyGridWidth(computeGridWidth(width, manualGridWidthRef.current));
      });
      observer.observe(box);
      return () => observer.disconnect();
    }, [applyGridWidth]);

    // 数据变化:重设区间 → 重新灌数据
    useEffect(() => {
      const inst = instRef.current;
      if (!inst) return;
      const range = computeRange(data);
      inst.config.start_date = range.start;
      inst.config.end_date = range.end;

      // ⚠️ **不要整表清空快照**(见 F3):
      // 「拖完 → 写失败 → 回滚」这条链必须在**任何** data 变化下都还能
      // 回滚(侧载名字晚到 ⇒ mapping 重算 ⇒ 新数组 ⇒ 旧代码在这里把快照
      // 全清了 ⇒ 回滚静默失效 ⇒ 条形停在拖后的位置,与服务端不一致)。
      // 这里只清掉两种快照:
      // - 行已经不在数据里了(回滚没有对象);
      // - 行的日期被**别处**改了(既不是拖动前也不是拖动后)⇒ 快照已过期。
      const rows = new Map(data.map((row) => [row.id, row]));
      const same = (a?: string, b?: string): boolean => (a ?? '') === (b ?? '');
      for (const [rowId, snapshot] of dragSnapshotsRef.current) {
        const row = rows.get(rowId);
        if (!row) {
          dragSnapshotsRef.current.delete(rowId);
          continue;
        }
        const isBefore =
          same(row.start_date, snapshot.before.start_date) &&
          same(row.end_date, snapshot.before.end_date);
        const isAfter =
          !!snapshot.after &&
          same(row.start_date, snapshot.after.start_date) &&
          same(row.end_date, snapshot.after.end_date);
        if (!isBefore && !isAfter) dragSnapshotsRef.current.delete(rowId);
      }

      inst.clearAll();
      inst.parse({ data: toGanttTasks(data), links: [] });

      // 写回还在飞的行:保持用户拖到的位置(别被新数据「弹回」旧位置)
      for (const [rowId, snapshot] of dragSnapshotsRef.current) {
        const keep = snapshot.after ?? snapshot.before;
        if (!keep.start_date || !keep.end_date) continue;
        const task = inst.getTask(rowId);
        if (!task) continue;
        task.start_date = inst.date.parseDate(keep.start_date, DATE_FORMAT);
        task.end_date = inst.date.parseDate(keep.end_date, DATE_FORMAT);
        inst.updateTask(rowId);
      }
      syncTodayLine();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data]);

    // 只读切换:改 config 后重绘(拖拽手柄是渲染时决定的)
    useEffect(() => {
      const inst = instRef.current;
      if (!inst) return;
      inst.config.readonly = readOnly;
      inst.config.drag_move = !readOnly;
      inst.config.drag_resize = !readOnly;
      inst.render();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [readOnly]);

    // 高度变化:dhtmlx 的布局尺寸是算出来的,容器高度变了要让它重算
    // (setSizes 就是 dhtmlx 公开的「resize 图表」入口,内部等价 render)
    useEffect(() => {
      const inst = instRef.current;
      if (!inst) return;
      inst.setSizes();
      syncTodayLine();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [height]);

    // 字典文案变了:列模板要重画
    // ⚠️ 用文案内容当依赖:页面每次渲染都可能传一个新的 labels 对象,
    // 拿对象当依赖会每次都重画一遍
    //
    // ⭐ issue #663：**字典后到时，状态/优先级要变成中文**。
    //    ⇒ ① 重建列模板（`config.columns`）—— 模板里问的是**最新**的字典；
    //    ⇒ ② 再 `render()` 一次（单元格重新跑模板 ⇒ 文案刷新）。
    //    ⇒ ③ 加载中（`labelsLoading`）那两列显示「-」，**不闪线上码**。
    const labelsKey = JSON.stringify({
      labels: labels ?? {},
      loading: labelsLoading ?? false,
    });
    useEffect(() => {
      const inst = instRef.current;
      if (!inst) return;
      inst.config.columns = buildColumns(
        (kind, code) =>
          resolveText(labelsRef.current, labelsLoadingRef.current, kind, code),
        computeColumnWidths(gridWidthRef.current),
        actionPermsRef.current,
      );
      inst.setSizes();
      inst.render();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [labelsKey]);

    // 颜色:antd token → CSS 变量(css 文件里只写 var(--pm-gantt-*))
    //
    // ⚠️ 挂在 `document.documentElement` 上:dhtmlx 的 tooltip 挂在
    // `document.body` 下 ⇒ 挂在组件根元素上它拿不到这些变量。
    const cssVars = useMemoCssVars(token);
    useEffect(() => {
      const root = document.documentElement;
      for (const [key, value] of Object.entries(cssVars)) {
        root.style.setProperty(key, value);
      }
      return () => {
        for (const key of Object.keys(cssVars)) root.style.removeProperty(key);
      };
    }, [cssVars]);

    /**
     * 拖分隔条:调左表格的总宽。
     *
     * ⚠️ 社区版没有这个分隔条(PRO 才有)⇒ 自己放一个把手在网格与
     * 时间轴之间,拖动时改 `grid_width` + 各列宽。
     */
    const onSplitterPointerDown = useCallback(
      (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = gridWidthRef.current;
        const containerWidth = containerWidthRef.current;

        const onMove = (moveEvent: PointerEvent) => {
          const upper = maxGridWidth(containerWidth);
          const next = Math.min(
            Math.max(startWidth + (moveEvent.clientX - startX), 0),
            upper,
          );
          manualGridWidthRef.current = next;
          applyGridWidth(next);
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      },
      [applyGridWidth],
    );

    /**
     * 鼠标在时间轴上移动 ⇒ 显示条形的 tooltip(标题 + **完整日期**)。
     *
     * ⚠️ **自己实现**,不用 dhtmlx 的 tooltip 扩展:那个扩展在社区版里
     * 要靠「鼠标真的在动」才显示(实测第一次 mousemove 不出 tooltip),
     * 而且它的显示逻辑依赖内部的防抖时序,行为不可控 ⇒ 自己画一个,
     * 颜色/位置都在自己的控制里。
     */
    const onTimelineMouseMove = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        const inst = instRef.current;
        const box = boxRef.current;
        const target = (event.target as HTMLElement | null)?.closest?.(
          '[data-task-id]',
        ) as HTMLElement | null;
        if (!inst || !box || !target) {
          setTip(null);
          return;
        }
        const id = target.getAttribute('data-task-id');
        const task = id ? inst.getTask(id) : null;
        if (!task) {
          setTip(null);
          return;
        }
        const rect = box.getBoundingClientRect();
        setTip({
          text: task.text ?? '',
          from: toDateString(task.start_date),
          to: toDateString(task.end_date),
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
      },
      [],
    );

    /**
     * 操作列的按钮点一下 ⇒ 告诉页面。
     *
     * dhtmlx 的列模板只能返回 HTML 字符串,没法直接挂 React 事件 ⇒
     * 用**事件委托**:按钮上带 `data-pm-action` / `data-pm-row`,
     * 这里统一接。
     *
     * ⚠️ **必须用原生监听 + 捕获阶段**,不能用 React 的 onClick:
     * dhtmlx 自己在网格上监听 click 并 `stopPropagation`(它要处理单元格的
     * 选中/内联编辑)⇒ 事件到不了 React 根容器 ⇒ React 的 onClick 根本不
     * 触发(实测点「编辑」毫无反应)。捕获阶段在 dhtmlx 的冒泡处理**之前**
     * 触发 ⇒ 拦得住。
     *
     * ⚠️ 还要在 mousedown 阶段拦住:不然 dhtmlx 会把这次按下当成「拖条形」
     * 的起点 ⇒ 拖拽一旦开始,后续的 click 就不再派发 ⇒ 按钮点了没反应。
     */
    const handleActionMouseDown = useCallback((event: Event) => {
      const target = (event.target as HTMLElement | null)?.closest?.(
        '[data-pm-action]',
      );
      if (!target) return;
      // 别让 dhtmlx 把这次按下当成拖拽起点
      event.preventDefault();
      event.stopPropagation();
    }, []);

    const handleActionClick = useCallback((event: Event) => {
      const target = (event.target as HTMLElement | null)?.closest?.(
        '[data-pm-action]',
      );
      if (!target) return;
      const action = target.getAttribute('data-pm-action');
      const rowId = target.getAttribute('data-pm-row');
      if (!action || !rowId) return;
      event.preventDefault();
      event.stopPropagation();
      onRowActionRef.current?.(action as GanttRowAction, rowId);
    }, []);

    /**
     * 条形的「按下」:记下这一刻的拖拽证据(issue #375)。
     *
     * ⚠️ **必须用原生监听 + 捕获阶段**(照操作列按钮的写法):
     *    dhtmlx 自己在网格上监听事件并 `stopPropagation` ⇒ 事件到不了
     *    React 根容器 ⇒ React 的 onClick 根本不触发(实测)。
     */
    const handleBarMouseDown = useCallback((event: Event) => {
      const target = (event.target as HTMLElement | null)?.closest?.(
        BAR_SELECTOR,
      ) as HTMLElement | null;
      const rowId = target?.getAttribute('data-task-id') ?? '';
      const mouse = event as MouseEvent;
      barPressRef.current = {
        rowId,
        snapshot: dragSnapshotsRef.current.get(rowId),
        clientX: mouse.clientX,
        clientY: mouse.clientY,
      };
    }, []);

    /**
     * 条形的「单击」⇒ 报给页面(issue #375)。
     *
     * ## 判定:**用拖拽快照**(`dragSnapshotsRef`),不另造阈值机制
     *
     * 1. **分组行**(项目/里程碑)**不报**(人 2026-12-16 拍板):它们没有计划起止;
     * 2. **本次交互进过拖拽流程**?⇒ `onBeforeTaskDrag` 每次都会**新建**一个
     *    快照对象 ⇒ 「按下时记的那份」与「现在这份」**不是同一个对象**
     *    ⇒ 进过 ⇒ 继续比日期;
     * 3. **这次拖拽有没有真的挪动条形**?⇒ 比快照的 `before` 与 `after`:
     *    - `after` 还没有 ⇒ 拖拽还没落定 ⇒ **不报**(宁可不弹);
     *    - `before` 与 `after` **相同** ⇒ 这次「拖」其实没挪动
     *      (dhtmlx 在「按住超过 50ms + 抖一下」时也会走一遍拖拽流程)
     *      ⇒ 算「点」⇒ **报**;
     *    - 不同 ⇒ 真的拖走了 ⇒ **不报**(拖完松手不许弹抽屉)。
     */
    const handleBarClick = useCallback((event: Event) => {
      const target = (event.target as HTMLElement | null)?.closest?.(
        BAR_SELECTOR,
      ) as HTMLElement | null;
      const rowId = target?.getAttribute('data-task-id');
      if (!rowId) return;
      // 分组行(项目/里程碑)不开详情(人已拍板)
      if (isGroupRowId(rowId)) return;

      const press = barPressRef.current;
      const snapshot = dragSnapshotsRef.current.get(rowId);
      // 本次交互进过拖拽流程?(快照对象被换过 ⇒ onBeforeTaskDrag 跑过)
      const dragged =
        press?.rowId === rowId && !!snapshot && snapshot !== press.snapshot;
      if (dragged) {
        const after = snapshot?.after;
        // 拖拽还没落定 ⇒ 不报
        if (!after) return;
        // before 与 after 不同 ⇒ 真的拖走了 ⇒ 不报
        if (!sameChange(snapshot?.before, after)) return;
      }
      onBarClickRef.current?.(rowId);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        revertTask(rowId: string) {
          const inst = instRef.current;
          const snapshot = dragSnapshotsRef.current.get(rowId);
          if (!inst || !snapshot) return;
          const task = inst.getTask(rowId);
          if (!task) return;
          task.start_date = snapshot.before.start_date
            ? inst.date.parseDate(snapshot.before.start_date, DATE_FORMAT)
            : undefined;
          task.end_date = snapshot.before.end_date
            ? inst.date.parseDate(snapshot.before.end_date, DATE_FORMAT)
            : undefined;
          inst.updateTask(rowId);
          // 回滚完了:快照没用了(留着会让下一次数据刷新把条形又拉到
          // 拖后的位置)
          dragSnapshotsRef.current.delete(rowId);
        },
        setZoom(level: 'day' | 'week' | 'month') {
          instRef.current?.ext.zoom.setLevel(level);
        },
        zoomToFit() {
          instRef.current?.ext.zoom.zoomToFit();
        },
        scrollToToday() {
          const inst = instRef.current;
          if (!inst) return;
          const left = todayPosition(inst, dayjs());
          inst.scrollTo(Math.max(0, left - 100));
        },
      }),
      [],
    );

    return (
      <div className="pm-gantt-wrap" style={{ height }}>
        {/* dhtmlx 的 init 目标(它会往里塞自己的 DOM) */}
        <div
          className="pm-gantt-root"
          ref={boxRef}
          onMouseMove={onTimelineMouseMove}
          onMouseLeave={() => setTip(null)}
        />
        {/* 分隔条:网格 ↔ 时间轴(社区版没有,自己实现) */}
        {gridWidth > 0 ? (
          <hr
            className="pm-gantt-splitter"
            style={{ left: gridWidth }}
            aria-orientation="vertical"
            aria-label="拖动调整左侧表格宽度"
            title="拖动调整左侧表格宽度"
            onPointerDown={onSplitterPointerDown}
          />
        ) : null}
        {/* 条形的 tooltip:标题 + 完整日期(列里只显示 MM-DD) */}
        {tip ? (
          <div
            className="pm-gantt-tooltip"
            style={{ left: tip.x + 12, top: tip.y + 12 }}
            role="tooltip"
          >
            <div className="pm-gantt-tooltip-title">{tip.text}</div>
            <div className="pm-gantt-tooltip-dates">
              {tip.from} ~ {tip.to}
            </div>
          </div>
        ) : null}
      </div>
    );
  },
);

/** antd token → `--pm-gantt-*` CSS 变量 */
function useMemoCssVars(token: ReturnType<typeof theme.useToken>['token']) {
  return useMemo(
    () =>
      ({
        '--pm-gantt-bg': token.colorBgContainer,
        '--pm-gantt-head-bg': token.colorFillAlter,
        '--pm-gantt-border': token.colorBorderSecondary,
        '--pm-gantt-text': token.colorText,
        '--pm-gantt-text-light': token.colorTextSecondary,
        // 语义色三档(实色 / 浅底 / 中间色):gantt.css 按线上码取用
        '--pm-gantt-primary': token.colorPrimary,
        '--pm-gantt-primary-bg': token.colorPrimaryBg,
        '--pm-gantt-primary-border': token.colorPrimaryBorder,
        '--pm-gantt-success': token.colorSuccess,
        '--pm-gantt-success-bg': token.colorSuccessBg,
        '--pm-gantt-success-border': token.colorSuccessBorder,
        '--pm-gantt-error': token.colorError,
        '--pm-gantt-error-bg': token.colorErrorBg,
        '--pm-gantt-error-border': token.colorErrorBorder,
        '--pm-gantt-error-hover': token.colorErrorHover,
        '--pm-gantt-warning': token.colorWarning,
        '--pm-gantt-warning-bg': token.colorWarningBg,
        '--pm-gantt-warning-border': token.colorWarningBorder,
        '--pm-gantt-info': token.colorInfo,
        '--pm-gantt-info-bg': token.colorInfoBg,
        '--pm-gantt-info-border': token.colorInfoBorder,
        // 中性档(优先级标签 / backlog、cancelled 这类状态)
        '--pm-gantt-muted': token.colorTextSecondary,
        '--pm-gantt-muted-bg': token.colorFillQuaternary,
        '--pm-gantt-muted-border': token.colorFillSecondary,
        // 操作列的**链接按钮**(issue #417):与列表操作列同一套 antd token
        //   —— 主色文字(colorLink)、hover 文字色(colorLinkHover)、
        //      hover 浅色底(colorPrimaryBg,与列表那边同一个值)
        //   ⚠️ **不写死颜色** ⇒ 亮/暗主题都跟着 token 走
        '--pm-gantt-link': token.colorLink,
        '--pm-gantt-link-hover': token.colorLinkHover,
        '--pm-gantt-link-hover-bg': token.colorPrimaryBg,
        // 网格行的悬浮底色(与 antd 表格一致)
        '--pm-gantt-row-hover': token.colorFillQuaternary,
        '--pm-gantt-today': token.colorError,
        '--pm-gantt-radius': String(token.borderRadius),
        // dhtmlx 的 tooltip 挂在 body 下 ⇒ 变量也得在 documentElement 上
        '--dhx-gantt-font-family': 'inherit',
        '--dhx-gantt-tooltip-background': 'var(--pm-gantt-bg)',
        '--dhx-gantt-tooltip-color': 'var(--pm-gantt-text)',
        '--dhx-gantt-tooltip-border': `1px solid var(--pm-gantt-border)`,
      }) as Record<string, string>,
    [token],
  );
}

/**
 * **线上码 → 显示文案**（issue #663）。
 *
 * - 分组行（项目/里程碑）没有这个码 ⇒ 「-」；
 * - **字典还在加载中** ⇒ 「-」（⛔ **不闪线上码** —— 避免一闪而过的
 *   `todo` / `P3` 被当成真值）；
 * - 字典**失败**或这个码**查不到** ⇒ **回退显示线上码**（与列表视图一致）。
 *
 * @param labels 线上码 → 中文（最新的一份）
 * @param loading 字典还在加载中？
 * @param kind 状态还是优先级
 * @param code 线上码
 */
function resolveText(
  labels: GanttChartLabels | undefined,
  loading: boolean,
  kind: keyof GanttChartLabels,
  code?: string,
): string {
  if (!code) return '-';
  if (loading) return '-';
  return labels?.[kind]?.[code] ?? code;
}

/**
 * 列定义。
 *
 * 模板返回的是 **HTML 字符串**(不是 ReactNode),且 dhtmlx **不转义**
 * ⇒ 动态文本自己转义。字典文案从参数里取(模板在 dhtmlx 内部被调用,
 * 拿不到 React 的闭包 ⇒ 传进来的对象要是「最新」的文案)。
 *
 * ⚠️ 各列宽度**自己算**(见 `layout.ts`):dhtmlx 的网格宽度 = 列宽之和
 * ⇒ 列宽算错,标题列就会被压成「三个点」。
 */
function buildColumns(
  text: GanttTextResolver,
  widths: ColumnWidths,
  permissions: GanttActionPermissions,
): GridColumn[] {
  return [
    {
      name: 'text',
      label: '任务',
      tree: true,
      width: widths.title,
      min_width: COLUMN_SPECS.title.min,
      max_width: COLUMN_SPECS.title.max,
      align: 'left',
      // 标题也要转义(dhtmlx 的模板不转义,默认渲染会把标题当 HTML)
      // 树形缩进由 dhtmlx 自己加在模板内容**前面**⇒ 不受影响
      template: (task: Task) => escapeHtml(task.text ?? ''),
    },
    {
      name: 'assignee',
      label: '负责人',
      width: widths.assignee,
      min_width: COLUMN_SPECS.assignee.min,
      align: 'left',
      // 分组行(项目/里程碑)没有负责人 ⇒ 给个「-」占位
      // (空字符串在 dhtmlx 的单元格里会缩成一个看不出是什么的小方块)
      template: (task: Task) =>
        escapeHtml((task as GanttTaskData).assignee ?? '-'),
    },
    {
      name: 'status',
      label: '状态',
      width: widths.status,
      min_width: COLUMN_SPECS.status.min,
      align: 'left',
      // class 用映射层的 statusCssClass(带线上码)⇒ 颜色在 gantt.css 里
      template: (task: Task) => {
        const status = (task as GanttTaskData).status;
        // 分组行(项目/里程碑)没有状态 ⇒ 给个纯文本占位
        // (套上标签的边框与底色,一个「-」会缩成一个看不出是什么的小方块)
        if (!status) return '-';
        return tagHtml(text('status', status), statusCssClass(status));
      },
    },
    {
      name: 'priority',
      label: '优先级',
      width: widths.priority,
      min_width: COLUMN_SPECS.priority.min,
      align: 'left',
      // 优先级**不做语义色**(后端线上码无从得知,规格也没要求)⇒ 中性标签
      template: (task: Task) => {
        const priority = (task as GanttTaskData).priority;
        // 分组行没有优先级 ⇒ 纯文本占位(同上)
        if (!priority) return '-';
        return tagHtml(text('priority', priority), 'pm-gantt-tag--neutral');
      },
    },
    {
      name: 'dates',
      label: '起止',
      width: widths.dates,
      min_width: COLUMN_SPECS.dates.min,
      align: 'left',
      template: (task: Task) =>
        escapeHtml(
          formatRange(
            toDateString(task.start_date),
            toDateString(task.end_date),
          ),
        ),
    },
    {
      name: 'actions',
      label: '操作',
      width: widths.actions,
      min_width: COLUMN_SPECS.actions.min,
      align: 'left',
      // 这一列是按钮,不能进 dhtmlx 的内联编辑
      // (dhtmlx 的列定义里 `editable` 没进 .d.ts,运行时是支持的)
      ...({ editable: false } as Record<string, unknown>),
      template: (task: Task) => actionsHtml(task, permissions),
    },
  ];
}

/**
 * 操作列的 HTML。
 *
 * ⚠️ dhtmlx 的列模板返回的是 **HTML 字符串**(而且**不转义**)⇒
 * 行 id 与文案都要自己转义。
 *
 * 分组行(项目/里程碑)**没有操作**:它们不是任务对象,后端也没有对应的
 * 增删改接口 ⇒ 渲染一个点了必然 404 的按钮是骗人。
 *
 * ⚠️ **顺序与列表操作列一致**(issue #417):**详情 / 编辑 / 删除**
 *    （只读入口在前,写操作在后 —— 与 `useCrudColumns` 同一个口径）。
 */
function actionsHtml(task: Task, permissions: GanttActionPermissions): string {
  const rowId = String(task.id ?? '');
  if (!isTaskRowId(rowId)) return '';
  const buttons: string[] = [];
  if (permissions.canDetail) {
    buttons.push(
      `<button type="button" class="pm-gantt-action" data-pm-action="detail" data-pm-row="${escapeHtml(rowId)}">详情</button>`,
    );
  }
  if (permissions.canEdit) {
    buttons.push(
      `<button type="button" class="pm-gantt-action" data-pm-action="edit" data-pm-row="${escapeHtml(rowId)}">编辑</button>`,
    );
  }
  if (permissions.canDelete) {
    buttons.push(
      `<button type="button" class="pm-gantt-action pm-gantt-action--danger" data-pm-action="delete" data-pm-row="${escapeHtml(rowId)}">删除</button>`,
    );
  }
  return buttons.join('');
}
