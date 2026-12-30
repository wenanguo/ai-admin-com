import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 任务列表的**接线**测试（真实组件 + 真实 ProTable + 假数据）。
 *
 * 钉死四件事：
 * 1. 工具栏上有「搜索框（**右侧放大镜按钮**）+ 筛选」（**没有**独立的「查询」按钮 —— issue #342）；
 * 2. **ProTable 自带的查询表单没了**（搜索与筛选收进工具栏了）；
 * 3. 点右侧放大镜后，表格真的按标题过滤了（条件经 `params` 传进 `request` ⇒
 *    走的还是 `filterTasks` ⇒ 语义与改造前一致）；
 * 4. 点「筛选」能弹出筛选面板。
 *
 * #282 追加：**视图切换器**（列表 / 看板 / 甘特）落在**工具栏行末尾**
 *    ⇒ 见下面那个 `describe`。
 */

const mocks = vi.hoisted(() => ({
  listTasks: vi.fn(),
  listProjects: vi.fn(),
  listMilestones: vi.fn(),
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
  /** 批量删除调它（issue #472）—— 删除接口的入参是**裸数组** */
  deleteTasks: vi.fn(),
  /** 评论列表（issue #493 的评论面板） */
  listComments: vi.fn(),
  /**
   * 权限白名单（**null = 全给**）。
   *
   * ⚠️ **默认 null** ⇒ 既有用例的行为一个字没变（全部有权限）。
   *    只有要验「权限不足时那个按钮**不出现**」的用例才把它设成集合。
   */
  grantedPerms: null as null | Set<string>,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTasks: mocks.deleteTasks,
  /** 详情抽屉的「刷新」按钮用（issue #370）—— 抽屉**打开时**不调它 */
  getTaskDetail: vi.fn(),
  /** 导入导出（issue #434）—— 这些用例不碰它们 */
  exportTasks: vi.fn(),
  importTasks: vi.fn(),
  downloadTaskTemplate: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

// 评论 service（issue #493）—— 打桩才能断言**请求体**
vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import type { TaskOut } from '@/services/api/pm/task';
import { TaskListView } from './TaskListView';
import { SharedTaskFiltersProvider } from './useSharedTaskFilters';
import type { TaskFilterValues } from './useTaskFilters';

const TASKS = [
  { id: 1, title: '部署服务', status_code: 'doing', project_id: 1 },
  { id: 2, title: '写文档', status_code: 'todo', project_id: 1 },
  { id: 3, title: '部署脚本', status_code: 'done', project_id: 2 },
];

function setup() {
  // ⚠️ 权限白名单**每个用例都复位** ⇒ 上一个用例的「没权限」不会毒化下一个
  mocks.grantedPerms = null;
  mocks.deleteTasks.mockReset();
  mocks.deleteTasks.mockResolvedValue({ data: null, success: true });
  mocks.listTasks.mockResolvedValue({
    data: { items: TASKS, total: TASKS.length },
  });
  mocks.listProjects.mockResolvedValue({
    data: {
      items: [
        { id: 1, name: '项目一' },
        { id: 2, name: '项目二' },
      ],
      total: 2,
    },
  });
  mocks.listMilestones.mockResolvedValue({ data: { items: [], total: 0 } });
  mocks.listComments.mockResolvedValue({ data: { items: [] } });
  mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_task_status'
        ? [{ dict_value: 'doing', dict_label: '进行中', list_class: 'blue' }]
        : [],
  }));
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的空结果会毒化后一个
  clearDictOptionsCache();
}

async function renderList(
  onViewChange = vi.fn(),
  embedded = false,
  projectId?: number,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      {/*
        ⚠️ `view` / `onViewChange` **必传**（issue #282）：
        切换器住在列表视图的工具栏行里 ⇒ 它得知道当前是哪个视图。
      */}
      <TaskListView
        view="list"
        onViewChange={onViewChange}
        embedded={embedded}
        projectId={projectId}
      />
    </QueryClientProvider>,
  );
}

