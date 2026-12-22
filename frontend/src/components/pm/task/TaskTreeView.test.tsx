/**
 * **任务树视图**的测试（issue #492）。
 *
 * 钉死六件事（都是「数据上真会出现、且错了不会报错」的情况）：
 *
 * 1. **按 `parent_id` 分层**（标题 / 状态 / 负责人 / 优先级 / 估时 / 子任务计数
 *    与列表视图同一口径）；
 * 2. **超过 3 层不被隐藏**（第 4、5 层照样渲染，只是缩进到第 3 层）⇒ 有提示；
 * 3. **孤儿任务（父不存在）不被丢弃**（当根显示 + 有提示）；
 * 4. **父子关系成环**不死循环、不丢数据（当根显示 + 有提示）；
 * 5. **既有过滤条件在树视图里生效**（过滤后的数据再组树）；
 * 6. **展开 / 收起**与**批量删除**同样生效。
 */

import { App } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import type { TaskOut } from '@/services/api/pm/task';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
  /** 数据集里的任务（每个用例自己填） */
  tasks: [] as TaskOut[],
  /** 批量删除的 service（树视图里也要能删） */
  deleteTasks: vi.fn<(ids: number[]) => Promise<void>>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

/** 数据集：固定数据 ⇒ 用例只关心「树怎么组、怎么渲染」 */
vi.mock('./useTaskDataset', () => ({
  useTaskDataset: () => ({
    tasks: mocks.tasks,
    total: mocks.tasks.length,
    loading: false,
    error: null,
    truncated: false,
    dataUpdatedAt: 1,
    reload: vi.fn(),
    patchTask: vi.fn(),
  }),
}));

/** 字典 / 项目候选：空壳（本用例不测字典渲染） */
vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: () => ({ options: [], loading: false }),
}));

vi.mock('@/components/pm/useProjectNames', () => ({
  useProjectNames: () => ({
    projectNames: new Map(),
    milestoneNames: new Map(),
    projectOptions: [],
    milestoneOptions: [],
    loading: false,
    projectTotal: 0,
    milestoneTotal: 0,
  }),
}));

/** 批量删除的 service（树视图里也要能删） */
vi.mock('@/services/api/pm/task', () => ({
  deleteTasks: mocks.deleteTasks,
}));

import { TaskTreeView } from './TaskTreeView';
import { SharedTaskFiltersProvider } from './useSharedTaskFilters';

/** 造一条任务 */
function task(
  id: number,
  parentId: number | null,
  title: string,
  extra?: Partial<TaskOut>,
): TaskOut {
  return { id, parent_id: parentId, title, ...extra };
}

/** 渲染树视图（带 antd 的 `App` ⇒ Popconfirm 之类的浮层有主题） */
function renderTree(onViewChange = vi.fn()) {
  return render(
    <App>
      <TaskTreeView view="tree" onViewChange={onViewChange} />
    </App>,
  );
}

/** 树里的所有行（DOM 顺序） */
function rowsOf(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('[data-testid="task-tree-row"]'),
  );
}

/** 每一行的标题 */
function titlesOf(container: HTMLElement): (string | null | undefined)[] {
  return rowsOf(container).map(
    (row) => row.querySelector('[data-role="task-tree-title"]')?.textContent,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.hasPermission.mockReturnValue(true);
  mocks.tasks = [];
  mocks.deleteTasks.mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
});

describe('任务树视图 · 分层与字段（issue #492）', () => {
  it('按 parent_id 分层：根 / 子 / 孙各占一行', async () => {
    mocks.tasks = [
      task(1, null, '根任务'),
      task(2, 1, '子任务'),
      task(3, 2, '孙任务'),
    ];

    const { container } = await renderTree();

    // 默认展开第一层 ⇒ 根 + 子
    expect(titlesOf(container)).toEqual(['根任务', '子任务']);

    // 展开子任务 ⇒ 孙任务出现
    const childToggle = rowsOf(container)[1].querySelector<HTMLElement>(
      '[data-testid="task-tree-toggle"]',
    );
    childToggle?.click();

    await vi.waitFor(() => {
      expect(titlesOf(container)).toEqual(['根任务', '子任务', '孙任务']);
    });

    // 层级（data-level = 渲染层级）
    expect(
      rowsOf(container).map((row) => row.getAttribute('data-level')),
    ).toEqual(['1', '2', '3']);
  });

  it('每行的字段与列表视图同一口径（状态 / 负责人 / 优先级 / 估时 / 子任务计数）', async () => {
    mocks.tasks = [
      task(1, null, '根任务', {
        status_code: 'doing',
        priority_code: 'high',
        estimate_hours: 8,
        assignee_by: { id: 7, name: '张三' },
      }),
      task(2, 1, '子任务一'),
      task(3, 1, '子任务二'),
    ];

    const { container } = await renderTree();

    const rows = rowsOf(container);
    expect(rows).toHaveLength(3);
    // 负责人
    expect(rows[0].textContent).toContain('张三');
    // 状态 / 优先级（字典标签 ⇒ 没有字典项时显示原始线上码）
    expect(rows[0].textContent).toContain('doing');
    expect(rows[0].textContent).toContain('high');
    // 估时
    expect(rows[0].textContent).toContain('8');
    // 子任务计数
    expect(
      rows[0].querySelector('[data-role="task-tree-child-count"]')?.textContent,
    ).toBe('2');
    expect(
      rows[1].querySelector('[data-role="task-tree-child-count"]')?.textContent,
    ).toBe('0');
  });

  it('默认展开第一层（根的子任务直接看得见）', async () => {
    mocks.tasks = [task(1, null, '根任务'), task(2, 1, '子任务')];

    const { container } = await renderTree();

    expect(titlesOf(container)).toEqual(['根任务', '子任务']);
  });
});

