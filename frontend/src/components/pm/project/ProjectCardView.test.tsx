/**
 * **项目卡片视图**（紧凑卡）的测试。
 *
 * 钉死六件事：
 * 1. 卡片渲染出项目名、状态标签、负责人；
 * 2. 筛选框输入 ⇒ 只剩匹配的项目（名称**或**编码命中即可）；
 * 3. 筛不出东西 ⇒ 显示空态（Empty），不是白屏；
 * 4. 取数被截断 ⇒ 显式提示（**文案说真话**：总数 + 已加载数）；
 * 5. 没有权限 ⇒ 新增 / 编辑 / 删除都是禁用的（**只读角色不能删项目**）；
 * 6. 编辑 / 删除那行：看不见也点不到（pointer-events），触屏设备常驻显示。
 *
 * ⚠️ browser 模式的全局视口是**手机宽**（414×896）⇒ 卡片是 `xs={24}` 一列一行，
 *    断言按窄屏写。
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { ProjectCardView } from './ProjectCardView';
import { SharedProjectFiltersProvider } from './useSharedProjectFilters';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
  /** 「真的导航了」 */
  navigate: vi.fn(),
  reload: vi.fn(),
  /** 共享数据集（卡片视图与表格视图读的是同一份） */
  dataset: {
    /** 共享数据集里的两个项目 */
    projects: [
      {
        id: 7,
        code: 'AIPM-CORE',
        name: 'AIPM 核心项目',
        status_code: 'planning',
        priority_code: 'P1',
        owner_by: { id: 3, name: '张三' },
        due_date: '2026-12-31',
      },
      {
        id: 8,
        code: 'BILLING',
        name: 'B 结算项目',
        status_code: 'in_progress',
        priority_code: 'P0',
        owner_by: { id: 4, name: '李四' },
        due_date: '2027-01-15',
      },
    ],
    /** 后端说的总数 */
    total: 2,
    /** 是否被截断（10 页封顶或去重丢行） */
    truncated: false,
    /** 够不到的那一截是不是因为撞到了 10 页封顶 */
    capped: false,
    /** 取数时被去重掉的条数 */
    duplicates: 0,
  },
  /** 字典选项（状态 / 优先级）—— 标签与筛选项共用同一套 */
  dictOptions: {
    module_pm_project_status: [
      { value: 'planning', label: '规划中' },
      { value: 'in_progress', label: '进行中' },
    ],
    module_pm_priority: [
      { value: 'P0', label: '紧急' },
      { value: 'P1', label: '高' },
    ],
  },
}));

vi.mock('@umijs/max', () => ({
  // 详情页入口：渲染成普通链接，并记录「有没有真的导航」
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault();
        mocks.navigate(to);
      }}
    >
      {children}
    </a>
  ),
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  request: vi.fn(),
}));

// 字典：卡片上的状态 / 优先级标签与筛选项都走它（不在这儿测字典请求）
vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: (dictType: string) => ({
    options:
      mocks.dictOptions[dictType as keyof typeof mocks.dictOptions] ?? [],
    loading: false,
  }),
  // 推进状态弹窗（issue #436）的目标状态下拉也走它
  toProSelectRequest: (dictType: string) => async () =>
    (
      mocks.dictOptions[dictType as keyof typeof mocks.dictOptions] ?? []
    ).map((option) => ({ label: option.label, value: option.value })),
}));

// 共享数据集：卡片视图读它（取数本身由 useProjectDataset 的用例把守）
vi.mock('./useProjectDataset', () => ({
  useProjectDataset: () => ({
    projects: mocks.dataset.projects,
    total: mocks.dataset.total,
    loading: false,
    error: null,
    truncated: mocks.dataset.truncated,
    capped: mocks.dataset.capped,
    duplicates: mocks.dataset.duplicates,
    dataUpdatedAt: 0,
    reload: mocks.reload,
    patchProject: vi.fn(),
  }),
}));