/**
 * 搜索框里那个真正的 `<input>`。
 *
 * ⚠️ **issue #342**：`Input.Search` 会把 `data-*` 属性放到**根节点**上
 *    （antd 的 `pickAttrs(restProps, { data: true })`）⇒ `getByTestId` 拿到的是
 *    外层那个 `div` ⇒ 要往里找一层才是输入框。
 */
function searchInput(root: Element): HTMLInputElement {
  const input = root.querySelector('input');
  if (!input) throw new Error('搜索框里没有 input');
  return input as HTMLInputElement;
}

describe('TaskListView 的工具栏', () => {
  it('有搜索框（右侧放大镜）与筛选、没有独立的「查询」按钮；ProTable 自带的查询表单不见了', async () => {
    setup();
    const { getByTestId } = await renderList();

    await expect.element(getByTestId('task-search-input')).toBeVisible();
    // ⚠️ issue #342：独立的「查询」按钮没了 ⇒ 职责由**右侧那个放大镜**接管
    await expect.element(getByTestId('task-search-button')).toBeVisible();
    expect(document.querySelector('[data-testid="task-query-button"]')).toBeNull();
    await expect.element(getByTestId('task-filter-button')).toBeVisible();

    // ⚠️ 查询表单（ProTable 自带的那一整块）不该在了
    expect(document.querySelector('.ant-pro-query-filter')).toBeNull();
  });

  it('点右侧放大镜后，表格按标题过滤（条件经 params 走 filterTasks）', async () => {
    setup();
    const { getByTestId } = await renderList();

    // 三行都在
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(3);
    });

    const input = searchInput(getByTestId('task-search-input').element());
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, '部署');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await getByTestId('task-search-button').click();

    await vi.waitFor(() => {
      const rows = document.querySelectorAll(
        '.ant-table-tbody tr.ant-table-row',
      );
      expect(rows.length).toBe(2);
    });
  });

  it('点「筛选」弹出筛选面板', async () => {
    setup();
    const { getByTestId } = await renderList();

    await getByTestId('task-filter-button').click();

    await expect.element(getByTestId('filter-status')).toBeVisible();
  });

  it('筛选面板里选状态 → 点「确定」→ 表格按状态过滤', async () => {
    setup();
    const { getByTestId, getByText } = await renderList();

    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(3);
    });

    await getByTestId('task-filter-button').click();

    // 打开「状态」下拉（antd 6 的 Select 是 mousedown 打开的）
    const combo = document.querySelector(
      '[data-testid="filter-status"] input[role="combobox"]',
    );
    expect(combo).toBeTruthy();
    combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-select-dropdown')).toBeTruthy();
    });

    // 选「进行中」（表格里的状态标签也写着「进行中」⇒ 取下拉里的那一个）
    await getByText('进行中').nth(1).click();

    // 点「确定」⇒ 生效
    await getByTestId('filter-apply').click();

    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(1);
    });
  });
});

/**
 * 标题「任务管理」的**位置**（issue #272）。
 *
 * 标题挪到了**表格上方那一行**：与搜索框 / 查询 / 筛选**同行、靠左**
 * ⇒ 与里程碑页（`MilestoneListView` 的 `headerTitle="里程碑管理"`）同构。
 *
 * ⚠️ 断言的是**结构**（ProTable 工具栏行的左半边 / 右半边）
 *    ⇒ 不依赖窗口宽度 ⇒ 窄屏下也不 flaky。
 */
describe('TaskListView 的标题', () => {
  it('「任务管理」在表格上方那一行：与搜索框同行、靠左', async () => {
    setup();
    const { getByText } = await renderList();

    const title = getByText('任务管理');
    await expect.element(title).toBeVisible();

    // 标题落在 ProTable 的**工具栏行**里（不是页面顶上那一行）
    const toolbar = document.querySelector(
      '.ant-pro-table-list-toolbar-container',
    );
    expect(toolbar, '表格上方没有工具栏行').toBeTruthy();
    expect(toolbar?.contains(title.element())).toBe(true);

    // **靠左**：标题在那一行的左半边（`-left`）
    const left = toolbar?.querySelector('.ant-pro-table-list-toolbar-left');
    expect(left?.contains(title.element())).toBe(true);

    // **同行**：搜索框在同一个工具栏行里（右半边 `-right`）
    const right = toolbar?.querySelector('.ant-pro-table-list-toolbar-right');
    const search = document.querySelector('[data-testid="task-search-input"]');
    expect(right?.contains(search)).toBe(true);
  });
});

