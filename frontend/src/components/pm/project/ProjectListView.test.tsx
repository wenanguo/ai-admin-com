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
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
  /*
    ⚠️ 「项目名称」列是个 `Link`（进详情页的入口）⇒ mock 里也得有它，
       否则渲染那一格时元素类型是 undefined ⇒ 整张表炸掉（行数为 0）。
  */
  Link: (props: { children?: unknown }) => props.children,
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
  createProject: vi.fn(),
  updateProject: vi.fn(),
  deleteProjects: vi.fn(),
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
function searchInput(root: HTMLElement): HTMLInputElement {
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
