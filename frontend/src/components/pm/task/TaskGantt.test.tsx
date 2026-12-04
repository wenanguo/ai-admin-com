/**
 * **任务甘特视图**的测试（issue #277）。
 *
 * 钉死两件事（都是「结构性的」⇒ 改回去不会有编译错误，只会有体验回退）：
 *
 * 1. 甘特的根容器是 **`ProCard`**
 *    ⇒ 白底（底色 / 圆角 / 内边距）由**同一个组件**提供
 *    ⇒ 与列表视图（ProTable 内部那个 ProCard）**同款同源**
 *    ⇒ 不是手写 `bg-white` 去「模仿」的白底；
 * 2. 标题在 **`ProCard` 的标题栏**里（`.ant-pro-card-title`）
 *    ⇒ 标题与白底**一处来源** ⇒ 三个视图都有「任务管理」。
 *
 * ⚠️ **取数 / 拖拽 / 图表渲染不在本用例的范围内**
 *    ⇒ `useGanttTasks` 换成固定数据、`GanttChart` 换成空壳
 *    （那些由 `mapping.test.ts` 与 playwright 的真浏览器用例把守）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

/** 甘特的取数与映射：这里只关心「外壳」⇒ 换成固定数据 */
vi.mock('./useGanttTasks', () => ({
  useGanttTasks: () => ({
    mapping: {
      data: [],
      taskCount: 0,
      excludedCount: 0,
      excludedTitles: [],
    },
    loading: false,
    total: 0,
    truncated: false,
    applyDateChange: vi.fn(async () => true),
    reload: vi.fn(),
    tasks: [],
    projectOptions: [],
    optionsLoading: false,
    projectNames: new Map(),
    milestoneNames: new Map(),
  }),
  // 页面也要用它把行 id 反查成任务 id（这里原样透传）
  rowIdToTaskId: (rowId: string) => Number(rowId.replace(/\D/g, '')) || null,
}));

/** 甘特图本体：dhtmlx 太重 ⇒ 换成空壳 */
vi.mock('@/components/pm/gantt/GanttChart', () => ({
  GanttChart: () => <div data-testid="gantt-chart-stub" />,
}));

/** 字典（状态 / 优先级的显示文案）：空壳 */
vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: () => ({ options: [], loading: false }),
}));

/** 新增 / 编辑弹窗：空壳（pro-components 的表单不在本用例范围内） */
vi.mock('./TaskModalForm', () => ({
  default: () => null,
}));

/** 共享 CRUD 脚手架：空壳 */
vi.mock('@/components/CrudTable', () => ({
  useCrudTable: () => ({
    modalOpen: false,
    editing: undefined,
    openCreate: vi.fn(),
    openEdit: vi.fn(),
    closeModal: vi.fn(),
    handleSubmit: vi.fn(),
    handleDelete: vi.fn(),
    actionRef: { current: null },
  }),
}));

import { TaskGantt } from './TaskGantt';

describe('任务甘特视图的白底卡片（issue #277）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('根容器是 ProCard：白底与列表视图同款同源', async () => {
    const { container } = await render(<TaskGantt />);

    // ⚠️ 甘特以前是「裸 div」⇒ 灰底直接透出来（与列表视图不一致）
    const card = container.querySelector('.ant-pro-card');
    expect(card, '甘特的根容器应该是 ProCard（白底由它提供）').toBeTruthy();
    // e2e 靠它定位那张白卡
    expect(card?.getAttribute('data-testid')).toBe('task-view-card');
  });

  it('标题在 ProCard 的标题栏里（标题与白底同一个组件提供）', async () => {
    const { container } = await render(<TaskGantt />);

    // 标题在**卡片的标题栏**里（不是自己画的一行 span）
    const title = container.querySelector('.ant-pro-card-title');
    expect(title?.textContent).toBe('任务管理');
    // e2e 靠它定位
    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
  });

  it('卡片高度是「量出来」的（useContentHeight 的 ref 落在卡片根节点上）', async () => {
    // ⚠️ **这条盯的是 ref 有没有真的落到 ProCard 的根节点上**：
    //    ref 断了 ⇒ 量不到 ⇒ 高度会停在兜底值（420）⇒ 卡片撑破内容区。
    //    ⇒ 用一个 600px 高、自己滚的容器当「内容区」⇒ 量对了就该是 600。
    const { container } = await render(
      <div style={{ height: 600, overflowY: 'auto' }}>
        <TaskGantt />
      </div>,
    );

    const card = container.querySelector('[data-testid="task-view-card"]');
    await vi.waitFor(() => {
      expect(card?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });
});
