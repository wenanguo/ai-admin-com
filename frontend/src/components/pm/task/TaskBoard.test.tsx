/**
 * **任务看板视图**的测试（issue #277）。
 *
 * 钉死两件事（都是「结构性的」⇒ 改回去不会有编译错误，只会有体验回退）：
 *
 * 1. 看板的根容器是 **`ProCard`**
 *    ⇒ 白底（底色 / 圆角 / 内边距）由**同一个组件**提供
 *    ⇒ 与列表视图（ProTable 内部那个 ProCard）**同款同源**
 *    ⇒ 不是手写 `bg-white` 去「模仿」的白底；
 * 2. 标题在 **`ProCard` 的标题栏**里（`.ant-pro-card-title`）
 *    ⇒ 标题与白底**一处来源** ⇒ 三个视图都有「任务管理」。
 *
 * ⚠️ **取数与拖拽逻辑不在本用例的范围内** ⇒ `useBoardColumns` 换成固定数据
 *    （那些由 `useBoardColumns` 自己的用例与 playwright 的真浏览器用例把守）。
 *
 * #282 追加：**视图切换器**（列表 / 看板 / 甘特）落在 `ProCard` 的 `extra`
 *    ⇒ 见下面那个 `describe`。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
  /**
   * `useBoardColumns` 收到的**参数**（issue #418：看板把共享的那份过滤传下去）
   * ⇒ 用例断言「传下去的 filter 是个函数」。
   */
  boardOptions: undefined as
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

/** 看板的取数与分列：这里只关心「外壳」⇒ 换成固定数据 */
vi.mock('./useBoardColumns', () => ({
  useBoardColumns: (options?: {
    projectId?: number;
    filter?: (tasks: unknown[]) => unknown[];
  }) => {
    mocks.boardOptions = options;
    return {
      columns: [
        {
          status: 'todo',
          title: '待办',
          tasks: [
            {
              id: 31,
              title: '梳理需求清单',
              status_code: 'todo',
              priority_code: 'P1',
              estimate_hours: 3,
              due_date: '2026-12-31',
              assignee_by: { id: 1, name: '张三' },
            },
          ],
        },
      ],
      loading: false,
      total: 1,
      truncated: false,
      moveTask: vi.fn(),
      /** 重新取数（issue #673：新建完要刷新看板 ⇒ 必须传自己的 reload） */
      reload: vi.fn(),
      /** 任务 id → 标题（详情抽屉里显示父任务标题用 · issue #370） */
      taskTitles: new Map([[31, '梳理需求清单']]),
    };
  },
}));

/** 字典（卡片上的优先级标签用）：空壳，不发请求 */
vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: () => ({ options: [], loading: false }),
  // ⭐ issue #673：看板现在挂了 TaskModalForm ⇒ 它要用下拉适配器
  toProSelectRequest: () => async () => [],
}));

/**
 * 项目 / 里程碑的名字（**侧载**）—— 详情抽屉里要显示「所属项目 / 所属里程碑」
 * （issue #370）⇒ 这里换成空壳，不发请求。
 */
vi.mock('@/components/pm/useProjectNames', () => ({
  useProjectNames: () => ({
    projectNames: new Map(),
    milestoneNames: new Map(),
    // 筛选面板的「所属项目」候选（issue #418）
    projectOptions: [],
  }),
}));

/** 详情抽屉的 service（issue #370：抽屉**打开时**不请求 detail 接口） */
vi.mock('@/services/api/pm/task', () => ({
  getTaskDetail: vi.fn(),
  // issue #522：任务详情抽屉里的 AI 拆任务弹窗走现有 createTask（本文件不点开弹窗）
  createTask: vi.fn(),
  /**
   * ⭐ issue #673：看板现在挂了**同一个** `TaskModalForm`
   * ⇒ 它要从这个模块取 `listTasks`（远程搜候选）与增删改三个函数。
   */
  listTasks: vi.fn().mockResolvedValue({ data: { items: [] } }),
  updateTask: vi.fn(),
  deleteTasks: vi.fn(),
}));

/** 里程碑候选（TaskModalForm 里「所属里程碑」按项目远程拉） */
vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: vi.fn().mockResolvedValue({ data: { items: [] } }),
}));

import { TaskBoard } from './TaskBoard';

/** 看板的视图切换器：点它要能切回去（issue #282） */
function renderBoard(onViewChange = vi.fn()) {
  return render(<TaskBoard view="board" onViewChange={onViewChange} />);
}

