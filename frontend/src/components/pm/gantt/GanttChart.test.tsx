import dayjs from 'dayjs';
import type { GanttStatic } from 'dhtmlx-gantt';
import type { RefObject } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import type { GanttChartHandle } from './GanttChart';
import { GanttChart } from './GanttChart';
import ganttCss from './gantt.css?raw';
import type { GanttRow } from './mapping';

/**
 * 甘特图组件(dhtmlx vanilla 封装)的单测。
 *
 * 钉死这些事:
 * 1. 行与条形:三行数据 ⇒ 三行网格 + 叶子行画出条形;
 * 2. 卸载不残留:组件卸载后 DOM 里不能再有 `.gantt_container`;
 * 3. 只读:readOnly 时条上没有拖拽手柄(不给拖、不给内联编辑);
 * 4. 拖拽回调:onAfterTaskDrag ⇒ onTaskDragEnd(rowId, {start_date, end_date});
 * 5. 回滚:revertTask 把行恢复成拖动前的日期(调用方不用知道旧日期);
 * 6. 缩放与滚动:setZoom 切级别、zoomToFit 不抛、scrollToToday 真的滚;
 * 7. 状态/优先级文案:查 labels,查不到回退线上码;
 * 8. **不造字典**:条形与状态标签只带线上码 class,颜色在 gantt.css 里
 *    (按 `.pm-gantt-<线上码>` 上色,TSX 里没有码表);
 * 9. **今天线按 dhtmlx 的周起点**(不是 dayjs locale 的周起点);
 * 10. 标题转义(不能把标题当 HTML 执行)、CSS 无死规则、
 *     重新灌数据后回滚不恢复旧日期、高度变化会同步给 dhtmlx、
 *     标签文字与底色对比度达标。
 */

/** 三行数据:一个项目分组行 + 两个任务行 */
const ROWS: GanttRow[] = [
  { id: 'p-1', text: '项目 A' },
  {
    id: 't-10',
    text: '任务甲',
    parent: 'p-1',
    start_date: '2026-09-01',
    end_date: '2026-09-12',
    assignee: '张三',
    status: 'in_progress',
    priority: 'high',
    css: 'pm-gantt-in_progress',
  },
  {
    id: 't-11',
    text: '任务乙',
    parent: 'p-1',
    start_date: '2026-09-05',
    end_date: '2026-09-20',
    assignee: '李四',
    status: 'done',
    priority: 'low',
    css: 'pm-gantt-done',
  },
];

/** 一条跨度很长的任务:时间轴比视口宽,才需要横向滚动 */
const WIDE_ROWS: GanttRow[] = [
  {
    id: 't-20',
    text: '长任务',
    start_date: '2025-01-01',
    end_date: '2027-06-12',
    status: 'in_progress',
    css: 'pm-gantt-in_progress',
  },
];

/** 从容器里取出 dhtmlx 实例(dhtmlx 把它挂在 init 的根元素上) */
function getInstance(container: HTMLElement): GanttStatic {
  const root = container.querySelector('.pm-gantt-root') as
    | (HTMLElement & { gantt?: GanttStatic })
    | null;
  const inst = root?.gantt;
  if (!inst) throw new Error('甘特实例没有挂到根元素上');
  return inst;
}

/** 模拟一次拖拽结束:dhtmlx 改完行日期后触发 onAfterTaskDrag */
function simulateDrag(
  inst: GanttStatic,
  id: string,
  start: string,
  end: string,
): void {
  // 真实拖动时 dhtmlx 先问「能不能拖」(组件在这里记下旧日期),再拖
  inst.callEvent('onBeforeTaskDrag', [id, 'move', new Event('drag')]);
  const task = inst.getTask(id);
  task.start_date = inst.date.parseDate(start, '%Y-%m-%d');
  task.end_date = inst.date.parseDate(end, '%Y-%m-%d');
  inst.updateTask(id);
  inst.callEvent('onAfterTaskDrag', [id, 'move', new Event('drag')]);
}

/* ------------------------------------------------------------------ */
/* 对比度计算(给 m10 用):WCAG 相对亮度与对比度                        */
/* ------------------------------------------------------------------ */

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** 解析 css 颜色(#rgb / #rrggbb / rgb() / rgba()) */
function parseCssColor(value: string): Rgba {
  const text = value.trim();
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const nums = (text.match(/[\d.]+/g) ?? []).map(Number);
  return {
    r: nums[0] ?? 0,
    g: nums[1] ?? 0,
    b: nums[2] ?? 0,
    a: nums[3] ?? 1,
  };
}

/** 半透明色叠在底色上 */
function compositeOver(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** WCAG 相对亮度 */
function relativeLuminance(color: Rgba): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b)
  );
}

/** 两个不透明颜色的对比度 */
function contrastRatio(a: Rgba, b: Rgba): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

afterEach(async () => {
  await cleanup();
});

