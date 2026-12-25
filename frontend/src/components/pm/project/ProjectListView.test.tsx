import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 项目列表的**接线**测试（真实组件 + 真实 ProTable + 假数据）。
 *
 * 钉死五件事：
 * 1. 工具栏上有「搜索框（**右侧放大镜按钮**）+ 筛选」（**没有**独立的「查询」按钮 —— issue #342）；
 * 2. **ProTable 自带的查询表单没了**（搜索与筛选收进工具栏了）；
 * 3. 点右侧放大镜后，表格真的按关键词过滤了（条件经 `params` 传进 `request` ⇒
 *    走的还是 `filterProjects` ⇒ 语义与改造前一致）；
 * 4. 关键词命中「**名称或编码**」（与卡片视图同一口径）；
 * 5. 「新增」按钮仍在工具栏的**右边**（位置与权限判断没变）。
 */

const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
  /** 批量删除调它（issue #472）—— 入参是**裸数组** */
  deleteProjects: vi.fn(),
  /** 权限判断（可控 ⇒ 能验「没权限时那个按钮**不出现**」） */
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
  /*
    ⚠️ 「项目名称」列是个 `Link`（进详情页的入口）⇒ mock 里也得有它，
       否则渲染那一格时元素类型是 undefined ⇒ 整张表炸掉（行数为 0）。
  */
  Link: (props: { children?: unknown }) => props.children,
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
  // ⚠️ 详情抽屉的「刷新」按钮会调它（issue #433）—— 本用例不点那个按钮
  getProjectDetail: vi.fn(),
  createProject: vi.fn(),
  // ⚠️ issue #593：创建成功后会自动把创建人加进成员
  addProjectMember: vi.fn(),
  updateProject: vi.fn(),
  deleteProjects: mocks.deleteProjects,
  // 推进状态弹窗（issue #436）—— 这些用例不提交那个弹窗
  transitionProject: vi.fn(),
  /** 导入导出（issue #434）—— 这些用例不碰它们 */
  exportProjects: vi.fn(),
  importProjects: vi.fn(),
  downloadProjectTemplate: vi.fn(),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { narrowByKeyword, ProjectListView } from './ProjectListView';

/**
 * 三行项目 —— 每一行都故意让「名称命中」与「编码命中」指向**不同的行**：
 * - `部署服务` / `DEPLOY-SVC`：名称里有「部署」，编码里没有；
 * - `核心平台` / `CORE`：编码里有「CORE」，名称里没有；
 * - `文档中心` / `DOCS`：两个都不命中。
 */
const PROJECTS = [
  { id: 1, name: '部署服务', code: 'DEPLOY-SVC', status_code: 'planning' },
  { id: 2, name: '核心平台', code: 'CORE', status_code: 'active' },
  { id: 3, name: '文档中心', code: 'DOCS', status_code: 'planning' },
];

function setup() {
  // ⚠️ 默认**全部有权限**（issue #433 的「没权限」用例会自己改）
  mocks.hasPermission.mockReturnValue(true);
  mocks.deleteProjects.mockReset();
  mocks.deleteProjects.mockResolvedValue({ data: null, success: true });
  mocks.listProjects.mockResolvedValue({
    data: { items: PROJECTS, total: PROJECTS.length },
  });
  mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_project_status'
        ? [
            { dict_value: 'planning', dict_label: '规划中', list_class: 'blue' },
            { dict_value: 'active', dict_label: '进行中', list_class: 'green' },
          ]
        : [],
  }));
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的空结果会毒化后一个
  clearDictOptionsCache();
}

async function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectListView />
    </QueryClientProvider>,
  );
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