/**
 * **视图切换器的位置**（issue #282 · **#661 改成新口径**）。
 *
 * 人 2026-12-04 的原话：「把列表 看板 甘特 的切换按钮放到查询/新增 按钮一行里面，放最右边」。
 * 人 2026-12-29 补充：列表视图的切换器要挪到**刷新/密度/列设置三个图标的右边**。
 *
 * ⇒ 断言的是**结构**（工具栏行的右半边 · 在「新增」之后 · 在那三个默认图标之后）
 *    ⇒ 不依赖窗口宽度 ⇒ 窄屏下也不 flaky。
 */
describe('TaskListView 的视图切换器（issue #282 · #661）', () => {
  it('切换器在「查询/新增」那一行里，且在那三个默认图标的右边（真正最右）', async () => {
    setup();
    const { getByTestId } = await renderList();

    // 工具栏行的**右半边**（搜索 / 查询 / 筛选 / 新增 / 切换器都在这儿）
    const right = document.querySelector('.ant-pro-table-list-toolbar-right');
    expect(right, '表格上方没有工具栏行的右半边').toBeTruthy();

    // 切换器在那**一行**里（不是页面顶上那一行）
    const segmented = right?.querySelector('.ant-segmented');
    expect(
      segmented,
      '工具栏行里没有切换器 ⇒ 又跑回工作台上那一行了',
    ).toBeTruthy();

    // **最右**：在「新增」按钮**之后**
    const createButton = Array.from(
      right?.querySelectorAll('button') ?? [],
    ).find((button) => button.textContent?.trim() === '新增');
    expect(createButton, '工具栏行里没有「新增」按钮').toBeTruthy();
    expect(
      Boolean(
        createButton &&
          segmented &&
          createButton.compareDocumentPosition(segmented) &
            Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      '切换器不在「新增」之后 ⇒ 它不在最右',
    ).toBe(true);

    // ⭐ issue #661：切换器在**最右容器**里、且在那三个默认图标的**右边**
    const settingItems = Array.from(
      document.querySelectorAll('.ant-pro-table-list-toolbar-setting-item'),
    );
    const iconItems = settingItems.filter(
      (item) => !item.querySelector('.ant-segmented'),
    );
    const switcherItem = settingItems.find((item) =>
      item.querySelector('.ant-segmented'),
    );
    expect(
      iconItems.length,
      '默认的三个图标（刷新/密度/列设置）不在了 ⇒ 「贴右」的口径变了',
    ).toBe(3);
    expect(switcherItem, '切换器不在最右容器里').toBeTruthy();
    expect(
      Boolean(
        iconItems[iconItems.length - 1] &&
          switcherItem &&
          iconItems[iconItems.length - 1].compareDocumentPosition(
            switcherItem,
          ) &
            Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      '切换器不在那三个默认图标的右边 ⇒ 它又回到 #358 的旧位置（齿轮左边）',
    ).toBe(true);

    // 选中项 = 当前视图
    expect(
      segmented?.querySelector('.ant-segmented-item-selected')?.textContent,
    ).toBe('列表');

    // 搜索框也在同一行（同一行 ⇒ 人要的那个「一行」）
    expect(right?.contains(getByTestId('task-search-input').element())).toBe(
      true,
    );
  });

  it('点切换器 ⇒ 回调带上被点的那个视图（切得回去）', async () => {
    setup();
    const onViewChange = vi.fn();
    const { getByText } = await renderList(onViewChange);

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
describe('TaskListView · 详情页的页签（issue #336）', () => {
  it('embedded：ProTable 不再包那张 ProCard（没有白卡）', async () => {
    setup();
    const { container } = await renderList(vi.fn(), true);

    expect(
      container.querySelector('.ant-pro-card'),
      '详情页的页签里不该有白卡（否则三个视图不一致）',
    ).toBeFalsy();
  });

  it('不传 embedded：仍有白卡（独立页保持现状）', async () => {
    setup();
    const { container } = await renderList();

    expect(
      container.querySelector('.ant-pro-card'),
      '独立页的白卡被这次改动波及了',
    ).toBeTruthy();
  });
});

/**
 * **「详情」入口（只读抽屉）** —— issue #359。
 *
 * 钉死四件事：
 * 1. 每行都有「详情」按钮，且在「编辑」**左边**（只读入口在前）；
 * 2. 点「详情」打开**只读**抽屉（里面一个输入框都没有）；
 * 3. 「详情」**不需要 `update` 权限**（只要 `query`）⇒ 只给 query 也在；
 * 4. **没有 `query` 权限 ⇒ 「详情」按钮整个不出现**（不是禁用）。
 */
describe('TaskListView 的「详情」入口（issue #359）', () => {
  /** 第一行的操作列里那几个按钮的文案（按顺序）。 */
  function firstRowButtons(): string[] {
    const row = document.querySelector('.ant-table-tbody tr.ant-table-row');
    return Array.from(row?.querySelectorAll('button') ?? []).map(
      (button) => button.textContent?.trim() ?? '',
    );
  }

  async function waitForRows() {
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(3);
    });
  }

  it('每行都有「详情」按钮，且在「编辑」左边', async () => {
    setup();
    await renderList();
    await waitForRows();

    const buttons = firstRowButtons();
    expect(buttons, '操作列里没有「详情」按钮').toContain('详情');
    expect(buttons.indexOf('详情')).toBeLessThan(buttons.indexOf('编辑'));
  });

  it('点「详情」打开只读抽屉（没有输入框 · 顶部**不再有**那条讲数据来源的提示框）', async () => {
    setup();
    await renderList();
    await waitForRows();

    const detailButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '.ant-table-tbody tr.ant-table-row button',
      ),
    ).find((button) => button.textContent?.trim() === '详情');
    expect(detailButton, '找不到「详情」按钮').toBeTruthy();
    detailButton?.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="task-detail-drawer"]'),
        '点「详情」没打开抽屉',
      ).toBeTruthy();
    });

    const drawer = document.querySelector<HTMLElement>(
      '[data-testid="task-detail-drawer"]',
    );
    // ⛔ issue #584：那条讲数据来源的提示框删掉了 ⇒ 钉住「不存在」
    expect(drawer?.textContent ?? '').not.toContain('数据来自当前视图快照');
    // 只读 ⇒ **详情区**里一个可编辑控件都没有
    // （⭐ issue #584：抽屉里多了评论输入框 ⇒ 「只读」收窄到**详情区**）
    const details = drawer?.querySelector<HTMLElement>(
      '[data-testid="task-detail-details"]',
    );
    expect(details?.querySelectorAll('input').length ?? 1).toBe(0);
    expect(details?.querySelectorAll('textarea').length ?? 1).toBe(0);
  });

  it('「详情」只要 `query` 权限（不需要 `update`）', async () => {
    setup();
    // 只有查询权限 ⇒ 「详情」照样在（「编辑」会变禁用，但那是另一件事）
    mocks.grantedPerms = new Set(['module_pm_project:pm_task:query']);
    await renderList();
    await waitForRows();

    expect(firstRowButtons()).toContain('详情');
  });

  it('没有 `query` 权限 ⇒ 「详情」按钮整个不出现', async () => {
    setup();
    mocks.grantedPerms = new Set([
      'module_pm_project:pm_task:update',
      'module_pm_project:pm_task:delete',
      'module_pm_project:pm_task:create',
    ]);
    await renderList();
    await waitForRows();

    const buttons = firstRowButtons();
    expect(buttons, '没权限时不该给一个点不开的「详情」').not.toContain('详情');
    // 别的按钮还在（只是被禁用）⇒ 这不是「整个操作列都没了」
    expect(buttons).toContain('编辑');
  });
});

