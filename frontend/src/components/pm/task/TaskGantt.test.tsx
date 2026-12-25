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
 *
 * #282 追加：**视图切换器**（列表 / 看板 / 甘特）落在 `ProCard` 的 `extra`
 *    ⇒ 见下面那个 `describe`。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { App } from 'antd';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
  /**
   * 甘特取回来的**任务行**(issue #375 的抽屉要用它)。
   *
   * ⚠️ **默认空** ⇒ 既有用例的行为一个字没变(甘特里没有任务 ⇒ 图表不挂载)。
   *    只有要验「点条形能开抽屉」的用例才把它填上。
   */
  ganttTasks: [] as Record<string, unknown>[],
  /** 画进甘特的任务条数(0 ⇒ 图表根本不挂载) */
  ganttTaskCount: 0,
  /**
   * `useGanttTasks` 收到的**参数**（issue #418：甘特把共享的那份过滤传下去）
   * ⇒ 用例断言「传下去的 filter 是个函数」。
   */
  ganttOptions: undefined as
    | { projectId?: number; filter?: (tasks: unknown[]) => unknown[] }
    | undefined,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  // ⚠️ issue #584：详情抽屉里**内嵌了评论面板** ⇒ 它要 `useModel` 与 service 层
  useModel: () => ({ initialState: { currentUser: { id: 1 } } }),
  request: vi.fn(),
}));