describe('任务树视图 · 层级上限 3 层（PRD INV-02 · issue #492）', () => {
  it('默认展开第一层 ⇒ 更深的层默认收起（但数据一条不少）', async () => {
    mocks.tasks = [
      task(1, null, '第 1 层'),
      task(2, 1, '第 2 层'),
      task(3, 2, '第 3 层'),
      task(4, 3, '第 4 层'),
      task(5, 4, '第 5 层'),
    ];

    const { container } = await renderTree();

    // 默认只展开第一层 ⇒ 根 + 它的子任务
    expect(titlesOf(container)).toEqual(['第 1 层', '第 2 层']);
    // ⚠️ **但提示照样出现**（那一层收起了也不静默）
    expect(
      container.querySelector('[data-testid="task-tree-depth-warning"]'),
      '超过 3 层却没有提示 ⇒ 静默折叠了',
    ).toBeTruthy();
  });

  it('逐层展开 ⇒ 第 4、5 层照样渲染（缩进到第 3 层，不隐藏）', async () => {
    mocks.tasks = [
      task(1, null, '第 1 层'),
      task(2, 1, '第 2 层'),
      task(3, 2, '第 3 层'),
      task(4, 3, '第 4 层'),
      task(5, 4, '第 5 层'),
    ];

    const { container } = await renderTree();

    // 一层层展开（第 2 层 → 第 3 层 → 第 4 层）
    for (let round = 0; round < 3; round += 1) {
      const rows = rowsOf(container);
      const last = rows[rows.length - 1];
      const toggle = last.querySelector<HTMLElement>(
        '[data-testid="task-tree-toggle"]',
      );
      toggle?.click();
      // 等下一行出现
      await vi.waitFor(() => {
        expect(rowsOf(container).length).toBeGreaterThan(rows.length);
      });
    }

    // ⚠️ **五条都在**（数据一条都没被隐藏）
    expect(titlesOf(container)).toEqual([
      '第 1 层',
      '第 2 层',
      '第 3 层',
      '第 4 层',
      '第 5 层',
    ]);
    const rows = rowsOf(container);
    // 渲染层级封顶在 3
    expect(rows.map((row) => row.getAttribute('data-level'))).toEqual([
      '1',
      '2',
      '3',
      '3',
      '3',
    ]);
    // 真实层级仍在（data-depth）⇒ UI 能说清楚「它其实更深」
    expect(rows.map((row) => row.getAttribute('data-depth'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    // 缩进宽度封顶在第 3 层 ⇒ 第 4、5 层的缩进与第 3 层一样
    const indents = rows.map(
      (row) =>
        row.querySelector<HTMLElement>('[data-role="task-tree-indent"]')?.style
          .width,
    );
    expect(indents).toEqual(['0px', '24px', '48px', '48px', '48px']);
  });

  it('超过 3 层 ⇒ UI 上有一句提示（不静默）', async () => {
    mocks.tasks = [
      task(1, null, '第 1 层'),
      task(2, 1, '第 2 层'),
      task(3, 2, '第 3 层'),
      task(4, 3, '第 4 层'),
    ];

    const { container } = await renderTree();

    const warning = container.querySelector(
      '[data-testid="task-tree-depth-warning"]',
    );
    expect(warning, '超过 3 层却没有提示 ⇒ 静默折叠了').toBeTruthy();
    expect(warning?.textContent).toContain('折叠');
  });
});

describe('任务树视图 · 孤儿与环（issue #492）', () => {
  it('孤儿任务（父不存在）⇒ 照样渲染（当根），不丢数据', async () => {
    mocks.tasks = [task(1, null, '正常根'), task(2, 999, '孤儿任务')];

    const { container } = await renderTree();

    expect(titlesOf(container)).toEqual(['正常根', '孤儿任务']);
    expect(
      container.querySelector('[data-testid="task-tree-orphan-warning"]'),
      '孤儿任务没有提示 ⇒ 用户以为它被丢了',
    ).toBeTruthy();
  });

  it('父子关系成环 ⇒ 不死循环、不丢数据（环上的任务当根）', async () => {
    mocks.tasks = [task(1, 2, 'A'), task(2, 1, 'B'), task(3, null, '正常根')];

    const { container } = await renderTree();

    expect(titlesOf(container).sort()).toEqual(['A', 'B', '正常根'].sort());
    expect(
      container.querySelector('[data-testid="task-tree-cycle-warning"]'),
      '成环却没有提示',
    ).toBeTruthy();
  });
});

describe('任务树视图 · 过滤照旧生效（issue #418）', () => {
  it('共享的筛选条件在树视图里生效（过滤后的数据再组树）', async () => {
    mocks.tasks = [
      task(1, null, '要做的任务', { status_code: 'doing' }),
      task(2, 1, '它的子任务', { status_code: 'todo' }),
      task(3, null, '别的任务', { status_code: 'todo' }),
    ];

    const { container } = await render(
      <App>
        <SharedTaskFiltersProvider
          initial={{ applied: { status_code: 'todo' } }}
        >
          <TaskTreeView view="tree" onViewChange={vi.fn()} />
        </SharedTaskFiltersProvider>
      </App>,
    );

    // ⚠️ 只剩 status_code = todo 的两条
    expect(titlesOf(container)).toEqual(['它的子任务', '别的任务']);
  });
});

describe('任务树视图 · 展开 / 收起与批量删除（issue #492）', () => {
  it('点根的展开 / 收起 ⇒ 子任务出现 / 消失', async () => {
    mocks.tasks = [task(1, null, '根任务'), task(2, 1, '子任务')];

    const { container } = await renderTree();

    expect(titlesOf(container)).toEqual(['根任务', '子任务']);

    const toggle = rowsOf(container)[0].querySelector<HTMLElement>(
      '[data-testid="task-tree-toggle"]',
    );
    expect(toggle, '有子任务的行没有展开 / 收起按钮').toBeTruthy();
    toggle?.click();

    await vi.waitFor(() => {
      expect(titlesOf(container)).toEqual(['根任务']);
    });
  });

  it('勾选一行 ⇒ 出现「批量删除」；确认后真的删', async () => {
    mocks.tasks = [task(1, null, '根任务'), task(2, 1, '子任务')];

    const { container } = await renderTree();

    // 没勾选时没有批量删除按钮
    expect(
      container.querySelector('[data-testid="task-tree-batch-delete"]'),
    ).toBeFalsy();

    const checkbox = rowsOf(container)[0].querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(checkbox, '行里没有勾选框 ⇒ 批量删除无从下手').toBeTruthy();
    checkbox?.click();

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-testid="task-tree-batch-delete"]'),
      ).toBeTruthy();
    });

    // 点它 ⇒ 二次确认（文案与列表逐字一致 ⇒ 共用 deleteConfirmText）
    const button = container.querySelector<HTMLElement>(
      '[data-testid="task-tree-batch-delete"]',
    );
    button?.click();

    await vi.waitFor(() => {
      const popconfirm = document.querySelector('.ant-popconfirm');
      expect(popconfirm, '批量删除没有二次确认').toBeTruthy();
      expect(popconfirm?.textContent).toContain('确认删除选中的 1 条任务?');
    });

    const ok = document.querySelector<HTMLElement>(
      '.ant-popconfirm .ant-btn-primary',
    );
    ok?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteTasks).toHaveBeenCalledWith([1]);
    });
  });
});

describe('任务树视图 · 外壳（issue #282 · #336）', () => {
  it('独立页：ProCard + 标题 + 切换器（在标题行右侧）', async () => {
    const { container } = await renderTree();

    expect(container.querySelector('.ant-pro-card')).toBeTruthy();
    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
    const extra = container.querySelector('.ant-pro-card-extra');
    expect(extra, '卡片标题行右侧没有切换器 ⇒ 切到树视图回不来').toBeTruthy();
    expect(extra?.querySelector('.ant-segmented')).toBeTruthy();
  });

  it('切换器上有四个选项（列表 / 看板 / 甘特 / 树）', async () => {
    const { container } = await renderTree();

    const labels = Array.from(
      container.querySelectorAll('.ant-segmented-item'),
    ).map((item) => item.textContent);
    expect(labels).toEqual(['列表', '看板', '甘特', '树']);
  });

  it('详情页的页签里不套白卡（embedded）', async () => {
    const { container } = await render(
      <App>
        <TaskTreeView view="tree" onViewChange={vi.fn()} embedded />
      </App>,
    );

    expect(container.querySelector('.ant-pro-card')).toBeFalsy();
    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
  });
});
