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
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

/** 看板的取数与分列：这里只关心「外壳」⇒ 换成固定数据 */
vi.mock('./useBoardColumns', () => ({
  useBoardColumns: () => ({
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
  }),
}));

/** 字典（卡片上的优先级标签用）：空壳，不发请求 */
vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: () => ({ options: [], loading: false }),
}));

import { TaskBoard } from './TaskBoard';

describe('任务看板视图的白底卡片（issue #277）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
  });

  afterEach(async () => {
    await cleanup();
  });

  it('根容器是 ProCard：白底与列表视图同款同源', async () => {
    const { container } = await render(<TaskBoard />);

    // ⚠️ 看板以前是「裸 div」⇒ 灰底直接透出来（与列表视图不一致）
    const card = container.querySelector('.ant-pro-card');
    expect(card, '看板的根容器应该是 ProCard（白底由它提供）').toBeTruthy();
    // e2e 靠它定位那张白卡
    expect(card?.getAttribute('data-testid')).toBe('task-view-card');
  });

  it('标题在 ProCard 的标题栏里（标题与白底同一个组件提供）', async () => {
    const { container } = await render(<TaskBoard />);

    // 标题在**卡片的标题栏**里（不是自己画的一行 span）
    const title = container.querySelector('.ant-pro-card-title');
    expect(title?.textContent).toBe('任务管理');
    // e2e 靠它定位
    expect(
      container.querySelector('[data-testid="task-view-title"]')?.textContent,
    ).toBe('任务管理');
  });

  it('卡片高度是「量出来」的（useContentHeight 的 ref 落在卡片根节点上）', async () => {    // ⚠️ **这条盯的是 ref 有没有真的落到 ProCard 的根节点上**：
    //    ref 断了 ⇒ 量不到 ⇒ 高度会停在兜底值（420）⇒ 卡片撑破内容区。
    //    ⇒ 用一个 600px 高、自己滚的容器当「内容区」⇒ 量对了就该是 600。
    const { container } = await render(
      <div style={{ height: 600, overflowY: 'auto' }}>
        <TaskBoard />
      </div>,
    );

    const card = container.querySelector('[data-testid="task-view-card"]');
    await vi.waitFor(() => {
      expect(card?.getBoundingClientRect().height).toBeCloseTo(600, 0);
    });
  });

  it('卡片 body 装得下内容（列区不撑破卡片 ⇒ 页面不多一条滚动条）', async () => {
    const { container } = await render(<TaskBoard />);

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