/* ⚠️ issue #584：抽屉里的评论列表（不打桩 ⇒ 会走真的 request 层）。 */
vi.mock('@/services/api/pm/comment', () => ({
  listComments: vi.fn().mockResolvedValue({ data: { items: [] } }),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

/* ⚠️ 评论输入框的 @ 候选人（人员远程搜索）。 */
vi.mock('@/services/api/system/user', () => ({
  listUsers: vi.fn().mockResolvedValue({ data: { items: [] } }),
}));

/** 甘特的取数与映射：这里只关心「外壳」⇒ 换成固定数据 */
vi.mock('./useGanttTasks', () => ({
  useGanttTasks: (options?: {
    projectId?: number;
    filter?: (tasks: unknown[]) => unknown[];
  }) => {
    mocks.ganttOptions = options;
    return {
      mapping: {
        data: [],
        taskCount: mocks.ganttTaskCount,
        excludedCount: 0,
        excludedTitles: [],
      },
      loading: false,
      total: 0,
      truncated: false,
      /** 本次取回的条数（取数口径 ⇒ 不受筛选影响） */
      fetched: 0,
      applyDateChange: vi.fn(async () => true),
      reload: vi.fn(),
      tasks: mocks.ganttTasks,
      projectOptions: [],
      optionsLoading: false,
      projectNames: new Map(),
      milestoneNames: new Map(),
    };
  },
  // 页面也要用它把行 id 反查成任务 id（这里原样透传）
  rowIdToTaskId: (rowId: string) => Number(rowId.replace(/\D/g, '')) || null,
}));

/**
 * 甘特图本体：dhtmlx 太重 ⇒ 换成空壳。
 *
 * ⚠️ **issue #375**：空壳上挂一个按钮 ⇒ 点了就调 `onTaskBarClick`
 *    （真实组件里那是「单击条形」）。
 *
 * ⚠️ **issue #417**：空壳上还挂了**操作列的三个按钮**（详情 / 编辑 / 删除）
 *    ⇒ 页面**有没有把「详情」权限传下来**、**点了会不会开抽屉**
 *    都能在这儿验（真实按钮的渲染由 `GanttChart.test.tsx` 把守）。
 */
vi.mock('@/components/pm/gantt/GanttChart', () => ({
  GanttChart: (props: {
    onTaskBarClick?: (rowId: string) => void;
    onRowAction?: (action: string, rowId: string) => void;
    canDetail?: boolean;
    canDelete?: boolean;
  }) => (
    <div>
      <button
        type="button"
        data-testid="gantt-chart-stub"
        onClick={() => props.onTaskBarClick?.('t-10')}
      >
        条形
      </button>
      {props.canDetail ? (
        <button
          type="button"
          data-testid="gantt-action-detail"
          onClick={() => props.onRowAction?.('detail', 't-10')}
        >
          详情
        </button>
      ) : null}
      {props.canDelete ? (
        <button
          type="button"
          data-testid="gantt-action-delete"
          onClick={() => props.onRowAction?.('delete', 't-10')}
        >
          删除
        </button>
      ) : null}
    </div>
  ),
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

/** 甘特的视图切换器：点它要能切回去（issue #282） */
function renderGantt(onViewChange = vi.fn()) {
  return render(<TaskGantt view="gantt" onViewChange={onViewChange} />);
}

describe('任务甘特视图的白底卡片（issue #277）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('根容器是 ProCard：白底与列表视图同款同源', async () => {
    const { container } = await renderGantt();

    // ⚠️ 甘特以前是「裸 div」⇒ 灰底直接透出来（与列表视图不一致）
    const card = container.querySelector('.ant-pro-card');
    expect(card, '甘特的根容器应该是 ProCard（白底由它提供）').toBeTruthy();
    // e2e 靠它定位那张白卡
    expect(card?.getAttribute('data-testid')).toBe('task-view-card');
  });

  it('标题在 ProCard 的标题栏里（标题与白底同一个组件提供）', async () => {
    const { container } = await renderGantt();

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
        <TaskGantt view="gantt" onViewChange={vi.fn()} />
      </div>,
    );

    const card = container.querySelector('[data-testid="task-view-card"]');
    await vi.waitFor(() => {
      expect(card?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });
});

/**
 * **视图切换器的落点**（issue #282）。
 *
 * 切换器从工作台**挪进各个视图**了 ⇒ 甘特也得有一个
 * ⇒ 落在 `ProCard` 的 **`extra`**（标题行右侧）
 * ⇒ 否则切到甘特就**回不来**了。
 *
 * ⚠️ **注意与卡片里那个「日/周/月」的 `Segmented` 区分** —— 那是缩放级别。
 */
describe('任务甘特视图的视图切换器（issue #282）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('切换器在卡片标题行右侧（ProCard 的 extra）', async () => {
    const { container } = await renderGantt();

    const extra = container.querySelector('.ant-pro-card-extra');
    expect(
      extra,
      '甘特的卡片标题行右侧没有切换器 ⇒ 切到甘特就回不来了',
    ).toBeTruthy();

    const segmented = extra?.querySelector('.ant-segmented');
    expect(segmented, 'extra 里没有切换器').toBeTruthy();

    // 选中项 = 当前视图
    expect(
      segmented?.querySelector('.ant-segmented-item-selected')?.textContent,
    ).toBe('甘特');
  });

  it('点切换器 ⇒ 回调带上被点的那个视图（切得回去）', async () => {
    const onViewChange = vi.fn();
    const { getByText } = await renderGantt(onViewChange);

    await getByText('看板').click();

    expect(onViewChange).toHaveBeenCalledWith('board');
  });
});

/**
 * **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` prop**（不是「有没有 projectId」）：
 *    详情页里三个视图**都不套白卡**（列表 `cardProps={false}` + 看板/甘特
 *    去掉 `ProCard`）⇒ 三个视图**一致**；独立页**保持现状**（仍有白卡）。
 */
describe('任务甘特视图 · 详情页的页签（issue #336）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('embedded：没有 ProCard（没有白卡）', async () => {
    const { container } = await render(
      <TaskGantt view="gantt" onViewChange={vi.fn()} embedded />,
    );

    expect(
      container.querySelector('.ant-pro-card'),
      '详情页的页签里不该有白卡（否则三个视图不一致）',
    ).toBeFalsy();
  });

  it('embedded：标题与切换器都还在（切过去回得来）', async () => {
    const { container } = await render(
      <TaskGantt view="gantt" onViewChange={vi.fn()} embedded />,
    );

    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
    expect(
      container.querySelector('.ant-segmented'),
      '没有切换器 ⇒ 切到甘特就回不来了',
    ).toBeTruthy();
  });

  it('embedded：容器高度是「量出来」的（ref 落在容器根节点上）', async () => {
    // ⚠️ **这条盯的是 ref 有没有真的落到那个 div 上**：
    //    ref 断了 ⇒ 量不到 ⇒ 高度会停在兜底值（420）⇒ 撑破内容区。
    const { container } = await render(
      <div style={{ height: 600, overflowY: 'auto' }}>
        <TaskGantt view="gantt" onViewChange={vi.fn()} embedded />
      </div>,
    );

    const box = container.querySelector('[data-testid="task-view-container"]');
    await vi.waitFor(() => {
      expect(box?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });

  it('不传 embedded：仍是 ProCard（独立页保持现状）', async () => {
    const { container } = await renderGantt();

    expect(
      container.querySelector('.ant-pro-card'),
      '独立页的白卡被这次改动波及了',
    ).toBeTruthy();
  });
});

/**
 * **点条形 ⇒ 打开详情抽屉**（issue #375）。
 *
 * ⭐ **复用现有的 `TaskDetailDrawer`**（不新建）⇒ 与列表 / 看板**同一个组件**、
 *    **同一份内容**（验收标准 1）。
 * ⭐ **权限沿用已有的 `…:query`** ⇒ **没权限 ⇒ 连抽屉都不渲染**。
 */
describe('任务甘特视图 · 点条形打开详情（issue #375）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.ganttTaskCount = 1;
    mocks.ganttTasks = [
      { id: 10, title: '任务甲', project_id: 1, status_code: 'doing' },
    ];
  });

  afterEach(async () => {
    await cleanup();
    // ⚠️ 复位 ⇒ 别的 describe 里「甘特里没有任务」这件事一个字没变
    mocks.ganttTaskCount = 0;
    mocks.ganttTasks = [];
  });

  /** 抽屉（portal 渲染 ⇒ 从 document 里找） */
  function drawer(): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      '[data-testid="task-detail-drawer"]',
    );
  }

  it('点条形 ⇒ 打开详情抽屉（内容是那一条任务）', async () => {
    const { container } = await renderGantt();

    const stub = container.querySelector(
      '[data-testid="gantt-chart-stub"]',
    ) as HTMLElement;
    expect(stub, '甘特图没挂载').toBeTruthy();

    stub.click();

    await vi.waitFor(() => {
      expect(drawer()?.textContent).toContain('任务甲');
    });
  });

  it('没 query 权限 ⇒ 点条形什么也不发生（连抽屉都不渲染）', async () => {
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_task:query',
    );
    const { container } = await renderGantt();

    const stub = container.querySelector(
      '[data-testid="gantt-chart-stub"]',
    ) as HTMLElement;
    stub.click();

    await new Promise((resolve) => {
      setTimeout(resolve, 120);
    });
    expect(drawer(), '没权限却弹出了抽屉').toBeNull();
  });
});