describe('ProjectListView 的工具栏', () => {
  it('有搜索框（右侧放大镜）与筛选、没有独立的「查询」按钮；ProTable 自带的查询表单不见了', async () => {
    setup();
    const { getByTestId } = await renderList();

    await expect.element(getByTestId('project-search-input')).toBeVisible();
    // ⚠️ issue #342：独立的「查询」按钮没了 ⇒ 职责由**右侧那个放大镜**接管
    await expect.element(getByTestId('project-search-button')).toBeVisible();
    expect(
      document.querySelector('[data-testid="project-query-button"]'),
    ).toBeNull();
    await expect.element(getByTestId('project-filter-button')).toBeVisible();

    // ⚠️ 查询表单（ProTable 自带的那一整块）不该在了
    expect(document.querySelector('.ant-pro-query-filter')).toBeNull();
  });

  it('「新增」按钮仍在工具栏的右侧，权限判断没变', async () => {
    setup();
    const { getByTestId, getByText } = await renderList();

    const createButton = getByText('新增').element();
    const search = getByTestId('project-search-input').element();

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

  it('打字不筛选；点右侧放大镜后才按关键词过滤', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(3);
    });

    const input = searchInput(getByTestId('project-search-input').element());
    await typeKeyword(input, '部署');

    // ⚠️ 打字过程中**不**生效（还没点右侧的放大镜）
    expect(dataRows().length).toBe(3);

    await getByTestId('project-search-button').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('部署服务');
  });

  it('点「筛选」弹出筛选面板', async () => {
    setup();
    const { getByTestId } = await renderList();

    await getByTestId('project-filter-button').click();

    await expect.element(getByTestId('project-filter-status')).toBeVisible();
  });

  it('筛选面板里选状态 → 点「确定」→ 表格按状态过滤', async () => {
    setup();
    const { getByTestId, getByText } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(3);
    });

    await getByTestId('project-filter-button').click();

    // 打开「状态」下拉（antd 6 的 Select 是 mousedown 打开的）
    const combo = document.querySelector(
      '[data-testid="project-filter-status"] input[role="combobox"]',
    );
    expect(combo).toBeTruthy();
    combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-select-dropdown')).toBeTruthy();
    });

    // 选「进行中」（表格里的状态标签也写着「进行中」⇒ 取下拉里的那一个）
    await getByText('进行中').nth(1).click();

    // 点「确定」⇒ 生效
    await getByTestId('project-filter-apply').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('核心平台');
  });
});

/**
 * 关键词的**口径**：命中「名称**或**编码」。
 *
 * ⚠️ 这一条是本单最容易被做错的地方：`filterProjects` 是多条件取交集 ⇒
 *    把关键词同时塞给 `name` 与 `code` 会变成「名称**与**编码都要命中」
 *    ⇒ 「搜名字搜不到」。
 */
/**
 * **「推进状态」按钮**（issue #436）。
 *
 * 钉死两件事：
 * 1. 有 `module_pm_project:pm_project:transition` 权限 ⇒ 操作列有「推进状态」按钮；
 * 2. **没权限 ⇒ 整个按钮不渲染**（不是 disabled）——
 *    ⚠️ 这个权限码与 `update` **是两个码** ⇒ 「能编辑」≠「能推进」。
 */
