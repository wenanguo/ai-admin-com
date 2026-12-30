import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 里程碑列表的**接线**测试（真实组件 + 真实 ProTable + 假后端）（issue #294）。
 *
 * ⚠️ **里程碑的筛选在后端跑**（`request={requestMilestones}` 是后端分页）
 *    ⇒ 本测试断言的是「**参数有没有按后端 API 的名字送到后端**」，
 *      而不是「表格有没有被本地过滤掉」⇒ 假后端按收到的参数过滤，
 *      行数的变化就成了「参数名对了」的证据。
 *
 * 钉死六件事：
 * 1. 工具栏上有「搜索框（**右侧放大镜按钮**）+ 筛选」（**没有**独立的「查询」按钮 —— issue #342）；
 * 2. **ProTable 自带的查询表单没了**（搜索与筛选收进工具栏了）；
 * 3. 打字**不**发请求；点右侧放大镜后才发，且带上 `name`；
 * 4. 筛选「确定」才应用 ⇒ 请求带上 `status_code`；
 * 5. ⚠️ **每一次请求都带着 `order_by`**（竖排时间线的行序不许丢）；
 * 6. 「新增」按钮仍在工具栏的**右边**（位置与权限判断没变）。
 */

const mocks = vi.hoisted(() => ({
  listMilestones: vi.fn(),
  getDictDataByType: vi.fn(),
  listProjects: vi.fn(),
  /** 批量删除调它（issue #472）—— 入参是**裸数组** */
  deleteMilestones: vi.fn(),
  /** 权限判断（可控 ⇒ 能验「没权限时那个按钮**不出现**」） */
  hasPermission: vi.fn<(code: string) => boolean>(),
  /** 任务列表（issue #602 的行展开子表） */
  listTasks: vi.fn((_params: Record<string, unknown>) => Promise.resolve({ data: { items: [] as unknown[], total: 0 } })),
  /** 评论列表（任务详情抽屉里的评论区 · #584） */
  listComments: vi.fn((_params?: Record<string, unknown>) => Promise.resolve({ data: { items: [] as unknown[] } })),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
  // ⚠️ 详情抽屉的「刷新」按钮会调它（issue #433）—— 本用例不点那个按钮
  getMilestoneDetail: vi.fn(),
  createMilestone: vi.fn(),
  updateMilestone: vi.fn(),
  deleteMilestones: mocks.deleteMilestones,
  /** 导入导出（issue #434）—— 这些用例不碰它们 */
  exportMilestones: vi.fn(),
  importMilestones: vi.fn(),
  downloadMilestoneTemplate: vi.fn(),
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
  getTaskDetail: vi.fn(),
  createTask: vi.fn(),
}));

vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { MilestoneListView } from './MilestoneListView';

/** 两个里程碑：状态一个「进行中」一个「未开始」。 */
const MILESTONES = [
  {
    id: 1,
    name: '需求分析',
    status_code: 'in_progress',
    project_id: 1,
    due_date: '2026-12-01',
    sort_order: 1,
  },
  {
    id: 2,
    name: '系统上线',
    status_code: 'upcoming',
    project_id: 1,
    due_date: '2026-12-20',
    sort_order: 2,
  },
];

/** 竖排时间线的行序（后端默认按 id，那是录入顺序） */
const TIMELINE_ORDER_BY = JSON.stringify([
  { due_date: 'asc' },
  { sort_order: 'asc' },
  { start_date: 'asc' },
]);

function setup() {
  // ⚠️ 默认**全部有权限**（issue #433 的「没权限」用例会自己改）
  mocks.hasPermission.mockReturnValue(true);
  mocks.deleteMilestones.mockReset();
  mocks.deleteMilestones.mockResolvedValue({ data: null, success: true });
  /*
    假后端：按**收到的参数**过滤 ⇒ 行数的变化就是「参数名对了」的证据。
    ⚠️ 关键词按「包含」过滤（后端 `name` 是 LIKE）· 状态按「相等」过滤。
  */
  mocks.listMilestones.mockImplementation(
    async (params: {
      name?: string;
      status_code?: string;
    }) => {
      const items = MILESTONES.filter((milestone) => {
        if (params.name && !milestone.name.includes(params.name)) return false;
        if (
          params.status_code &&
          milestone.status_code !== params.status_code
        ) {
          return false;
        }
        return true;
      });
      return { code: 0, data: { items, total: items.length } };
    },
  );
  mocks.listProjects.mockResolvedValue({ data: { items: [], total: 0 } });
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_milestone_status'
        ? [
            {
              dict_value: 'upcoming',
              dict_label: '未开始',
              list_class: 'info',
            },
            {
              dict_value: 'in_progress',
              dict_label: '进行中',
              list_class: 'primary',
            },
          ]
        : [],
  }));
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的空结果会毒化后一个
  clearDictOptionsCache();
}