/**
 * **操作列的「详情」按钮**（issue #417）。
 *
 * ⭐ **入口与交互形态跟列表视图统一**：甘特左表格的任务行上有「详情」按钮
 *    （与列表同名同序：详情 / 编辑 / 删除）⇒ 点它打开**同一个**
 *    `TaskDetailDrawer`。
 * ⭐ **点条形开详情不许退化**（issue #375 的行为）。
 */
describe('任务甘特视图 · 操作列的「详情」按钮（issue #417）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.ganttTaskCount = 1;
    mocks.ganttTasks = [
      { id: 10, title: '任务甲', project_id: 1, status_code: 'doing' },
    ];
  });

  afterEach(async () => {
    await cleanup();
    // ⚠️ 复位 ⇒ 别的 describe 里「甘特里没有任务」这件事一个字没变
    mocks.ganttTaskCount = 0;
    mocks.ganttTasks = [];
  });

  /** 抽屉（portal 渲染 ⇒ 从 document 里找） */
  function drawer(): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      '[data-testid="task-detail-drawer"]',
    );
  }

  it('操作列有「详情」按钮（有 query 权限就给入口）', async () => {
    const { container } = await renderGantt();

    const detail = container.querySelector(
      '[data-testid="gantt-action-detail"]',
    );
    expect(detail, '甘特左表格的操作列没有「详情」入口').toBeTruthy();
  });

  it('点「详情」按钮 ⇒ 打开**同一个**详情抽屉（内容是那一条任务）', async () => {
    const { container } = await renderGantt();

    const detail = container.querySelector(
      '[data-testid="gantt-action-detail"]',
    ) as HTMLElement;
    detail.click();

    await vi.waitFor(() => {
      expect(drawer()?.textContent).toContain('任务甲');
    });
  });

  it('没 query 权限 ⇒ **不渲染**「详情」按钮（与列表口径一致）', async () => {
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_task:query',
    );
    const { container } = await renderGantt();

    expect(
      container.querySelector('[data-testid="gantt-action-detail"]'),
      '没权限却给了「详情」入口',
    ).toBeNull();
  });

  it('**点条形仍然能开详情**（issue #375 的行为不许退化）', async () => {
    const { container } = await renderGantt();

    const stub = container.querySelector(
      '[data-testid="gantt-chart-stub"]',
    ) as HTMLElement;
    stub.click();

    await vi.waitFor(() => {
      expect(drawer()?.textContent).toContain('任务甲');
    });
  });

  /**
   * **删除二次确认的文案与按钮语义**（issue #417 · 丙）
   * ⇒ 与列表的 `Popconfirm` **逐字一致**（共用 `deleteConfirmText.ts`）。
   */
  it('点「删除」⇒ 二次确认弹窗的文案与按钮语义与列表一致', async () => {
    // ⚠️ 删除的确认弹窗走 antd 的 `App` 实例（主题才跟着）
    //    ⇒ 这里要套一层 `<App>`
    const { container } = await render(
      <App>
        <TaskGantt view="gantt" onViewChange={vi.fn()} />
      </App>,
    );

    const del = container.querySelector(
      '[data-testid="gantt-action-delete"]',
    ) as HTMLElement;
    del.click();

    await vi.waitFor(() => {
      const dialog = document.querySelector('.ant-modal-confirm');
      expect(dialog, '删除没有二次确认').toBeTruthy();
      // 标题：与列表的 Popconfirm 逐字一致
      expect(dialog?.textContent).toContain('确认删除该任务?');
      // 内容：带任务名
      expect(dialog?.textContent).toContain('任务甲');
    });

    // 按钮语义：危险的「删除」+「取消」
    // ⚠️ antd 会在**两个汉字**中间插一个空格（排版用）⇒ 先去掉空白再比
    const ok = document.querySelector(
      '.ant-modal-confirm-btns .ant-btn-primary',
    );
    expect((ok?.textContent ?? '').replace(/\s/g, '')).toBe('删除');
    expect(ok?.className).toContain('ant-btn-dangerous');
    const cancel = document.querySelector(
      '.ant-modal-confirm-btns .ant-btn:not(.ant-btn-primary)',
    );
    expect((cancel?.textContent ?? '').replace(/\s/g, '')).toBe('取消');
  });
});