/**
 * **通知跳转的落点**（issue #435）。
 *
 * 通知面板点一条「任务」类通知 ⇒ 跳到 `/pm/task?task_id=<id>`
 * ⇒ 列表视图要**自动打开那条任务的详情抽屉**（否则「点得进去」只是换了个页面）。
 */
describe('TaskListView 的 focusTaskId（issue #435）', () => {
  async function renderWithFocus(focusTaskId: number | null) {
    setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <TaskListView
          view="list"
          onViewChange={vi.fn()}
          focusTaskId={focusTaskId}
        />
      </QueryClientProvider>,
    );
  }

  it('focusTaskId 命中数据集 ⇒ 自动打开那条任务的详情抽屉', async () => {
    await renderWithFocus(2);

    await vi.waitFor(() => {
      expect(document.querySelector('.ant-drawer')).toBeTruthy();
    });
    expect(document.querySelector('.ant-drawer')?.textContent).toContain(
      '写文档',
    );
  });

  it('focusTaskId 不在数据集里 ⇒ 不开抽屉（不报错）', async () => {
    await renderWithFocus(999);

    // 等表格把数据渲染出来（说明组件确实跑起来了）
    await vi.waitFor(() => {
      expect(document.querySelectorAll('.ant-table-tbody tr').length).toBeGreaterThan(
        0,
      );
    });
    expect(document.querySelector('.ant-drawer')).toBeFalsy();
  });
});