describe('GanttChart 渲染', () => {
  it('三行数据 ⇒ 三行网格,叶子行画出条形', async () => {
    const { container } = await render(<GanttChart data={ROWS} />);

    expect(container.querySelectorAll('.gantt_row')).toHaveLength(3);
    // 两个任务行各有条形(项目分组行是汇总条,不算叶子)
    expect(
      container.querySelectorAll('.gantt_task_line').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('卸载后不残留旧的甘特实例', async () => {
    const { unmount } = await render(<GanttChart data={ROWS} />);
    expect(document.querySelector('.gantt_container')).toBeTruthy();

    await unmount();

    expect(document.querySelector('.gantt_container')).toBeNull();
  });

  it('只读模式:条上没有拖拽手柄', async () => {
    const { container, rerender } = await render(
      <GanttChart data={ROWS} readOnly={false} />,
    );
    expect(
      container.querySelectorAll('.gantt_task_drag').length,
    ).toBeGreaterThan(0);

    await rerender(<GanttChart data={ROWS} readOnly={true} />);

    expect(container.querySelectorAll('.gantt_task_drag')).toHaveLength(0);
  });
});

describe('GanttChart 颜色:不造字典,颜色在 css 里', () => {
  it('条形与状态标签只带线上码 class,不带语义角色 class', async () => {
    const { container } = await render(<GanttChart data={ROWS} />);

    // 条形:映射层的 statusCssClass 给的线上码 class
    const bar = container.querySelector(
      '.gantt_task_line.pm-gantt-in_progress',
    );
    expect(bar).toBeTruthy();
    // ❌ 视图层自造的「码 → 语义角色」class 不该再出现
    expect(
      container.querySelector('.gantt_task_line[class*="pm-gantt-bar--"]'),
    ).toBeNull();

    // 状态标签:同一个线上码 class
    const tag = container.querySelector('.pm-gantt-tag.pm-gantt-in_progress');
    expect(tag).toBeTruthy();
    expect(
      container.querySelector('.pm-gantt-tag[class*="pm-gantt-tag--"]')
        ?.className,
    ).not.toContain('pm-gantt-in_progress');
  });

  it('优先级是中性标签(后端优先级码不做语义色)', async () => {
    const { container } = await render(
      <GanttChart
        data={ROWS}
        labels={{ priority: { high: '高', low: '低' } }}
      />,
    );

    const neutrals = [
      ...container.querySelectorAll('.pm-gantt-tag--neutral'),
    ] as HTMLElement[];
    expect(neutrals.length).toBeGreaterThan(0);
    // 分组行没有优先级(显示 '-'),任务行的优先级查字典得「高」
    expect(neutrals.map((el) => el.textContent)).toContain('高');
    // 中性标签不带任何线上码 class ⇒ 不会被 css 按状态上色
    for (const el of neutrals) {
      expect(el.className).not.toContain('pm-gantt-high');
      expect(el.className).not.toContain('pm-gantt-low');
    }
  });

  it('gantt.css 里按线上码上色(加状态只改 css,不改 TS)', async () => {
    // 已知线上码各一条规则
    for (const code of [
      'done',
      'in_progress',
      'review',
      'blocked',
      'todo',
      'backlog',
      'cancelled',
    ]) {
      expect(ganttCss).toContain(`.pm-gantt-${code}`);
    }
    // 兜底:未知码落默认色
    expect(ganttCss).toContain('--pm-gantt-state: var(--pm-gantt-info)');
    // 自造的语义角色 class 不该再出现
    expect(ganttCss).not.toContain('pm-gantt-bar--');
  });

  it('不同状态码的条形颜色不同(颜色真的按线上码生效)', async () => {
    const { container } = await render(<GanttChart data={ROWS} />);

    const inProgress = container.querySelector(
      '.gantt_task_line.pm-gantt-in_progress',
    ) as HTMLElement;
    const done = container.querySelector(
      '.gantt_task_line.pm-gantt-done',
    ) as HTMLElement;

    const bgOf = (el: HTMLElement) => getComputedStyle(el).backgroundColor;
    expect(bgOf(inProgress)).not.toBe(bgOf(done));
  });

  it('标签文字与底色对比度达标(暗色主题下也不浅底浅字)', async () => {
    const { container } = await render(
      <GanttChart data={ROWS} labels={{ priority: { high: '高' } }} />,
    );

    const root = container.querySelector('.pm-gantt-root') as HTMLElement;
    const pageBg = parseCssColor(
      getComputedStyle(root).getPropertyValue('--pm-gantt-bg').trim(),
    );

    const tags = [...container.querySelectorAll('.pm-gantt-tag')];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      const style = getComputedStyle(tag);
      const bg = compositeOver(parseCssColor(style.backgroundColor), pageBg);
      const fg = compositeOver(parseCssColor(style.color), bg);
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/**
 * **关掉 dhtmlx 自带的「任务编辑器」**（issue #422）。
 *
 * dhtmlx 社区版的默认 config 里 `lightbox` / `drag_lightbox` /
 * `details_on_dblclick` 都是「开的」⇒ 双击条形会弹出带「保存 / 取消 /
 * 删除」的编辑框 ⇒ 我们从没用过它 ⇒ 必须**从 config 上关掉**
 * （不许用 CSS 隐藏：DOM 还在、键盘可达）。
 */
describe('GanttChart 关掉 dhtmlx 自带编辑器（issue #422）', () => {
  it('config 关掉自带编辑器：双击不弹、lightbox 区段为空', async () => {
    const { container } = await render(<GanttChart data={ROWS} />);
    const inst = getInstance(container);

    expect(inst.config.details_on_dblclick).toBe(false);
    expect(inst.config.drag_lightbox).toBe(false);
    expect(inst.config.lightbox?.sections ?? []).toEqual([]);
  });

  it('抖动（日期没变）的拖拽结束 ⇒ 不触发 onTaskDragEnd（零写回）', async () => {    const onTaskDragEnd = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskDragEnd={onTaskDragEnd} />,
    );
    const inst = getInstance(container);

    // 按下 → 抖一下（**日期没变**）→ 松手
    inst.callEvent('onBeforeTaskDrag', ['t-10', 'move', new Event('drag')]);
    inst.callEvent('onAfterTaskDrag', ['t-10', 'move', new Event('drag')]);

    expect(onTaskDragEnd).not.toHaveBeenCalled();
  });

  /**
   * **抖动点击 ⇒ 拖拽被取消**（issue #422）。
   *
   * ⚠️ dhtmlx 的拖拽起手条件是「按住超过 50ms **或** 移动超过 20px」
   *    ⇒ 「按下 → 按住一会儿 → 抖 3px」**也会起一次拖拽**
   *    ⇒ 而 dhtmlx 是按天取整的（`round_dnd_dates`）⇒ 抖一下就能挪一天
   *    ⇒ 一次本该是「查看」的点击变成了改数据。
   *
   * ⇒ 这一条钉的是：**松手时把这次改动取消掉** ⇒ 条形的日期回到原样，
   *    而且**不触发写回**。
   */
  it('按下后按住 60ms 再抖 3px ⇒ 改动被取消,条形的日期不动,也不写回', async () => {
    const onTaskDragEnd = vi.fn();
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart
        data={ROWS}
        onTaskDragEnd={onTaskDragEnd}
        onTaskBarClick={onTaskBarClick}
      />,
    );
    const inst = getInstance(container);
    const bar = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement | null;
    if (!bar) throw new Error('拿不到任务条');
    const before = inst.getTask('t-10').start_date;

    const rect = bar.getBoundingClientRect();
    const x = rect.left + 10;
    const y = rect.top + 5;
    bar.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        clientX: x,
        clientY: y,
        button: 0,
      }),
    );
    // 按住 60ms(dhtmlx 的「按住超过 50ms」分支)
    await new Promise((resolve) => setTimeout(resolve, 60));
    bar.dispatchEvent(
      new MouseEvent('mousemove', {
        bubbles: true,
        clientX: x + 3,
        clientY: y,
        button: 0,
      }),
    );
    // 松手(dhtmlx 的 mouseup 挂在 document.body 上)
    document.body.dispatchEvent(
      new MouseEvent('mouseup', {
        bubbles: true,
        clientX: x + 3,
        clientY: y,
        button: 0,
      }),
    );

    // 抖动 ⇒ 这次改动被取消 ⇒ 日期一动不动
    expect(inst.getTask('t-10').start_date).toEqual(before);
    // 而且**不许**有写回
    expect(onTaskDragEnd).not.toHaveBeenCalled();
    // 这一下仍然是「点」⇒ 报给页面（开我们的只读抽屉）
    expect(onTaskBarClick).toHaveBeenCalledWith('t-10');
  });
});

describe('GanttChart 拖拽与回滚', () => {
  it('拖拽结束 ⇒ onTaskDragEnd 收到行 id 与新旧日期', async () => {
    const onTaskDragEnd = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskDragEnd={onTaskDragEnd} />,
    );
    const inst = getInstance(container);

    simulateDrag(inst, 't-10', '2026-09-03', '2026-09-14');

    expect(onTaskDragEnd).toHaveBeenCalledTimes(1);
    expect(onTaskDragEnd).toHaveBeenCalledWith('t-10', {
      start_date: '2026-09-03',
      end_date: '2026-09-14',
    });
  });

  it('revertTask 把行恢复成拖动前的日期', async () => {
    const ref: RefObject<GanttChartHandle | null> = { current: null };
    const { container } = await render(
      <GanttChart ref={ref} data={ROWS} onTaskDragEnd={vi.fn()} />,
    );
    const inst = getInstance(container);

    // 拖动前:dhtmlx 先问「能不能拖」,组件在这里记下旧日期
    inst.callEvent('onBeforeTaskDrag', ['t-10', 'move', new Event('drag')]);
    simulateDrag(inst, 't-10', '2026-09-03', '2026-09-14');

    ref.current?.revertTask('t-10');

    const task = inst.getTask('t-10');
    expect(task.start_date).toEqual(
      inst.date.parseDate('2026-09-01', '%Y-%m-%d'),
    );
    expect(task.end_date).toEqual(
      inst.date.parseDate('2026-09-12', '%Y-%m-%d'),
    );
  });

  it('重新灌数据后回滚不会恢复上一批数据的日期', async () => {
    const ref: RefObject<GanttChartHandle | null> = { current: null };
    const { container, rerender } = await render(
      <GanttChart ref={ref} data={ROWS} onTaskDragEnd={vi.fn()} />,
    );
    const inst = getInstance(container);

    // 拖动前缓存了 t-10 的旧日期
    inst.callEvent('onBeforeTaskDrag', ['t-10', 'move', new Event('drag')]);

    // 页面灌了一批新数据(t-10 的日期变了)
    const newRows: GanttRow[] = [
      ROWS[0],
      { ...ROWS[1], start_date: '2026-10-01', end_date: '2026-10-10' },
      ROWS[2],
    ];
    await rerender(
      <GanttChart ref={ref} data={newRows} onTaskDragEnd={vi.fn()} />,
    );

    ref.current?.revertTask('t-10');

    const task = inst.getTask('t-10');
    expect(task.start_date).toEqual(
      inst.date.parseDate('2026-10-01', '%Y-%m-%d'),
    );
    expect(task.end_date).toEqual(
      inst.date.parseDate('2026-10-10', '%Y-%m-%d'),
    );
  });
});

describe('GanttChart 缩放与文案', () => {
  it('setZoom 切换缩放级别,zoomToFit 不抛', async () => {
    const ref: RefObject<GanttChartHandle | null> = { current: null };
    const { container } = await render(<GanttChart ref={ref} data={ROWS} />);
    const inst = getInstance(container);

    // 默认是「周」
    expect(inst.ext.zoom.getCurrentLevel()).toBe(1);

    ref.current?.setZoom('day');
    expect(inst.ext.zoom.getCurrentLevel()).toBe(0);

    ref.current?.setZoom('month');
    expect(inst.ext.zoom.getCurrentLevel()).toBe(2);

    expect(() => ref.current?.zoomToFit()).not.toThrow();
  });

  it('scrollToToday 把时间轴滚到今天', async () => {
    // 视口默认是手机宽(414px)⇒ 用一个宽容器,时间轴才真的能横向滚
    const host = document.createElement('div');
    host.style.width = '1200px';
    document.body.appendChild(host);
    const ref: RefObject<GanttChartHandle | null> = { current: null };

    await render(<GanttChart ref={ref} data={WIDE_ROWS} />, {
      container: host,
    });
    const timeline = host.querySelector('.gantt_task') as HTMLElement;
    expect(timeline.scrollLeft).toBe(0);

    ref.current?.scrollToToday();
    // dhtmlx 的横向滚动是异步的(滚动条 scroll 事件)
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });

    expect(timeline.scrollLeft).toBeGreaterThan(0);
    host.remove();
  });

  it('状态列显示字典文案,查不到回退线上码', async () => {
    const { container } = await render(
      <GanttChart data={ROWS} labels={{ status: { in_progress: '进行中' } }} />,
    );

    const text = [...container.querySelectorAll('.gantt_cell')]
      .map((c) => c.textContent ?? '')
      .join('|');
    expect(text).toContain('进行中');
    // done 没给文案 ⇒ 回退线上码
    expect(text).toContain('done');
  });

  /**
   * ⭐ issue #663：**字典后到时**状态/优先级要变成中文。
   *
   * 旧实现的根因：列模板是在 dhtmlx **init 时**建的（模板闭包把当时的
   * labels 固化了 ⇒ 当时是空字典）⇒ 字典后到后只 `render()` 了单元格，
   * 模板里那张空表一直在 ⇒ 永远回退成线上码。
   */
  it('字典后到 ⇒ 状态/优先级从线上码变成中文（issue #663）', async () => {
    const { container, rerender } = await render(
      <GanttChart data={ROWS} labels={{}} />,
    );
    const cellText = () =>
      [...container.querySelectorAll('.gantt_cell')]
        .map((c) => c.textContent ?? '')
        .join('|');

    // ① 字典**还没回来** ⇒ 回退线上码
    expect(cellText()).toContain('in_progress');

    // ② 字典后到 ⇒ 同样的数据 ⇒ 中文
    await rerender(
      <GanttChart
        data={ROWS}
        labels={{ status: { in_progress: '进行中' }, priority: { high: '高' } }}
      />,
    );

    await vi.waitFor(() => {
      expect(cellText(), '字典后到 ⇒ 状态列还是中文').toContain('进行中');
    });
    expect(cellText(), '优先级也变中文').toContain('高');
    expect(cellText(), '不该再有状态线上码').not.toContain('in_progress');
    expect(cellText(), '不该再有优先级线上码').not.toContain('high');
  });

  it('字典还在加载中 ⇒ 状态/优先级显示「-」（不闪线上码 · issue #663）', async () => {
    const { container } = await render(
      <GanttChart data={ROWS} labels={{}} labelsLoading />,
    );

    const text = [...container.querySelectorAll('.gantt_cell')]
      .map((c) => c.textContent ?? '')
      .join('|');
    expect(text, '加载中不该显示状态线上码').not.toContain('in_progress');
    expect(text, '加载中不该显示优先级线上码').not.toContain('high');
    expect(text, '加载中显示「-」').toContain('-');
  });

  it('高度变化 ⇒ 把新高度同步给 dhtmlx', async () => {
    const { container, rerender } = await render(
      <GanttChart data={ROWS} height={400} />,
    );
    const inst = getInstance(container);
    const spy = vi.spyOn(inst, 'setSizes');
    const areaHeight = () =>
      (container.querySelector('.gantt_data_area') as HTMLElement).clientHeight;

    const before = areaHeight();
    await rerender(<GanttChart data={ROWS} height={760} />);
    const after = areaHeight();

    // dhtmlx 的布局尺寸是算出来的 ⇒ 必须让它重算(setSizes = resize)
    expect(spy).toHaveBeenCalled();
    expect(after).toBeGreaterThan(before);
  });
});