async function renderList(props?: {
  projectId?: number;
  projectName?: string | null;
  embedded?: boolean;
}) {
  return render(<MilestoneListView {...props} />);
}

/** 当前表格里的**数据行**（antd 的表头行不算） */
function dataRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
  );
}

/** 在搜索框里填一个关键词（antd 受控输入 ⇒ 得走原生 setter） */
async function typeKeyword(
  input: HTMLInputElement,
  text: string,
): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 最近一次发给后端的参数 */
function lastRequest(): Record<string, unknown> {
  const calls = mocks.listMilestones.mock.calls;
  return (calls[calls.length - 1]?.[0] ?? {}) as Record<string, unknown>;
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

describe('MilestoneListView 的工具栏', () => {
  it('有搜索框（右侧放大镜）与筛选、没有独立的「查询」按钮；ProTable 自带的查询表单不见了', async () => {
    setup();
    const { getByTestId } = await renderList();

    await expect.element(getByTestId('milestone-search-input')).toBeVisible();
    // ⚠️ issue #342：独立的「查询」按钮没了 ⇒ 职责由**右侧那个放大镜**接管
    await expect.element(getByTestId('milestone-search-button')).toBeVisible();
    expect(
      document.querySelector('[data-testid="milestone-query-button"]'),
    ).toBeNull();
    await expect.element(getByTestId('milestone-filter-button')).toBeVisible();

    // ⚠️ 查询表单（ProTable 自带的那一整块）不该在了
    expect(document.querySelector('.ant-pro-query-filter')).toBeNull();
  });

  it('「新增」按钮仍在工具栏的右侧，权限判断没变', async () => {
    setup();
    const { getByTestId, getByText } = await renderList();

    const createButton = getByText('新增').element();
    const search = getByTestId('milestone-search-input').element();

    // 两者在**同一行**（ProTable 工具栏行的右半边）⇒ 找共同的祖先
    const row = search.closest('.ant-pro-table-list-toolbar-right');
    expect(row, '表格上方没有工具栏行的右半边').toBeTruthy();
    expect(row?.contains(createButton)).toBe(true);

    // 「新增」在搜索框**之后**（= 右侧）
    expect(
      Boolean(
        search.compareDocumentPosition(createButton) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it('打字不发请求；点右侧放大镜后才发，且带上 name', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });
    const callsBefore = mocks.listMilestones.mock.calls.length;

    const input = searchInput(getByTestId('milestone-search-input').element());
    await typeKeyword(input, '上线');

    // ⚠️ 打字过程中**不**生效（还没点右侧的放大镜）⇒ 一个请求都不该多
    expect(mocks.listMilestones.mock.calls.length).toBe(callsBefore);

    await getByTestId('milestone-search-button').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('系统上线');
    // 参数名照后端 API（`MilestoneListParams.name`）
    expect(lastRequest().name).toBe('上线');
  });

  it('点「筛选」弹出筛选面板；选状态点「确定」才带上 status_code', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    await getByTestId('milestone-filter-button').click();
    await expect.element(getByTestId('milestone-filter-status')).toBeVisible();

    // 打开「状态」下拉（antd 6 的 Select 是 mousedown 打开的）
    const combo = document.querySelector(
      '[data-testid="milestone-filter-status"] input[role="combobox"]',
    );
    expect(combo, '筛选面板里没有「状态」的下拉').toBeTruthy();
    combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-select-dropdown')).toBeTruthy();
    });

    // 在**下拉里**找「进行中」（表格里那一行的状态标签也叫「进行中」⇒ 别选错）
    const dropdown = document.querySelector('.ant-select-dropdown');
    const option = Array.from(
      dropdown?.querySelectorAll('.ant-select-item-option') ?? [],
    ).find((item) => item.textContent?.trim() === '进行中');
    expect(option, '状态下拉里没有「进行中」').toBeTruthy();
    option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // ⚠️ 还没点「确定」⇒ 请求参数里**不该**有 status_code
    expect(lastRequest().status_code).toBeUndefined();

    await getByTestId('milestone-filter-apply').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('需求分析');
    expect(lastRequest().status_code).toBe('in_progress');
  });

  it('⚠️ 每一次请求都带着 order_by（竖排时间线的行序不许丢）', async () => {
    setup();
    await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    expect(lastRequest().order_by).toBe(TIMELINE_ORDER_BY);
  });

  it('限定项目时请求带上 project_id', async () => {
    setup();
    await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    expect(lastRequest().project_id).toBe(7);
    // ⚠️ 行序与项目限定**同时**在（合并 params 时不许互相顶掉）
    expect(lastRequest().order_by).toBe(TIMELINE_ORDER_BY);
  });
});