/**
 * **批量删除**（issue #472）。
 *
 * 钉死验收标准：
 * 1. 四个列表都有多选（表头勾选框 + 行勾选框）；
 * 2. 勾选后出现「批量删除」按钮（未勾选时不出现）；
 * 3. 二次确认的文案里**带数量**；
 * 4. 删除成功 ⇒ 列表刷新 + **勾选清空**；
 * 5. 删除失败 ⇒ **不刷新** + **勾选保留**；
 * 6. 没有 `:delete` 权限 ⇒ 按钮**不渲染**。
 */
describe('TaskListView 的批量删除（issue #472）', () => {
  /** 表头的「全选」勾选框（勾上 ⇒ 本页的行全选） */
  function selectAllCheckbox(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>(
      '.ant-table-thead .ant-checkbox-input',
    );
  }

  /** 二次确认弹层里的「删除」按钮（别与行内的「删除」链接按钮混淆） */
  function popconfirmOkButton(): HTMLButtonElement | undefined {
    const pop = document.querySelector('.ant-popconfirm');
    return Array.from(pop?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent?.replace(/\s/g, '') === '删除',
    );
  }

  async function waitForRows(count: number) {
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(count);
    });
  }

  it('有勾选框；未勾选时「批量删除」按钮不出现', async () => {
    setup();
    await renderList();
    await waitForRows(3);

    // 表头有勾选框（多选能力在）
    expect(selectAllCheckbox(), '表头没有勾选框').toBeTruthy();
    // 行也有勾选框
    expect(
      document.querySelectorAll('.ant-table-tbody tr.ant-table-row .ant-checkbox-input').length,
    ).toBe(3);

    // 没勾选 ⇒ 「批量删除」按钮**不出现**
    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.replace(/\s/g, '') === '批量删除',
      ),
    ).toBe(false);
  });

  it('勾选后出现「批量删除」按钮；二次确认的文案里带数量', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(3);

    selectAllCheckbox()?.click();

    const batchButton = await getByText('批量删除');
    await expect.element(batchButton).toBeVisible();

    await batchButton.click();

    await vi.waitFor(() => {
      const pop = document.querySelector('.ant-popconfirm');
      expect(pop?.textContent ?? '').toContain('确认删除选中的 3 条任务');
      expect(pop?.textContent ?? '').toContain('选中的 3 条任务删除后不可恢复');
    });
  });

  it('确认 ⇒ 调 deleteTasks(裸数组) + 列表刷新 + 勾选清空', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(3);

    const listCallsBefore = mocks.listTasks.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();

    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      // ⚠️ 入参是**裸数组**（后端批量删除端点要的就是这个形状）
      expect(mocks.deleteTasks).toHaveBeenCalledWith([1, 2, 3]);
    });
    // 列表刷新了
    await vi.waitFor(() => {
      expect(mocks.listTasks.mock.calls.length).toBeGreaterThan(
        listCallsBefore,
      );
    });
    // 勾选清空 ⇒ 按钮又不见了
    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
  });

  it('删除失败 ⇒ 不刷新列表 + 勾选保留（能改选后重试）', async () => {
    setup();
    mocks.deleteTasks.mockRejectedValue(new Error('boom'));
    const { getByText } = await renderList();
    await waitForRows(3);

    const listCallsBefore = mocks.listTasks.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteTasks).toHaveBeenCalled();
    });
    // ⛔ 不刷新
    expect(mocks.listTasks.mock.calls.length).toBe(listCallsBefore);
    // ✅ 勾选保留 ⇒ 按钮还在
    await expect.element(getByText('批量删除')).toBeVisible();
  });

  it('没有 `:delete` 权限 ⇒ 「批量删除」按钮不渲染', async () => {
    setup();
    // 只给别的权限（没有 delete）
    mocks.grantedPerms = new Set([
      'module_pm_project:pm_task:query',
      'module_pm_project:pm_task:create',
      'module_pm_project:pm_task:update',
    ]);
    await renderList();
    await waitForRows(3);

    selectAllCheckbox()?.click();

    // 勾选了也没有按钮
    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.replace(/\s/g, '') === '批量删除',
      ),
    ).toBe(false);
  });
});

