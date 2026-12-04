import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 任务列表的**接线**测试（真实组件 + 真实 ProTable + 假数据）。
 *
 * 钉死四件事：
 * 1. 工具栏上有「搜索框 + 查询 + 筛选」；
 * 2. **ProTable 自带的查询表单没了**（搜索与筛选收进工具栏了）；
 * 3. 点「查询」后，表格真的按标题过滤了（条件经 `params` 传进 `request` ⇒
 *    走的还是 `filterTasks` ⇒ 语义与改造前一致）；
 * 4. 点「筛选」能弹出筛选面板。
 */

const mocks = vi.hoisted(() => ({
  listTasks: vi.fn(),
  listProjects: vi.fn(),
  listMilestones: vi.fn(),
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTasks: vi.fn(),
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

import { TaskListView } from './TaskListView';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';

const TASKS = [
  { id: 1, title: '部署服务', status_code: 'doing', project_id: 1 },
  { id: 2, title: '写文档', status_code: 'todo', project_id: 1 },
  { id: 3, title: '部署脚本', status_code: 'done', project_id: 2 },
];

function setup() {
  mocks.listTasks.mockResolvedValue({ data: { items: TASKS, total: TASKS.length } });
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

async function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TaskListView />
    </QueryClientProvider>,
  );
}

describe('TaskListView 的工具栏', () => {
  it('有搜索框、查询、筛选；ProTable 自带的查询表单不见了', async () => {
    setup();
    const { getByTestId } = await renderList();

    await expect.element(getByTestId('task-search-input')).toBeVisible();
    await expect.element(getByTestId('task-query-button')).toBeVisible();
    await expect.element(getByTestId('task-filter-button')).toBeVisible();

    // ⚠️ 查询表单（ProTable 自带的那一整块）不该在了
    expect(document.querySelector('.ant-pro-query-filter')).toBeNull();
  });

  it('点「查询」后，表格按标题过滤（条件经 params 走 filterTasks）', async () => {
    setup();
    const { getByTestId } = await renderList();

    // 三行都在
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      ).toBe(3);
    });

    const input = getByTestId('task-search-input').element();
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, '部署');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await getByTestId('task-query-button').click();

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