/**
 * **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` prop**（不是「有没有 projectId」）：
 *    详情页里三个视图**都不套白卡** ⇒ 三个视图**一致**；
 *    独立页**保持现状**（仍有白卡）。
 */
describe('MilestoneListView · 详情页的页签（issue #336）', () => {
  it('embedded：ProTable 不再包那张 ProCard（没有白卡）', async () => {
    setup();
    const { container } = await renderList({ embedded: true });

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
 * **「详情」按钮与只读抽屉**（issue #433）。
 *
 * 钉死两件事：
 * 1. 有 `module_pm_project:pm_milestone:detail` 权限 ⇒ 操作列有「详情」按钮
 *    ⇒ 点它打开**只读**抽屉（一个可编辑控件都没有）；
 * 2. **没权限 ⇒ 整个按钮不渲染**（不是 disabled）。
 */
describe('MilestoneListView 的「详情」按钮（issue #433）', () => {
  /** 操作列里的「详情」按钮（可能有好几个 · 一行一个） */
  function detailButtons(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '详情',
    );
  }

  it('有 `…:detail` 权限 ⇒ 有「详情」按钮 ⇒ 点开是**只读**抽屉', async () => {
    setup();
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const buttons = detailButtons(container);
    expect(buttons.length, '操作列里没有「详情」按钮').toBeGreaterThan(0);

    buttons[0].click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="milestone-detail-drawer"]'),
        '点了「详情」却没打开抽屉',
      ).toBeTruthy();
    });

    // ⚠️ **只读** ⇒ **详情区**里一个可编辑控件都没有
    //    （⭐ issue #591：评论并进抽屉 ⇒ 抽屉里多了一个评论输入框）
    const drawer = document.querySelector<HTMLElement>(
      '[data-testid="milestone-detail-drawer"]',
    );
    const details = drawer?.querySelector<HTMLElement>(
      '[data-testid="milestone-detail-details"]',
    );
    expect(details?.querySelectorAll('input').length).toBe(0);
    expect(details?.querySelectorAll('textarea').length).toBe(0);
    expect(details?.querySelectorAll('select').length).toBe(0);
  });

  it('没有 `…:detail` 权限 ⇒ 整个按钮**不渲染**（不是 disabled）', async () => {
    setup();
    // 只给别的权限（**不给** detail）⇒ 典型的「有 update 没 detail」那种角色
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_milestone:detail',
    );

    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    expect(
      detailButtons(container).length,
      '没 `…:detail` 权限却出现了「详情」按钮 ⇒ 点了就报错',
    ).toBe(0);
    expect(
      document.querySelector('[data-testid="milestone-detail-drawer"]'),
    ).toBeNull();
  });
});

/**
 * **批量删除**（issue #472）。
 *
 * 里程碑是**后端分页** ⇒ 批量删除后要**刷新列表**（重新向后端要），
 * 并且**分页要回到有效页**（删完最后一页的最后一条 ⇒ 回到上一页）。
 */