/**
 * **任务列表的「评论」入口**（issue #470 建立 · issue #493 泛化 · **issue #584 取消**）。
 *
 * 钉死两件事：
 * 1. ⛔ **操作列里不再有「评论」按钮**（issue #584：评论**并进详情抽屉**了）；
 * 2. ⭐ 改从「详情」进 ⇒ 评论**在抽屉里**取数（请求参数一个字没变）。
 */
describe('TaskListView 的「评论」入口（issue #584：并进详情抽屉了）', () => {
  async function waitForRows() {
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(3);
    });
  }

  /** 第一行的「评论」按钮（issue #584 之后**不该再有**） */
  function firstRowCommentButton(): HTMLButtonElement | undefined {
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '.ant-table-tbody tr.ant-table-row button',
      ),
    ).find((button) => button.textContent?.trim() === '评论');
  }

  it('⛔ 操作列里**不再有**「评论」按钮（issue #584）', async () => {
    setup();
    await renderList();
    await waitForRows();

    expect(
      firstRowCommentButton(),
      '操作列里还有「评论」按钮 ⇒ 评论还是分开的',
    ).toBeUndefined();
  });

  it('⭐ 改从「详情」进 ⇒ 评论在抽屉里按 target_type_code=task + target_id 取数', async () => {
    setup();
    await renderList();
    await waitForRows();

    const detailButton = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        '.ant-table-tbody tr.ant-table-row button',
      ),
    ).find((button) => button.textContent?.trim() === '详情');
    expect(detailButton, '操作列里没有「详情」按钮').toBeTruthy();
    detailButton?.click();

    await vi.waitFor(() => {
      expect(mocks.listComments).toHaveBeenCalled();
    });
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'task',
      target_id: 1,
      page_no: 1,
      page_size: 100,
    });
  });
});

/**
 * **列表视图 = 树形表格**（issue #562）。
 *
 * 第 4 个「树视图」没了 ⇒ 树结构**并进列表视图** ⇒ 下面钉死 #492 的行为
 * （**并入**列表的测试，**不许**因为组件被删就少覆盖）：
 *
 * 1. **按 `parent_id` 分层**：子任务缩进挂在父任务行下面，**默认全部展开**；
 * 2. **点箭头可收起 / 展开**；
 * 3. **筛选先过滤、再组树** ⇒ 树里看到的行集合 == 过滤后的任务集合（一条不少）；
 * 4. **超过 3 层**：数据一条不少（只是缩进到第 3 层）⇒ 且**有提示**（不静默）；
 * 5. **孤儿任务**（父不存在）当根显示 ⇒ **有提示**；
 * 6. **父子成环**当根显示（不死循环）⇒ **有提示**；
 * 7. **树形表格不分页** ⇒ 超过一页大小的行也**全部可达**。
 */

/** 树形表格里的所有行（DOM 顺序） */
function treeRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row'),
  );
}

/** 每一行的标题 */
function treeRowTitles(): string[] {
  return treeRows().map(
    (row) =>
      row.querySelector('[data-role="task-tree-title"]')?.textContent ?? '',
  );
}

/** 某一行的展开 / 收起按钮 */
function toggleOf(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>('[data-testid="task-tree-toggle"]');
}