describe('任务看板视图的白底卡片（issue #277）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('根容器是 ProCard：白底与列表视图同款同源', async () => {
    const { container } = await renderBoard();

    // ⚠️ 看板以前是「裸 div」⇒ 灰底直接透出来（与列表视图不一致）
    const card = container.querySelector('.ant-pro-card');
    expect(card, '看板的根容器应该是 ProCard（白底由它提供）').toBeTruthy();
    // e2e 靠它定位那张白卡
    expect(card?.getAttribute('data-testid')).toBe('task-view-card');
  });

  it('标题在 ProCard 的标题栏里（标题与白底同一个组件提供）', async () => {
    const { container } = await renderBoard();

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
        <TaskBoard view="board" onViewChange={vi.fn()} />
      </div>,
    );

    const card = container.querySelector('[data-testid="task-view-card"]');
    await vi.waitFor(() => {
      expect(card?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });

  it('卡片 body 装得下内容（列区不撑破卡片 ⇒ 页面不多一条滚动条）', async () => {
    const { container } = await renderBoard();

    const card = container.querySelector<HTMLElement>(
      '[data-testid="task-view-card"]',
    );
    const body = card?.querySelector<HTMLElement>('.ant-pro-card-body');
    expect(card).toBeTruthy();
    expect(body).toBeTruthy();

    const cardBox = card?.getBoundingClientRect();
    const bodyBox = body?.getBoundingClientRect();
    // body 有高度（不是塌成 0 ⇒ 列区没有地方待）
    expect(bodyBox?.height ?? 0).toBeGreaterThan(0);
    // body 的底边不超过卡片的底边（内容撑破卡片 ⇒ 页面会多一条外层滚动条）
    expect(bodyBox?.bottom ?? 0).toBeLessThanOrEqual(
      (cardBox?.bottom ?? 0) + 1,
    );
  });
});

/**
 * **视图切换器的落点**（issue #282）。
 *
 * 切换器从工作台**挪进各个视图**了 ⇒ 看板也得有一个
 * ⇒ 落在 `ProCard` 的 **`extra`**（标题行右侧）
 * ⇒ 否则切到看板就**回不来**了。
 */
describe('任务看板视图的视图切换器（issue #282）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('切换器在卡片标题行右侧（ProCard 的 extra）', async () => {
    const { container } = await renderBoard();

    const extra = container.querySelector('.ant-pro-card-extra');
    expect(
      extra,
      '看板的卡片标题行右侧没有切换器 ⇒ 切到看板就回不来了',
    ).toBeTruthy();

    const segmented = extra?.querySelector('.ant-segmented');
    expect(segmented, 'extra 里没有切换器').toBeTruthy();

    // 选中项 = 当前视图
    expect(
      segmented?.querySelector('.ant-segmented-item-selected')?.textContent,
    ).toBe('看板');
  });

  it('点切换器 ⇒ 回调带上被点的那个视图（切得回去）', async () => {
    const onViewChange = vi.fn();
    const { getByText } = await renderBoard(onViewChange);

    await getByText('列表').click();

    expect(onViewChange).toHaveBeenCalledWith('list');
  });
});

/**
 * **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` prop**（不是「有没有 projectId」）：
 *    详情页里三个视图**都不套白卡**（列表 `cardProps={false}` + 看板/甘特
 *    去掉 `ProCard`）⇒ 三个视图**一致**；独立页**保持现状**（仍有白卡）。
 */