describe('MilestoneListView 的批量删除（issue #472）', () => {
  /** 表头的「全选」勾选框 */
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
      expect(dataRows().length).toBe(count);
    });
  }

  it('未勾选时「批量删除」按钮不出现；勾选后出现且确认文案带数量', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(2);

    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.replace(/\s/g, '') === '批量删除',
      ),
    ).toBe(false);

    selectAllCheckbox()?.click();

    const batchButton = await getByText('批量删除');
    await expect.element(batchButton).toBeVisible();

    await batchButton.click();
    await vi.waitFor(() => {
      const pop = document.querySelector('.ant-popconfirm');
      expect(pop?.textContent ?? '').toContain('确认删除选中的 2 条里程碑');
    });
  });

  it('确认 ⇒ 调 deleteMilestones(裸数组) + 列表刷新 + 勾选清空', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(2);

    const callsBefore = mocks.listMilestones.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteMilestones).toHaveBeenCalledWith([1, 2]);
    });
    // 列表刷新（后端分页 ⇒ 重新向后端要）
    await vi.waitFor(() => {
      expect(mocks.listMilestones.mock.calls.length).toBeGreaterThan(
        callsBefore,
      );
    });
    // 勾选清空 ⇒ 按钮不见了
    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
  });

  it('删除失败 ⇒ 不刷新 + 勾选保留', async () => {
    setup();
    mocks.deleteMilestones.mockRejectedValue(new Error('boom'));
    const { getByText } = await renderList();
    await waitForRows(2);

    const callsBefore = mocks.listMilestones.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteMilestones).toHaveBeenCalled();
    });
    expect(mocks.listMilestones.mock.calls.length).toBe(callsBefore);
    await expect.element(getByText('批量删除')).toBeVisible();
  });

  it('没有 `:delete` 权限 ⇒ 「批量删除」按钮不渲染', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_project:pm_milestone:delete',
    );
    await renderList();
    await waitForRows(2);

    selectAllCheckbox()?.click();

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
 * ⭐ **行展开：展开里程碑 ⇒ 看它的任务子表**（issue #602）。
 *
 * 人 2026-12-24 原话：「在现在的里程碑里面放入当前里程碑相关的任务
 * （里程碑界面不支持任务的新增和修改，只能查看详情）」
 *
 * 钉死三件事：
 * 1. 展开 ⇒ 按**这个里程碑的 id** 取任务（`milestone_id`）⇒ 互不干扰；
 * 2. 子表**只读**：**没有**新增 / 编辑 / 删除任务的入口（**只有「详情」**）；
 * 3. 点「详情」⇒ 打开**现有的任务详情抽屉**（只读查看）。
 */
describe('里程碑列表 · ⭐ 行展开看任务子表（issue #602）', () => {
  /** 里程碑 1 下的那条任务 */
  const TASK = {
    id: 7,
    project_id: 1,
    milestone_id: 1,
    title: '写接口文档',
    status_code: 'doing',
    assignee_by: { id: 3, name: '张三', username: 'zhangsan' },
    estimate_hours: 8,
    actual_hours: 3,
    due_date: '2026-12-05',
    labels: '["财务"]',
  };

  /** 展开第一行（点那个展开箭头） */
  async function expandFirstRow(container: HTMLElement): Promise<void> {
    const icon = container.querySelector<HTMLElement>(
      '.ant-table-row-expand-icon',
    );
    expect(icon, '里程碑行没有展开箭头').toBeTruthy();
    (icon as HTMLElement).click();
  }

  beforeEach(() => {
    setup();
    mocks.listTasks.mockResolvedValue({
      data: { items: [TASK], total: 1 },
    });
    mocks.listComments.mockResolvedValue({ data: { items: [] } });
  });

  it('展开里程碑 ⇒ 按 milestone_id 取它的任务', async () => {
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    await expandFirstRow(container);

    await vi.waitFor(() => {
      expect(mocks.listTasks).toHaveBeenCalledWith({
        milestone_id: 1,
        page_no: 1,
        page_size: 100,
      });
    });
    // 子表里能看到那条任务
    await vi.waitFor(() => {
      expect(container.textContent).toContain('写接口文档');
    });
  });

  it('子表**只读**：没有新增 / 编辑 / 删除任务的入口（只有「详情」）', async () => {
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });
    await expandFirstRow(container);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('写接口文档');
    });

    const sub = container.querySelector<HTMLElement>(
      '[data-testid="milestone-task-table-1"]',
    );
    expect(sub, '没有任务子表').toBeTruthy();
    expect(sub?.textContent).not.toContain('新增');
    expect(sub?.textContent).not.toContain('编辑');
    expect(sub?.textContent).not.toContain('删除');
    // ⇒ 只有一个「详情」
    expect(
      sub?.querySelector('[data-testid="milestone-task-detail-7"]'),
      '子表里没有「详情」按钮',
    ).toBeTruthy();
  });

  it('点子表的「详情」⇒ 打开任务详情抽屉（只读查看）', async () => {
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });
    await expandFirstRow(container);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('写接口文档');
    });

    const detailButton = container.querySelector<HTMLElement>(
      '[data-testid="milestone-task-detail-7"]',
    );
    expect(detailButton).toBeTruthy();
    (detailButton as HTMLElement).click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="task-detail-drawer"]'),
        '点「详情」没打开任务详情抽屉',
      ).toBeTruthy();
    });
  });
});