/**
 * 某一行的展开 / 收起图标名（antd 图标自带的 `aria-label`，如 `plus-square` / `minus-square`）。
 * ⚠️ 图标样式与里程碑列表的展开图标同款（issue #609）⇒ 折叠 `+` 方框 · 展开 `-` 方框。
 */
function toggleIconName(row: HTMLElement): string | null {
  return (
    row
      .querySelector<HTMLElement>('[data-role="task-tree-toggle-icon"] .anticon')
      ?.getAttribute('aria-label') ?? null
  );
}

describe('TaskListView 的树形结构（issue #562）', () => {
  /** 造一条任务 */
  function task(
    id: number,
    parentId: number | null,
    title: string,
    extra?: Partial<TaskOut>,
  ): TaskOut {
    return { id, parent_id: parentId, title, ...extra };
  }

  /** 用一批任务渲染列表视图（可带初始筛选条件） */
  async function renderWithTasks(
    tasks: TaskOut[],
    initial?: { applied?: TaskFilterValues },
  ) {
    setup();
    mocks.listTasks.mockResolvedValue({
      data: { items: tasks, total: tasks.length },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <SharedTaskFiltersProvider initial={initial}>
          <TaskListView view="list" onViewChange={vi.fn()} />
        </SharedTaskFiltersProvider>
      </QueryClientProvider>,
    );
  }

  it('按 parent_id 分层：子任务缩进挂在父任务行下面，默认全部展开', async () => {
    await renderWithTasks([
      task(1, null, '根任务'),
      task(2, 1, '子任务'),
      task(3, 2, '孙任务'),
    ]);

    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['根任务', '子任务', '孙任务']);
    });

    // 层级：渲染层级（封顶 3 层）与真实层级都如实打在行上
    expect(treeRows().map((row) => row.getAttribute('data-level'))).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect(treeRows().map((row) => row.getAttribute('data-depth'))).toEqual([
      '1',
      '2',
      '3',
    ]);

    // 缩进：子任务比父任务多缩进一层
    const indents = treeRows().map(
      (row) =>
        row.querySelector<HTMLElement>('[data-role="task-tree-indent"]')?.style
          .width,
    );
    expect(indents).toEqual(['0px', '24px', '48px']);
  });

  it('点箭头 ⇒ 收起 / 展开（子任务出现 / 消失）', async () => {
    await renderWithTasks([task(1, null, '根任务'), task(2, 1, '子任务')]);

    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['根任务', '子任务']);
    });

    // 有子任务的行才有箭头
    const toggle = toggleOf(treeRows()[0]);
    expect(toggle, '有子任务的行没有展开 / 收起按钮').toBeTruthy();
    // 默认全部展开 ⇒ 图标是 `-` 方框（与里程碑列表的展开图标同款）
    expect(toggleIconName(treeRows()[0])).toBe('minus-square');
    toggle?.click();

    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['根任务']);
    });
    // 收起 ⇒ 图标变成 `+` 方框
    expect(toggleIconName(treeRows()[0])).toBe('plus-square');

    // 再点一下 ⇒ 展开回来
    toggleOf(treeRows()[0])?.click();
    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['根任务', '子任务']);
    });
    expect(toggleIconName(treeRows()[0])).toBe('minus-square');
  });

  it('筛选先过滤、再组树 ⇒ 行集合 == 过滤后的任务集合（一条不少）', async () => {
    await renderWithTasks(
      [
        task(1, null, '要做的任务', { status_code: 'doing' }),
        task(2, 1, '它的子任务', { status_code: 'todo' }),
        task(3, null, '别的任务', { status_code: 'todo' }),
      ],
      { applied: { status_code: 'todo' } },
    );

    // ⚠️ 只剩 status_code = todo 的两条（父被筛掉 ⇒ 子任务当根显示）
    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['它的子任务', '别的任务']);
    });
  });

  it('超过 3 层 ⇒ 数据一条不少（缩进封顶第 3 层）+ 有提示（不静默）', async () => {
    await renderWithTasks([
      task(1, null, '第 1 层'),
      task(2, 1, '第 2 层'),
      task(3, 2, '第 3 层'),
      task(4, 3, '第 4 层'),
      task(5, 4, '第 5 层'),
    ]);

    // ⚠️ **五条都在**（默认全部展开 ⇒ 一条都没被隐藏）
    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual([
        '第 1 层',
        '第 2 层',
        '第 3 层',
        '第 4 层',
        '第 5 层',
      ]);
    });

    // 渲染层级封顶在 3（真实层级仍在 ⇒ UI 能说清楚「它其实更深」）
    expect(treeRows().map((row) => row.getAttribute('data-level'))).toEqual([
      '1',
      '2',
      '3',
      '3',
      '3',
    ]);
    expect(treeRows().map((row) => row.getAttribute('data-depth'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);

    // 提示**照样出现**（不静默）
    const warning = document.querySelector(
      '[data-testid="task-tree-depth-warning"]',
    );
    expect(warning, '超过 3 层却没有提示 ⇒ 静默折叠了').toBeTruthy();
    expect(warning?.textContent).toContain('折叠');
  });

  it('孤儿任务（父不存在）⇒ 照样渲染（当根）+ 有提示', async () => {
    await renderWithTasks([task(1, null, '正常根'), task(2, 999, '孤儿任务')]);

    await vi.waitFor(() => {
      expect(treeRowTitles()).toEqual(['正常根', '孤儿任务']);
    });
    expect(
      document.querySelector('[data-testid="task-tree-orphan-warning"]'),
      '孤儿任务没有提示 ⇒ 用户以为它被丢了',
    ).toBeTruthy();
  });

  it('父子关系成环 ⇒ 不死循环、不丢数据（环上的任务当根）+ 有提示', async () => {
    await renderWithTasks([task(1, 2, 'A'), task(2, 1, 'B'), task(3, null, '正常根')]);

    await vi.waitFor(() => {
      expect(treeRowTitles().sort()).toEqual(['A', 'B', '正常根'].sort());
    });
    expect(
      document.querySelector('[data-testid="task-tree-cycle-warning"]'),
      '成环却没有提示',
    ).toBeTruthy();
  });

  it('树形表格不分页 ⇒ 超过一页大小的行也全部可达', async () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      task(index + 1, null, `任务 ${index + 1}`),
    );
    await renderWithTasks(many);

    await vi.waitFor(() => {
      expect(treeRows().length).toBe(12);
    });
    // ⚠️ 没有分页器（分页器只数根节点却渲染整棵树 ⇒ 会数错）
    expect(
      document.querySelector('.ant-pagination'),
      '树形表格不该有分页器',
    ).toBeFalsy();
  });
});