describe('GanttChart 今天线与安全', () => {
  it('今天线按 dhtmlx 的周起点算(不依赖 dayjs 的 locale)', async () => {
    // ⚠️ 把 dayjs 的 locale 明确设成「周日开头」:组件**不能**依赖它,
    // 必须用 dhtmlx 自己的周起点(config.start_on_monday,默认周一)
    const previous = dayjs.locale();
    dayjs.locale('en');
    try {
      const { container } = await render(<GanttChart data={ROWS} />);
      const inst = getInstance(container);

      const weekStart = inst.date.week_start(new Date());
      const nextWeek = inst.date.add(weekStart, 7, 'day');
      const startPos = inst.posFromDate(weekStart);
      const endPos = inst.posFromDate(nextWeek);

      const line = container.querySelector('.pm-gantt-today') as HTMLElement;
      expect(line).toBeTruthy();
      const left = Number.parseFloat(line.style.left);

      // 今天必须落在 dhtmlx 的这一周列里
      expect(left).toBeGreaterThanOrEqual(startPos - 1);
      expect(left).toBeLessThan(endPos - 1);
      // 画在「今天这一天的起点」
      const todayStart = inst.posFromDate(dayjs().startOf('day').toDate());
      expect(Math.abs(left - todayStart)).toBeLessThan(1);
    } finally {
      dayjs.locale(previous);
    }
  });

  it('不用 dayjs 的 locale 周起点(渲染过程不调用 startOf("week"))', async () => {
    // dayjs 的 startOf('week') 跟着 locale 走(周日/周一不定)⇒ 组件
    // 不能用它;dayjs 的工厂函数拿不到 Dayjs.prototype ⇒ 从实例上取
    const proto = Object.getPrototypeOf(dayjs()) as {
      startOf: (unit?: string) => unknown;
    };
    const spy = vi.spyOn(proto, 'startOf');
    try {
      await render(<GanttChart data={ROWS} />);
      expect(spy.mock.calls.filter((call) => call[0] === 'week')).toHaveLength(
        0,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('标题按文本渲染,不当作 HTML 执行', async () => {
    const evil = '<img src=x onerror="window.__pmGanttXss = true">';
    const rows: GanttRow[] = [
      {
        id: 't-30',
        text: evil,
        start_date: '2026-09-01',
        end_date: '2026-09-12',
        status: 'todo',
        css: 'pm-gantt-todo',
      },
    ];

    const { container } = await render(<GanttChart data={rows} />);

    // 没有任何 img 元素被注入(标题列与条形上的文字都转义了)
    expect(container.querySelector('img')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__pmGanttXss).toBe(
      undefined,
    );
    // 标题原文还在(只是当纯文本显示)
    const cell = container.querySelector('.gantt_cell_tree');
    expect(cell?.textContent).toContain(evil);
  });

  it('gantt.css 里没有针对 .gantt_task_scale 的死规则', async () => {
    // 今天线挂在 .gantt_data_area(dhtmlx 自己已经 position: relative)
    expect(ganttCss).not.toMatch(/\.gantt_task_scale\s*\{/);
  });

  it('左表格的行底色也接管(暗色主题下任务名要看得见)', async () => {
    // ⚠️ dhtmlx 默认给左表格的行一个**浅灰**底 ⇒ 暗色主题下 antd 的正文色
    // (白)落在浅灰上 ⇒ 任务名看不见 ⇒ 行底色也得跟着 token 走。
    expect(ganttCss).toContain('--dhx-gantt-grid-body-background');
    expect(ganttCss).toContain('var(--pm-gantt-bg)');
  });
});

/* ------------------------------------------------------------------ */
/* F1:左表格的宽度(标题列可读 + 网格跟着容器走 + 分隔条可拖)          */
/* ------------------------------------------------------------------ */

/** 起一个指定宽度的宿主容器(量宽度要用) */
function makeHost(width: string): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = width;
  host.style.height = '500px';
  document.body.appendChild(host);
  return host;
}

/** 标题列表头的实际宽度(px) */
function titleColumnWidth(host: HTMLElement): number {
  const cell = host.querySelector('.gantt_grid_head_cell') as HTMLElement;
  return cell?.offsetWidth ?? 0;
}

/** 左表格(网格)的实际宽度(px) */
function gridWidthOf(host: HTMLElement): number {
  const grid = host.querySelector('.gantt_grid') as HTMLElement;
  return grid?.offsetWidth ?? 0;
}

describe('GanttChart 左表格宽度', () => {
  it('容器再窄,标题列也保住可读的宽度(≥160px)', async () => {
    // 复现 F1 的现场:容器只有 700px(以前标题列被压成 `AIP...`)
    const host = makeHost('700px');
    await render(<GanttChart data={ROWS} />, { container: host });

    expect(titleColumnWidth(host)).toBeGreaterThanOrEqual(160);
    // 标题列里真的能看到任务名(不是三个点)
    const cells = [...host.querySelectorAll('.gantt_cell_tree')].map(
      (cell) => cell.textContent ?? '',
    );
    expect(cells.join('|')).toContain('任务甲');
    host.remove();
  });

  it('网格总宽跟着容器走(容器变宽 ⇒ 网格变宽)', async () => {
    const host = makeHost('900px');
    await render(<GanttChart data={ROWS} />, { container: host });

    const narrow = gridWidthOf(host);
    expect(narrow).toBeGreaterThan(0);

    host.style.width = '1400px';
    await vi.waitFor(() => {
      expect(gridWidthOf(host)).toBeGreaterThan(narrow);
    });
    host.remove();
  });

  it('分隔条:拖动能调左表格的总宽', async () => {
    const host = makeHost('1200px');
    await render(<GanttChart data={ROWS} />, { container: host });

    const handle = host.querySelector('.pm-gantt-splitter') as HTMLElement;
    expect(handle).toBeTruthy();

    const before = gridWidthOf(host);
    handle.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, clientX: 500 }),
    );
    window.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: 600 }),
    );
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

    await vi.waitFor(() => {
      expect(gridWidthOf(host)).toBeGreaterThan(before);
    });
    host.remove();
  });
});