describe('任务看板视图 · 详情页的页签（issue #336）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('embedded：没有 ProCard（没有白卡）', async () => {
    const { container } = await render(
      <TaskBoard view="board" onViewChange={vi.fn()} embedded />,
    );

    expect(
      container.querySelector('.ant-pro-card'),
      '详情页的页签里不该有白卡（否则三个视图不一致）',
    ).toBeFalsy();
  });

  it('embedded：标题与切换器都还在（切过去回得来）', async () => {
    const { container } = await render(
      <TaskBoard view="board" onViewChange={vi.fn()} embedded />,
    );

    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
    expect(
      container.querySelector('.ant-segmented'),
      '没有切换器 ⇒ 切到看板就回不来了',
    ).toBeTruthy();
  });

  it('embedded：容器高度是「量出来」的（ref 落在容器根节点上）', async () => {
    // ⚠️ **这条盯的是 ref 有没有真的落到那个 div 上**：
    //    ref 断了 ⇒ 量不到 ⇒ 高度会停在兜底值（420）⇒ 撑破内容区。
    const { container } = await render(
      <div style={{ height: 600, overflowY: 'auto' }}>
        <TaskBoard view="board" onViewChange={vi.fn()} embedded />
      </div>,
    );

    const box = container.querySelector('[data-testid="task-view-container"]');
    await vi.waitFor(() => {
      expect(box?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });

  it('不传 embedded：仍是 ProCard（独立页保持现状）', async () => {
    const { container } = await renderBoard();

    expect(
      container.querySelector('.ant-pro-card'),
      '独立页的白卡被这次改动波及了',
    ).toBeTruthy();
  });
});

/**
 * **看板的「新增」按钮**（issue #673）—— 人 2026-12-29 原话：「任务看板界面 少一个新增按钮」。
 *
 * 钉死三件事：
 * 1. 工具栏行（搜索 / 筛选那一行）**最右**有「新增」按钮（primary + `+` 图标）；
 * 2. 没有 `…:create` 权限时按钮**禁用**（可见但点不了 —— 与列表 / 甘特同口径）；
 * 3. 点它打开**同一个**新增任务弹窗（`TaskModalForm`，不许新造表单）。
 */
describe('任务看板视图的「新增」按钮（issue #673）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  /** 工具栏行里的「新增」按钮 */
  function createButton(container: HTMLElement): HTMLButtonElement | null {
    return container.querySelector<HTMLButtonElement>(
      '[data-testid="task-board-create"]',
    );
  }

  it('工具栏行最右有「新增」按钮（primary + 图标）', async () => {
    const { container } = await renderBoard();

    const button = createButton(container);
    expect(button, '看板没有「新增」按钮 ⇒ 人在看板里建不了任务').toBeTruthy();
    expect(button?.textContent?.trim(), '按钮文案统一为「新增」').toBe('新增');
    expect(
      button?.className,
      '「新增」要是主按钮（与列表 / 甘特同款）',
    ).toContain('ant-btn-primary');
  });

  it('没有 create 权限 ⇒ 按钮禁用（可见但点不了）', async () => {
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_project:pm_task:create',
    );

    const { container } = await renderBoard();

    const button = createButton(container);
    expect(button, '按钮应该还在（⛔ 不是隐藏）').toBeTruthy();
    expect(button?.disabled, '没有 create 权限时按钮应禁用').toBe(true);
  });

  it('点「新增」⇒ 打开新增任务弹窗（同一个 TaskModalForm）', async () => {
    const { container, getByText } = await renderBoard();

    await getByText('新增').click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('.ant-modal'),
        '点「新增」没有弹出任务弹窗',
      ).toBeTruthy();
    });
    expect(
      document.querySelector('.ant-modal')?.textContent ?? '',
      '弹窗标题应是「新增任务」（同一个 TaskModalForm）',
    ).toContain('新增任务');
  });
});

/**
 * **看板卡片的详情入口**（issue #370）。
 *
 * 钉死三件事：
 * 1. **点卡片** ⇒ 打开详情抽屉（**复用现有的 `TaskDetailDrawer`** ⇒ 内容一致）；
 * 2. **拖卡片** ⇒ **不**打开抽屉（拖拽是「改状态」，不是「看详情」）
 *    ⇒ 这是本单最容易踩的坑：**点与拖**用的是同一套鼠标事件；
 * 3. **没有 `…:query` 权限** ⇒ 点卡片**什么也不发生**（不弹抽屉）。
 */