/**
 * **弹窗里的「所属项目」在项目详情页签里隐藏**（issue #618）。
 *
 * 判据是**有没有传 `projectId`**：
 * - 详情页的「里程碑」页签传了 `projectId` ⇒ 弹窗不渲染「所属项目」下拉框
 *   （`project_id` 自动用当前项目）；
 * - 菜单页 `/pm/milestone`（不传 `projectId`）⇒ 下拉框照旧显示。
 *
 * 这里钉的是**接线**：`MilestoneListView` 必须把 `projectId` 真的传给弹窗
 * （弹窗自己的行为在 `MilestoneModalForm.test.tsx` 里钉）。
 */
describe('MilestoneListView · 弹窗的所属项目（issue #618）', () => {
  /** 弹窗里有没有「所属项目」表单项（按 label 精确匹配） */
  function hasProjectFormItem(): boolean {
    return Array.from(
      document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
    ).some(
      (item) => item.querySelector('label')?.textContent?.trim() === '所属项目',
    );
  }

  /** 「所属项目」是不是不可操作（issue #659） */
  function isProjectSelectDisabled(): boolean {
    const select = document.querySelector<HTMLElement>(
      '.ant-modal .ant-form-item .ant-select',
    );
    return Boolean(select?.classList.contains('ant-select-disabled'));
  }

  /** 「所属项目」那一项的文本 */
  function projectFormText(): string {
    const item = Array.from(
      document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
    ).find(
      (el) => el.querySelector('label')?.textContent?.trim() === '所属项目',
    );
    return item?.textContent ?? '';
  }

  /** 等弹窗挂上 */
  async function waitForModal(): Promise<void> {
    await vi.waitFor(
      () => {
        expect(
          document.querySelectorAll('.ant-modal .ant-form-item').length,
        ).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
  }

  it('传了 projectId（详情页签）：新增弹窗里「所属项目」显示但不可操作', async () => {
    setup();
    const { getByText } = await renderList({
      projectId: 7,
      projectName: 'AIPM 核心项目',
      embedded: true,
    });

    (getByText('新增').element() as HTMLElement).click();
    await waitForModal();

    expect(
      hasProjectFormItem(),
      '详情页签里新增里程碑要显示「所属项目」这一行（行位置固定）',
    ).toBe(true);
    await vi.waitFor(
      () => {
        expect(
          isProjectSelectDisabled(),
          '详情页签里「所属项目」要不可操作（disabled）',
        ).toBe(true);
      },
      { timeout: 10_000 },
    );
    expect(
      projectFormText(),
      '详情页签里「所属项目」要显示当前项目名',
    ).toContain('AIPM 核心项目');
  });

  it('不传 projectId（菜单页）：新增弹窗里仍有「所属项目」', async () => {
    setup();
    const { getByText } = await renderList();

    (getByText('新增').element() as HTMLElement).click();
    await waitForModal();

    expect(
      hasProjectFormItem(),
      '菜单页里新增里程碑要照旧显示「所属项目」下拉框',
    ).toBe(true);
  });
});

/**
 * **「所属项目」列**（issue #683）——
 *
 * 人 2026-12-28 原话：「项目详情里面的 里程碑，任务，风险 这三个列表里面都有
 * 所属项目列，作为在当前项目下，这一列应该隐藏，只保留单独点击进去的列表界面」
 *
 * ⇒ **项目详情页签**（传了 `projectId`）里**没有**这一列；
 * ⇒ **独立列表页**（不传 `projectId`）**保留**（那里能看到跨项目的行）。
 */
describe('MilestoneListView 的「所属项目」列（issue #683）', () => {
  /** 表头里的列名（按 DOM 顺序） */
  function headers(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll('.ant-table-thead th')).map(
      (th) => th.textContent?.trim() ?? '',
    );
  }

  it('项目详情模式（传了 projectId）：表头里**没有**「所属项目」', async () => {
    setup();
    const { container } = await renderList({ projectId: 7 });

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
      '独立页要保留「所属项目」列（那里能看到跨项目的行）',
    ).toContain('所属项目');
  });
});