/* ------------------------------------------------------------------ */
/* F2:分组行不可拖                                                     */
/* ------------------------------------------------------------------ */

describe('GanttChart 分组行不可拖', () => {
  it('项目/里程碑行:onBeforeTaskDrag 返回 false(拖不动)', async () => {
    const onTaskDragEnd = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskDragEnd={onTaskDragEnd} />,
    );
    const inst = getInstance(container);

    // 分组行(项目 p-1 / 里程碑 m-1)⇒ 取消拖动
    expect(
      inst.callEvent('onBeforeTaskDrag', ['p-1', 'move', new Event('drag')]),
    ).toBe(false);
    expect(
      inst.callEvent('onBeforeTaskDrag', ['m-1', 'move', new Event('drag')]),
    ).toBe(false);
    // 缩放汇总条也不行
    expect(
      inst.callEvent('onBeforeTaskDrag', ['p-1', 'resize', new Event('drag')]),
    ).toBe(false);
    // 任务行照旧可以拖
    expect(
      inst.callEvent('onBeforeTaskDrag', ['t-10', 'move', new Event('drag')]),
    ).not.toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* F3:写失败回滚在 data 换身份后仍然有效                               */
/* ------------------------------------------------------------------ */

describe('GanttChart 回滚与数据刷新', () => {
  it('拖动后 data 换了身份(内容一样)⇒ 仍能回滚到拖动前', async () => {
    const ref: RefObject<GanttChartHandle | null> = { current: null };
    const { container, rerender } = await render(
      <GanttChart ref={ref} data={ROWS} onTaskDragEnd={vi.fn()} />,
    );
    const inst = getInstance(container);

    simulateDrag(inst, 't-10', '2026-09-03', '2026-09-14');

    // 侧载名字晚到 ⇒ mapping 重算 ⇒ **新的 data 身份**(内容一样)
    await rerender(
      <GanttChart
        ref={ref}
        data={ROWS.map((row) => ({ ...row }))}
        onTaskDragEnd={vi.fn()}
      />,
    );

    // 写回还在飞:条形**保持用户拖到的位置**(不被新数据弹回)
    expect(inst.getTask('t-10').start_date).toEqual(
      inst.date.parseDate('2026-09-03', '%Y-%m-%d'),
    );

    // 写失败 ⇒ 回滚仍然有效(旧实现在这里把快照整表清了 ⇒ 静默不回滚)
    ref.current?.revertTask('t-10');
    expect(inst.getTask('t-10').start_date).toEqual(
      inst.date.parseDate('2026-09-01', '%Y-%m-%d'),
    );
    expect(inst.getTask('t-10').end_date).toEqual(
      inst.date.parseDate('2026-09-12', '%Y-%m-%d'),
    );
  });
});

/* ------------------------------------------------------------------ */
/* F4:条形的 tooltip 给完整日期                                        */
/* ------------------------------------------------------------------ */

describe('GanttChart 条形 tooltip', () => {
  it('悬停条形 ⇒ tooltip 里是完整日期(不是列里的 MM-DD)', async () => {
    const { container } = await render(<GanttChart data={ROWS} />);

    const bars = [...container.querySelectorAll('.gantt_task_line')];
    const bar = bars.find((element) =>
      element.textContent?.includes('任务甲'),
    ) as HTMLElement;
    expect(bar).toBeTruthy();

    bar.dispatchEvent(
      new MouseEvent('mousemove', {
        bubbles: true,
        clientX: 120,
        clientY: 120,
      }),
    );

    await vi.waitFor(() => {
      const tooltip = container.querySelector('.pm-gantt-tooltip');
      expect(tooltip?.textContent).toContain('任务甲');
      // 完整日期(列里只显示 MM-DD)
      expect(tooltip?.textContent).toContain('2026-09-01');
      expect(tooltip?.textContent).toContain('2026-09-12');
    });
  });
});

/* ------------------------------------------------------------------ */
/* 操作列:新增 / 修改 / 删除的入口                                      */
/* ------------------------------------------------------------------ */

describe('GanttChart 操作列', () => {
  it('任务行有「详情」「编辑」「删除」按钮,分组行没有', async () => {
    const { container } = await render(
      <GanttChart data={ROWS} canDetail canEdit canDelete />,
    );

    // 两个任务行 ⇒ 两个详情 + 两个编辑 + 两个删除
    const details = container.querySelectorAll(
      '.pm-gantt-action[data-pm-action="detail"]',
    );
    const edits = container.querySelectorAll(
      '.pm-gantt-action[data-pm-action="edit"]',
    );
    const deletes = container.querySelectorAll(
      '.pm-gantt-action[data-pm-action="delete"]',
    );
    expect(details.length).toBe(2);
    expect(edits.length).toBe(2);
    expect(deletes.length).toBe(2);

    // 分组行(项目 A)不是任务 ⇒ 不给操作按钮
    const groupRow = [...container.querySelectorAll('.gantt_row')].find((row) =>
      row.textContent?.includes('项目 A'),
    ) as HTMLElement;
    expect(groupRow).toBeTruthy();
    expect(groupRow.querySelector('.pm-gantt-action')).toBeNull();
  });

  /**
   * **顺序与列表操作列一致**(issue #417):**详情 / 编辑 / 删除**。
   *
   * ⚠️ 「详情」是**只读**入口 ⇒ 放在写操作**前面**(与 `useCrudColumns` 同一口径)。
   */
  it('操作按钮的顺序是「详情 / 编辑 / 删除」(与列表操作列同名同序)', async () => {
    const { container } = await render(
      <GanttChart data={ROWS} canDetail canEdit canDelete />,
    );

    const row = [...container.querySelectorAll('.gantt_row')].find((r) =>
      r.textContent?.includes('任务甲'),
    ) as HTMLElement;
    expect(row).toBeTruthy();

    const labels = [...row.querySelectorAll('.pm-gantt-action')].map(
      (button) => button.textContent,
    );
    expect(labels).toEqual(['详情', '编辑', '删除']);
  });

  it('没有权限就不渲染对应按钮', async () => {
    const { container } = await render(
      <GanttChart
        data={ROWS}
        canDetail={false}
        canEdit={false}
        canDelete={false}
      />,
    );
    expect(
      container.querySelector('.pm-gantt-action[data-pm-action="detail"]'),
    ).toBeNull();
    expect(
      container.querySelector('.pm-gantt-action[data-pm-action="edit"]'),
    ).toBeNull();
    expect(
      container.querySelector('.pm-gantt-action[data-pm-action="delete"]'),
    ).toBeNull();
  });

  it('点「详情」⇒ onRowAction 收到 detail 与行 id', async () => {
    const onRowAction = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} canDetail canEdit canDelete onRowAction={onRowAction} />,
    );

    const detail = container.querySelector(
      '.pm-gantt-action[data-pm-action="detail"]',
    ) as HTMLElement;
    expect(detail).toBeTruthy();
    // dhtmlx 会吞掉冒泡阶段的事件 ⇒ 这里必须真的派发到按钮上
    detail.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    detail.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onRowAction).toHaveBeenCalledWith('detail', 't-10');
    });
  });

  it('点「编辑」⇒ onRowAction 收到 edit 与行 id', async () => {
    const onRowAction = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} canEdit canDelete onRowAction={onRowAction} />,
    );

    const edit = container.querySelector(
      '.pm-gantt-action[data-pm-action="edit"]',
    ) as HTMLElement;
    expect(edit).toBeTruthy();
    // dhtmlx 会吞掉冒泡阶段的事件 ⇒ 这里必须真的派发到按钮上
    edit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    edit.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onRowAction).toHaveBeenCalledWith('edit', 't-10');
    });
  });

  it('点「删除」⇒ onRowAction 收到 delete 与行 id', async () => {
    const onRowAction = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} canEdit canDelete onRowAction={onRowAction} />,
    );

    const del = container.querySelector(
      '.pm-gantt-action[data-pm-action="delete"]',
    ) as HTMLElement;
    del.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    del.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onRowAction).toHaveBeenCalledWith('delete', 't-10');
    });
  });

  /**
   * **按钮观感与列表操作列一致**(issue #417)⇒ 颜色**来自 token 变量**,
   * 不是写死的色值(写死 ⇒ 暗色主题下瞎掉)。
   */
  it('操作按钮的样式用 token 变量(主色 / 浅色底 / 错误色)', () => {
    // 主色文字(colorLink)
    expect(ganttCss).toContain('color: var(--pm-gantt-link)');
    // hover 浅色底
    expect(ganttCss).toContain('background: var(--pm-gantt-link-hover-bg)');
    // 危险项用错误色
    expect(ganttCss).toContain('color: var(--pm-gantt-error)');
    // 无边框
    expect(ganttCss).toMatch(/\.pm-gantt-action\s*\{[^}]*border:\s*none/);
    // ⚠️ css 里**不许出现色值**(颜色只来自 token 变量)
    expect(ganttCss).not.toMatch(/\.pm-gantt-action[^{]*\{[^}]*#[0-9a-fA-F]{3,8}/);
  });
});