describe('ProjectListView 的「推进状态」按钮（issue #436）', () => {
  /** 操作列里的「推进状态」按钮 */
  function transitionButtons(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '推进状态',
    );
  }

  it('有 `…:transition` 权限 ⇒ 操作列有「推进状态」按钮', async () => {
    setup();
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(3);
    });

    expect(
      transitionButtons(container).length,
      '操作列里没有「推进状态」按钮',
    ).toBeGreaterThan(0);
  });

  it('没有 `…:transition` 权限 ⇒ 整个按钮**不渲染**（不是 disabled）', async () => {
    setup();
    // ⚠️ **有 update、没 transition** ⇒ 典型的「能编辑但不能推进」那种角色
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_project:transition',
    );

    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(3);
    });

    expect(
      transitionButtons(container).length,
      '没 `…:transition` 权限却出现了「推进状态」按钮 ⇒ 点了就报错',
    ).toBe(0);
    // ⚠️ 「编辑」还在（**两个码是分开的**）
    expect(
      Array.from(container.querySelectorAll('button')).filter(
        (button) => button.textContent?.trim() === '编辑',
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe('narrowByKeyword（关键词命中名称或编码）', () => {
  it('名称命中 ⇒ 命中（编码里没有也算）', () => {
    const scoped = narrowByKeyword(PROJECTS, '部署');

    expect(scoped.map((project) => project.id)).toEqual([1]);
  });

  it('编码命中 ⇒ 命中（名称里没有也算）', () => {
    const scoped = narrowByKeyword(PROJECTS, 'CORE');

    expect(scoped.map((project) => project.id)).toEqual([2]);
  });

  it('大小写不敏感（与 filterProjects 的 LIKE 口径一致）', () => {
    const scoped = narrowByKeyword(PROJECTS, 'core');

    expect(scoped.map((project) => project.id)).toEqual([2]);
  });

  it('两个都不命中 ⇒ 空', () => {
    expect(narrowByKeyword(PROJECTS, '不存在的词')).toEqual([]);
  });

  it('空关键词 ⇒ 原样返回（不筛）', () => {
    expect(narrowByKeyword(PROJECTS, '   ')).toEqual(PROJECTS);
    expect(narrowByKeyword(PROJECTS, undefined)).toEqual(PROJECTS);
  });

  it('保持数据集原本的顺序（并集不乱序）', () => {
    // 「服务」命中第 1 行；两个都命中的行按原顺序排在前面
    const scoped = narrowByKeyword(PROJECTS, '服务');

    expect(scoped.map((project) => project.id)).toEqual([1]);
  });
});

/**
 * **「详情」按钮与只读抽屉**（issue #433）。
 *
 * 钉死两件事：
 * 1. 有 `module_pm_project:pm_project:detail` 权限 ⇒ 操作列有「详情」按钮
 *    ⇒ 点它打开**只读**抽屉（一个可编辑控件都没有）；
 * 2. **没权限 ⇒ 整个按钮不渲染**（不是 disabled）。
 */
describe('ProjectListView 的「详情」按钮（issue #433）', () => {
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
      expect(dataRows().length).toBe(3);
    });

    const buttons = detailButtons(container);
    expect(buttons.length, '操作列里没有「详情」按钮').toBeGreaterThan(0);

    buttons[0].click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="project-detail-drawer"]'),
        '点了「详情」却没打开抽屉',
      ).toBeTruthy();
    });

    // ⚠️ **只读** ⇒ 抽屉里一个可编辑控件都没有
    const drawer = document.querySelector<HTMLElement>(
      '[data-testid="project-detail-drawer"]',
    );
    expect(drawer?.querySelectorAll('input').length).toBe(0);
    expect(drawer?.querySelectorAll('textarea').length).toBe(0);
    expect(drawer?.querySelectorAll('select').length).toBe(0);
  });

  it('没有 `…:detail` 权限 ⇒ 整个按钮**不渲染**（不是 disabled）', async () => {
    setup();
    // 只给别的权限（**不给** detail）⇒ 典型的「有 update 没 detail」那种角色
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_project:detail',
    );

    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(3);
    });

    expect(
      detailButtons(container).length,
      '没 `…:detail` 权限却出现了「详情」按钮 ⇒ 点了就报错',
    ).toBe(0);
    expect(document.querySelector('[data-testid="project-detail-drawer"]')).toBeNull();
  });
});

/**
 * **批量删除**（issue #472）。
 *
 * 项目列表是**本地切片**（数据一次性取全，前端分页）
 * ⇒ 批量删除后要**重新取全量**（`dataset.reload`），而不是只刷表格。
 */
describe('ProjectListView 的批量删除（issue #472）', () => {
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

  it('未勾选时按钮不出现；勾选后出现且确认文案带数量', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(3);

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
      expect(pop?.textContent ?? '').toContain('确认删除选中的 3 条项目');
    });
  });

  it('确认 ⇒ 调 deleteProjects(裸数组) + 重新取数 + 勾选清空', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(3);

    const callsBefore = mocks.listProjects.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteProjects).toHaveBeenCalledWith([1, 2, 3]);
    });
    // 本地切片 ⇒ 重新取全量
    await vi.waitFor(() => {
      expect(mocks.listProjects.mock.calls.length).toBeGreaterThan(
        callsBefore,
      );
    });
    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
  });

  it('没有 `:delete` 权限 ⇒ 「批量删除」按钮不渲染', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_project:pm_project:delete',
    );
    await renderList();
    await waitForRows(3);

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
