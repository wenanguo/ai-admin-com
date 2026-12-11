import { describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({ getProjectDetail: vi.fn() }));

vi.mock('@umijs/max', () => ({
  useParams: () => ({ id: '1' }),
  useAccess: () => ({ hasPermission: () => true }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/project', () => ({
  getProjectDetail: mocks.getProjectDetail,
}));

// 四个 tab 的内容（里程碑/任务/风险/成员）在本页只测间距 ⇒ 直接打桩，
// 省得把它们的整条 import 链拖进 browser 模式
// ⚠️ **桩也把 `embedded` 摊在 DOM 上**（issue #336）⇒ 用例能断言
//    「详情页确实告诉这三个视图『嵌在页签里、不套白卡』」。
vi.mock('@/components/pm/milestone/MilestoneListView', () => ({
  MilestoneListView: (props: { embedded?: boolean }) => (
    <div data-testid="milestone-view" data-embedded={String(props.embedded)}>
      里程碑
    </div>
  ),
}));
vi.mock('@/components/pm/task/TaskWorkspace', () => ({
  TaskWorkspace: (props: { embedded?: boolean }) => (
    <div data-testid="task-view" data-embedded={String(props.embedded)}>
      任务
    </div>
  ),
}));
vi.mock('@/components/pm/risk/RiskListView', () => ({
  RiskListView: (props: { embedded?: boolean }) => (
    <div data-testid="risk-view" data-embedded={String(props.embedded)}>
      风险
    </div>
  ),
}));
vi.mock('./MembersTab', () => ({
  MembersTab: () => <div>成员</div>,
}));

import ProjectDetail from './detail';

/**
 * 项目详情页的**间距**。
 *
 * 钉死：子标签（概览/里程碑/任务/风险/成员）那一排**上面的空白**不要太高
 * —— 那是 Card body 的 padding-top ⇒ 24px 太空了 ⇒ 收到 12px。
 */
describe('项目详情页 · 子标签上方的空白', () => {
  it('标签栏紧贴 Card 标题栏（间隙 ≤ 12px）', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001' },
    });

    const { container } = await render(<ProjectDetail />);

    const body = container.querySelector<HTMLElement>('.ant-card-body');
    const nav = container.querySelector<HTMLElement>('.ant-tabs-nav');
    expect(body).toBeTruthy();
    expect(nav).toBeTruthy();

    const gap =
      nav!.getBoundingClientRect().top - body!.getBoundingClientRect().top;

    expect(gap).toBeLessThanOrEqual(12);
  });

  /**
   * **四周的留白一起收窄**（issue #336）。
   *
   * ⚠️ **这条断言在 #336 同步改过**（改断言，不许删断言）：
   *    #247 时代只收窄了「上面」那一处 ⇒ 左右与下方还是 24px；
   *    #336（人拍板的方案「乙」）把三边**一起**收了 ⇒ 上下左右都是 12px。
   */
  it('四周的留白一起收窄到 12px（issue #336）', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001' },
    });

    const { container } = await render(<ProjectDetail />);

    const body = container.querySelector<HTMLElement>('.ant-card-body');
    expect(body).toBeTruthy();

    const style = getComputedStyle(body as HTMLElement);
    expect(style.paddingTop).toBe('12px');
    expect(style.paddingLeft).toBe('12px');
    expect(style.paddingRight).toBe('12px');
    expect(style.paddingBottom).toBe('12px');
  });
});

/**
 * **页签里的三个视图都不套白卡**（issue #336 · 方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` 标记**（不是「有没有 projectId」）
 *    ⇒ 详情页必须**显式告诉**这三个视图「嵌在页签里」。
 */
describe('项目详情页 · 页签里的视图不套白卡', () => {
  it('里程碑 / 任务 / 风险三个页签都收到了 embedded', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001' },
    });

    const { getByRole, getByTestId } = await render(<ProjectDetail />);

    // ⚠️ **antd 的 Tabs 是懒挂载** ⇒ 页签没点开 ⇒ 面板里没有那个视图
    //    ⇒ 要一个一个点开再断言。
    for (const [tab, testId] of [
      ['里程碑', 'milestone-view'],
      ['任务', 'task-view'],
      ['风险', 'risk-view'],
    ] as const) {
      await userEvent.click(getByRole('tab', { name: tab }));
      expect(
        getByTestId(testId).element().getAttribute('data-embedded'),
        `${tab} 页签没有收到 embedded ⇒ 详情页里它还会套白卡`,
      ).toBe('true');
    }
  });
});