// 写操作走 service：这里不发请求
vi.mock('@/services/api/pm/project', () => ({
  createProject: vi.fn(),
  updateProject: vi.fn(),
  deleteProjects: vi.fn(),
  // 推进状态弹窗（issue #436）—— 本用例不提交那个弹窗
  transitionProject: vi.fn(),
}));

// 新增 / 编辑弹窗不在本用例的范围内 ⇒ 换成空壳（省掉 pro-components 的表单）
vi.mock('./ProjectModalForm', () => ({
  default: () => null,
}));

/** 筛选行里的搜索框 */
function searchInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(
    'input[placeholder="搜索项目名称/编码"]',
  );
  if (!input) {
    throw new Error('找不到卡片视图的搜索框');
  }
  return input;
}

/** 卡片（按 data-project-id 找） */
function card(container: HTMLElement, id: number): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-project-id="${id}"]`);
}

/**
 * 在卡片视图的搜索框里搜。
 *
 * ⚠️ **回车才生效**（issue #433）—— 卡片视图现在用**与列表视图同一份**的
 *    筛选状态（关键词有「草稿 / 已生效」两段 ⇒ 与列表的工具栏同一套约定）。
 */
async function searchInCardView(
  container: HTMLElement,
  text: string,
): Promise<void> {
  const input = searchInput(container);
  await userEvent.fill(input, text);
  await userEvent.keyboard('{Enter}');
}

describe('项目卡片视图', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    // 数据集回到「没被截断」的默认形态（用例里自己改）
    mocks.dataset.total = mocks.dataset.projects.length;
    mocks.dataset.truncated = false;
    mocks.dataset.capped = false;
    mocks.dataset.duplicates = 0;
  });

  afterEach(async () => {
    await cleanup();
  });

  it('渲染出项目名、状态标签、负责人', async () => {
    const { container } = await render(<ProjectCardView />);

    expect(container.textContent).toContain('AIPM 核心项目');
    // 状态标签：字典翻成中文（不是线上码）
    expect(container.textContent).toContain('规划中');
    // 负责人
    expect(container.textContent).toContain('张三');
    // 卡片根元素带 data-project-id（e2e 靠它数卡片、与表格的行数对比）
    expect(card(container, 7)).not.toBeNull();
  });

  it('筛选框输入 ⇒ 只剩匹配的项目（名称或编码命中即可）', async () => {
    const { container } = await render(<ProjectCardView />);

    // 按名称筛
    await searchInCardView(container, '结算');
    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-project-id]')).toHaveLength(1);
    });
    expect(container.textContent).toContain('B 结算项目');
    expect(container.textContent).not.toContain('AIPM 核心项目');

    // 按编码筛（搜索框同时匹配 name 与 code）
    await searchInCardView(container, 'BILLING');
    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-project-id]')).toHaveLength(1);
    });
    expect(container.textContent).toContain('B 结算项目');
  });

  it('筛不出东西 ⇒ 显示空态，不是白屏', async () => {
    const { container } = await render(<ProjectCardView />);

    await searchInCardView(container, '不存在的项目');

    await vi.waitFor(() => {
      expect(container.textContent).toContain('没有符合条件的项目');
    });
    expect(container.querySelectorAll('[data-project-id]')).toHaveLength(0);
  });

  /**
   * **卡片视图用**共享**的筛选条件**（issue #433）——
   * Provider 里的初始条件（从 URL 解析出来的）⇒ 卡片**已经被筛过**。
   */
  it('用**共享**的筛选条件（Provider 的初始关键词 ⇒ 卡片已被筛过）', async () => {
    const { container } = await render(
      <SharedProjectFiltersProvider
        initial={{ keyword: '结算', applied: {} }}
      >
        <ProjectCardView />
      </SharedProjectFiltersProvider>,
    );

    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-project-id]')).toHaveLength(1);
    });
    expect(container.textContent).toContain('B 结算项目');
    expect(container.textContent).not.toContain('AIPM 核心项目');
    // 搜索框里**还是那个词**（草稿与已生效共用一份 ⇒ 切过来时看得见）
    expect(searchInput(container).value).toBe('结算');
  });

  it('取数被截断 ⇒ 显式提示，文案里带着总数与已加载数', async () => {
    // 后端说 1200 条，但数据集封顶 10 页 ⇒ 只拿到 1000 条
    mocks.dataset.total = 1200;
    mocks.dataset.truncated = true;
    mocks.dataset.capped = true;

    const { container } = await render(<ProjectCardView />);

    const alert = container.querySelector<HTMLElement>('.ant-alert');
    expect(alert).not.toBeNull();
    const text = alert?.textContent ?? '';
    // ⚠️ **说真话**：总数与已加载数都在
    expect(text).toContain('1200');
    expect(text).toMatch(/只加载了\s*2\s*条/);
    // ⚠️ 旧文案「其余请用搜索缩小范围」是**骗人的**（搜索只筛手上这 2 条）
    expect(text).not.toContain('请用搜索缩小范围');
  });

  it('没有权限 ⇒ 新增 / 编辑 / 删除都是禁用的', async () => {
    mocks.hasPermission.mockReturnValue(false);

    const { getByRole } = await render(<ProjectCardView />);

    await expect
      // ⚠️ 按钮里有图标 ⇒ 可访问名是「plus 新增」⇒ 用正则匹配
      .element(getByRole('button', { name: /新增/ }))
      .toBeDisabled();
    await expect
      .element(getByRole('button', { name: '编辑' }).first())
      .toBeDisabled();
    await expect
      .element(getByRole('button', { name: '删除' }).first())
      .toBeDisabled();
  });

  /**
   * **「推进状态」按钮**（issue #436）——
   * ⚠️ 权限码与 `update` **是两个码** ⇒ 「能编辑」**不等于**「能推进」。
   * ⚠️ 没有那个码 ⇒ **整个按钮不渲染**（不是 disabled）。
   */
  it('有 transition 权限 ⇒ 卡片上有「推进状态」按钮；没权限 ⇒ 不渲染', async () => {
    const { container } = await render(<ProjectCardView />);

    const buttons = () =>
      Array.from(container.querySelectorAll('button')).filter(
        (button) => button.textContent?.trim() === '推进状态',
      );
    expect(buttons().length, '卡片上没有「推进状态」按钮').toBeGreaterThan(0);

    // ⚠️ **没权限 ⇒ 整个按钮不渲染**（不是 disabled）
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_project:transition',
    );
    const { container: withoutPerm } = await render(<ProjectCardView />);
    expect(
      Array.from(withoutPerm.querySelectorAll('button')).filter(
        (button) => button.textContent?.trim() === '推进状态',
      ).length,
      '没 transition 权限却出现了「推进状态」按钮',
    ).toBe(0);
  });

  it('编辑 / 删除那行：看不见也点不到，hover 才出来，触屏设备常驻显示', async () => {
    const { container } = await render(<ProjectCardView />);

    const actions = container.querySelector<HTMLElement>(
      '[data-role="card-actions"]',
    );
    expect(actions).not.toBeNull();
    const className = actions?.className ?? '';

    // ⚠️ opacity-0 **不**把它移出命中测试 ⇒ 必须同时关掉 pointer-events
    expect(className).toContain('opacity-0');
    expect(className).toContain('pointer-events-none');
    // 鼠标设备：hover（或键盘聚焦）才出现、才可点
    expect(className).toContain('group-hover:opacity-100');
    expect(className).toContain('group-hover:pointer-events-auto');
    expect(className).toContain('focus-within:pointer-events-auto');
    // 触屏设备（没有 hover）：**常驻显示、常驻可点**
    expect(className).toContain('[@media(hover:none)]:opacity-100');
    expect(className).toContain('[@media(hover:none)]:pointer-events-auto');
  });
});