describe('看板卡片的详情入口（issue #370）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  /** 抽屉是 portal 渲染的 ⇒ 要到整个 document 里找 */
  function detailDrawer(): HTMLElement | null {
    return document.querySelector<HTMLElement>(
      '[data-testid="task-detail-drawer"]',
    );
  }

  /** 在卡片上按一下（记位置） */
  function pointerDown(
    card: Element,
    x: number,
    y: number,
  ): void {
    card.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: x,
        clientY: y,
      }),
    );
  }

  /** 在卡片上点一下（带位置） */
  function clickAt(card: Element, x: number, y: number): void {
    card.dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }),
    );
  }

  it('点卡片 ⇒ 打开详情抽屉（内容就是这张卡片的数据）', async () => {
    const { container } = await renderBoard();

    const card = container.querySelector('[data-task-id="31"]');
    expect(card, '看板卡片没渲染出来').toBeTruthy();

    // 「点」：按下与松手之间几乎没动（≤ 5px）
    pointerDown(card as Element, 100, 100);
    clickAt(card as Element, 102, 101);

    await vi.waitFor(() => {
      expect(detailDrawer(), '点卡片没打开详情抽屉').toBeTruthy();
    });
    expect(detailDrawer()?.textContent ?? '').toContain('梳理需求清单');
  });

  it('**拖**卡片 ⇒ **不**打开抽屉（拖拽是改状态，不是看详情）', async () => {
    const { container } = await renderBoard();

    const card = container.querySelector('[data-task-id="31"]');
    expect(card).toBeTruthy();

    // 「拖」：按下之后位移很大（> 5px）⇒ 那是拖，不是点
    pointerDown(card as Element, 100, 100);
    clickAt(card as Element, 300, 260);

    await vi.waitFor(() => {
      expect(container.querySelector('[data-task-id="31"]')).toBeTruthy();
    });
    expect(
      detailDrawer(),
      '拖完松手就弹了抽屉 ⇒ 「拖拽改状态」被变成了「改状态 + 弹抽屉」',
    ).toBeFalsy();
  });

  it('拖起来（dragstart）之后松手 ⇒ **不**打开抽屉（浏览器兜底路径）', async () => {
    const { container } = await renderBoard();

    const card = container.querySelector('[data-task-id="31"]');
    expect(card).toBeTruthy();

    pointerDown(card as Element, 100, 100);
    card?.dispatchEvent(
      new DragEvent('dragstart', {
        bubbles: true,
        clientX: 100,
        clientY: 100,
        dataTransfer: new DataTransfer(),
      }),
    );
    // 拖拽结束时浏览器**可能**补一个 click ⇒ 也不能弹抽屉
    clickAt(card as Element, 101, 101);

    await vi.waitFor(() => {
      expect(container.querySelector('[data-task-id="31"]')).toBeTruthy();
    });
    expect(
      detailDrawer(),
      '拖拽结束后弹了抽屉 ⇒ 拖拽改状态被误伤',
    ).toBeFalsy();
  });

  it('没有 `…:query` 权限 ⇒ 点卡片**什么也不发生**（不弹抽屉）', async () => {
    // 只给 update（能拖、但不能读列表）—— 实际上看板本身也要 query
    // ⇒ 这里模拟「连看板都读不了」的角色：什么权限都不给。
    mocks.hasPermission.mockReturnValue(false);

    const { container } = await renderBoard();

    const card = container.querySelector('[data-task-id="31"]');
    expect(card).toBeTruthy();

    pointerDown(card as Element, 100, 100);
    clickAt(card as Element, 101, 101);

    await vi.waitFor(() => {
      expect(container.querySelector('[data-task-id="31"]')).toBeTruthy();
    });
    expect(
      detailDrawer(),
      '没权限却弹了抽屉 ⇒ 详情入口没按权限门控',
    ).toBeFalsy();
  });
});

/**
 * **搜索与筛选跨视图共享**（issue #418）—— 看板接上**同款**工具栏。
 *
 * 钉死两件事：
 * 1. 看板工具栏上有**与列表同一个**的搜索框 + 筛选面板；
 * 2. 看板把**共享的那一份**过滤交给数据 hook
 *    ⇒ 看板上的卡片集合 == 列表里看到的行集合。
 */
describe('任务看板视图 · 跨视图共享的搜索与筛选（issue #418）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.boardOptions = undefined;
  });

  afterEach(async () => {
    await cleanup();
  });

  it('工具栏上有同款搜索框 + 筛选面板（与列表同一个组件）', async () => {
    const { container } = await renderBoard();

    expect(
      container.querySelector('[data-testid="task-search-input"]'),
      '看板上没有搜索框 ⇒ 看板里搜不了',
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="task-search-button"]'),
      '看板上没有搜索按钮',
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="task-filter-button"]'),
      '看板上没有筛选面板 ⇒ 看板里筛不了',
    ).toBeTruthy();
  });

  it('把共享的那份过滤交给数据 hook（过滤只有一处）', async () => {
    await renderBoard();

    expect(
      typeof mocks.boardOptions?.filter,
      '看板没有把共享的过滤交给 useBoardColumns ⇒ 看板与列表各筛一遍',
    ).toBe('function');
  });
});
