import { describe, expect, it, vi } from 'vitest';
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
vi.mock('@/components/pm/milestone/MilestoneListView', () => ({
  MilestoneListView: () => <div>里程碑</div>,
}));
vi.mock('@/components/pm/task/TaskWorkspace', () => ({
  TaskWorkspace: () => <div>任务</div>,
}));
vi.mock('@/components/pm/risk/RiskListView', () => ({
  RiskListView: () => <div>风险</div>,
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

    await render(<ProjectDetail />);

    const body = document.querySelector('.ant-card-body');
    const nav = document.querySelector('.ant-tabs-nav');
    expect(body).toBeTruthy();
    expect(nav).toBeTruthy();

    const gap =
      nav!.getBoundingClientRect().top - body!.getBoundingClientRect().top;

    expect(gap).toBeLessThanOrEqual(12);
  });
});