/* ------------------------------------------------------------------ */
/* 点条形:开详情(issue #375)                                          */
/* ------------------------------------------------------------------ */

/** 一个**带日期的分组行**(项目行)—— 真实映射里分组行没有日期(画不出条形),
 *  但组件必须对它稳健:点它**不许**开详情(人 2026-12-16 拍板)。 */
const GROUP_ROW: GanttRow[] = [
  {
    id: 'p-1',
    text: '项目 A',
    start_date: '2026-09-01',
    end_date: '2026-09-12',
  },
  { ...ROWS[1] },
];

/** 在某一条形上派发一次「按下 + 单击」(dhtmlx 会吞掉冒泡阶段的事件 ⇒ 必须真的派发) */
function clickBar(bar: HTMLElement): void {
  bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  bar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/** 等一小会儿(让「不该触发」的断言有足够时间落地) */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 80);
  });
}

describe('GanttChart 点条形(issue #375)', () => {
  it('单击条形 ⇒ onTaskBarClick 收到行 id', async () => {
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskBarClick={onTaskBarClick} />,
    );

    const bar = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    expect(bar, '时间轴上没画出条形').toBeTruthy();

    clickBar(bar);

    await vi.waitFor(() => {
      expect(onTaskBarClick).toHaveBeenCalledWith('t-10');
    });
  });

  it('拖拽条形 ⇒ 不开详情(拖完松手不误触发)', async () => {
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskBarClick={onTaskBarClick} />,
    );
    const inst = getInstance(container);

    const bar = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    // 按下 → dhtmlx 问「能不能拖」(组件在这里记下旧日期)→ 改日期 → 拖完
    bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    simulateDrag(inst, 't-10', '2026-09-03', '2026-09-14');
    const afterDrag = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    afterDrag.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await settle();
    expect(onTaskBarClick).not.toHaveBeenCalled();
  });

  it('拖过一次之后再点那条形 ⇒ 仍然算「点」(旧快照不算数)', async () => {
    // ⚠️ **快照是长期存在的**(拖完写回成功后它还留着)⇒ 只看快照的话,
    //    拖过一次之后那条形就**再也点不开了** ⇒ 这条专门盯这个坑。
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} onTaskBarClick={onTaskBarClick} />,
    );
    const inst = getInstance(container);

    const bar = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    simulateDrag(inst, 't-10', '2026-09-03', '2026-09-14');
    (container.querySelector('.gantt_task_line[data-task-id="t-10"]') as
      | HTMLElement
      | null)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // 第二次:只是点一下(没有拖)
    const bar2 = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    clickBar(bar2);

    await vi.waitFor(() => {
      expect(onTaskBarClick).toHaveBeenCalledTimes(1);
      expect(onTaskBarClick).toHaveBeenCalledWith('t-10');
    });
  });

  it('点分组行(项目/里程碑)⇒ 不开详情(它们没有计划起止)', async () => {
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={GROUP_ROW} onTaskBarClick={onTaskBarClick} />,
    );

    const groupBar = container.querySelector(
      '.gantt_task_line[data-task-id="p-1"]',
    ) as HTMLElement;
    expect(groupBar, '分组行没有画出条形').toBeTruthy();

    clickBar(groupBar);

    await settle();
    expect(onTaskBarClick).not.toHaveBeenCalled();
  });

  it('点操作列的「编辑」⇒ 不算点条形(不弹详情)', async () => {
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} canEdit canDelete onTaskBarClick={onTaskBarClick} />,
    );

    const edit = container.querySelector(
      '.pm-gantt-action[data-pm-action="edit"]',
    ) as HTMLElement;
    expect(edit).toBeTruthy();
    edit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    edit.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await settle();
    expect(onTaskBarClick).not.toHaveBeenCalled();
  });

  it('只读时点条形 ⇒ 照常开详情(只读没有拖拽这回事)', async () => {
    const onTaskBarClick = vi.fn();
    const { container } = await render(
      <GanttChart data={ROWS} readOnly onTaskBarClick={onTaskBarClick} />,
    );

    const bar = container.querySelector(
      '.gantt_task_line[data-task-id="t-10"]',
    ) as HTMLElement;
    clickBar(bar);

    await vi.waitFor(() => {
      expect(onTaskBarClick).toHaveBeenCalledWith('t-10');
    });
  });
});

/* ------------------------------------------------------------------ */
/* 中文化:时间轴的月份/星期名                                          */
/* ------------------------------------------------------------------ */

describe('GanttChart 中文本地化', () => {
  it('时间轴刻度上的月份是中文', async () => {
    const { container } = await render(
      <GanttChart data={WIDE_ROWS} height={400} />,
    );
    await vi.waitFor(() => {
      const scales = [
        ...container.querySelectorAll('.gantt_task_scale .gantt_scale_cell'),
      ].map((cell) => cell.textContent ?? '');
      expect(scales.length).toBeGreaterThan(0);
      // dhtmlx 默认是英文月份(January / Feb)⇒ 这里要是中文
      expect(scales.join(' ')).toMatch(/[一二三四五六七八九十]+月/);
      expect(scales.join(' ')).not.toMatch(/January|February|March/);
    });
  });
});