/**
 * **搜索与筛选跨视图共享**（issue #418）—— 甘特接入**同款**工具栏。
 *
 * 钉死三件事：
 * 1. 甘特工具栏上有**与列表同一个**的搜索框 + 筛选面板
 *    （同一个 `TaskToolbar` 组件 ⇒ 同样的 testid）；
 * 2. 甘特**没有**残留的「按项目筛选」下拉
 *    ⇒ 那个能力并进了筛选面板的「所属项目」（不许两处都留）；
 * 3. 甘特把**共享的那一份**过滤交给数据 hook
 *    ⇒ 画出来的条形集合 == 列表里看到的行集合。
 */
describe('任务甘特视图 · 跨视图共享的搜索与筛选（issue #418）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('工具栏上有同款搜索框 + 筛选面板（与列表同一个组件）', async () => {
    const { container } = await renderGantt();

    expect(
      container.querySelector('[data-testid="task-search-input"]'),
      '甘特工具栏上没有搜索框 ⇒ 甘特里搜不了',
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="task-search-button"]'),
      '甘特工具栏上没有搜索按钮',
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="task-filter-button"]'),
      '甘特工具栏上没有筛选面板 ⇒ 甘特里筛不了',
    ).toBeTruthy();
  });

  it('**没有**「按项目筛选」下拉（那个能力并进筛选面板的「所属项目」）', async () => {
    const { container } = await renderGantt();

    const placeholders = Array.from(
      container.querySelectorAll('input[placeholder]'),
    ).map((input) => input.getAttribute('placeholder'));
    expect(
      placeholders,
      '甘特里还留着「按项目筛选」下拉 ⇒ 两处都能按项目筛（验收标准第 5 条）',
    ).not.toContain('按项目筛选');
  });

  it('把共享的那份过滤交给数据 hook（过滤只有一处）', async () => {
    // ⚠️ `useGanttTasks` 被 mock 了 ⇒ 断言「传下去的 filter 是个函数」
    //    （真过滤的结果由 e2e 的「行集合 == 条形集合」那条钉住）
    mocks.ganttOptions = undefined;
    await renderGantt();

    const options = mocks.ganttOptions as
      | { filter?: (tasks: unknown[]) => unknown[] }
      | undefined;
    expect(
      typeof options?.filter,
      '甘特没有把共享的过滤交给 useGanttTasks ⇒ 甘特与列表各筛一遍',
    ).toBe('function');
  });
});