/**
 * **「所属项目」列**（issue #683）——
 *
 * 人 2026-12-28 原话：「项目详情里面的 里程碑，任务，风险 这三个列表里面都有
 * 所属项目列，作为在当前项目下，这一列应该隐藏，只保留单独点击进去的列表界面」
 *
 * ⇒ **项目详情页签**（传了 `projectId`）里**没有**这一列
 * （任务列的「所属项目」兼作**搜索表单项** ⇒ 随列一起消失
 * ⇒ 详情页签里本来就只能看当前项目 ⇒ 合理）；
 * ⇒ **独立列表页**（不传 `projectId`）**保留**（那里能按项目搜）。
 */
describe('TaskListView 的「所属项目」列（issue #683）', () => {
  /** 表头里的列名（按 DOM 顺序） */
  function headers(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll('.ant-table-thead th')).map(
      (th) => th.textContent?.trim() ?? '',
    );
  }

  it('项目详情模式（传了 projectId）：表头里**没有**「所属项目」', async () => {
    setup();
    const { container } = await renderList(vi.fn(), false, 7);

    expect(
      headers(container).join('|'),
      '详情页签里不该有「所属项目」列（当前就在这个项目下 ⇒ 冗余）',
    ).not.toContain('所属项目');
  });

  it('独立页（不传 projectId）：表头里**有**「所属项目」', async () => {
    setup();
    const { container } = await renderList();

    expect(
      headers(container).join('|'),
      '独立页要保留「所属项目」列（那里能按项目搜）',
    ).toContain('所属项目');
  });
});
