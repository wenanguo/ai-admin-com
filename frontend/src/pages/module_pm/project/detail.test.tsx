import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  getProjectDetail: vi.fn(),
  /** 权限判断（可控 ⇒ 能验「没权限时那个按钮**不出现**」） */
  hasPermission: vi.fn<(code: string) => boolean>(),
  /** 评论列表（issue #493 的「评论」页签） */
  listComments: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useParams: () => ({ id: '1' }),
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
  /*
    ⚠️ issue #490：详情页标题栏里多了一个「← 工作台」回链（`Link`）
       ⇒ mock 里也得有它，否则渲染那一格时元素类型是 undefined ⇒ 整页炸掉。
    ⚠️ **issue #560 把那个回链删了** ⇒ mock 留着（无害的兜底），
       但**页面里已经不再渲染**它 ⇒ 用例改为断言「标题栏没有回工作台的链接」。
  */
  Link: (props: { children?: unknown }) => props.children,
}));

vi.mock('@/services/api/pm/project', () => ({
  getProjectDetail: mocks.getProjectDetail,
  // 推进状态弹窗（issue #436）—— 本用例不提交那个弹窗
  transitionProject: vi.fn(),
}));

// 「我的统计」数据卡区（issue #435）—— 本页顶部就有它
// ⇒ 它的 service 在这里打桩（不打桩的话会拖进真的 request 层）
vi.mock('@/services/api/pm/meStats', () => ({
  getMyStats: vi.fn().mockResolvedValue({
    data: { active_tasks: 0, week_done: 0, ai_used: 0 },
  }),
}));

// 评论 service（issue #493 的「评论」页签）—— 打桩才能断言**请求体**
vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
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
// 「会议记录」页签（issue #471）—— 同款打桩：桩把 projectId 摊在 DOM 上
// ⇒ 用例能断言「这个页签**只**看当前项目的会议记录」。
vi.mock('@/components/pm/meeting/MeetingListView', () => ({
  MeetingListView: (props: { projectId?: number; embedded?: boolean }) => (
    <div
      data-testid="meeting-view"
      data-embedded={String(props.embedded)}
      data-project-id={String(props.projectId)}
    >
      会议记录
    </div>
  ),
}));
vi.mock('./MembersTab', () => ({
  MembersTab: () => <div>成员</div>,
}));

/*
  **「问本项目」弹窗**（issue #524）—— 同款打桩。

  ⚠️ 打桩是为了**不把项目助理整条 import 链拖进 browser 模式**
    （它会去 import 取数用的 service ⇒ service 会 import `@umijs/max` ⇒ 浏览器里 `process` 未定义）。
  ⇒ 桩把 `projectId` 摊在 DOM 上 ⇒ 用例能断言「**直接带上了当前项目**」。
*/
vi.mock('@/components/pm/assistant/AssistantChat', () => ({
  default: (props: { projectId?: number; projectName?: string | null }) => (
    <div
      data-testid="assistant-chat"
      data-project-id={String(props.projectId)}
      data-project-name={String(props.projectName ?? '')}
    >
      项目助理
    </div>
  ),
}));

// 「进度」页签（issue #491）—— 同款打桩：桩把 projectId 摊在 DOM 上
// ⇒ 用例能断言「这个页签**只**算当前项目的指标」。
vi.mock('@/components/pm/progress/ProgressTab', () => ({
  ProgressTab: (props: { projectId?: number; embedded?: boolean }) => (
    <div
      data-testid="progress-view"
      data-embedded={String(props.embedded)}
      data-project-id={String(props.projectId)}
    >
      进度
    </div>
  ),
}));

import ProjectDetail from './detail';

/**
 * **「推进状态」入口**（issue #436）。
 *
 * 钉死两件事：
 * 1. 有 `module_pm_project:pm_project:transition` 权限 ⇒ 详情页顶部
 *    （状态/优先级标签**同一区域**）有「推进状态」按钮；
 * 2. **没权限 ⇒ 整个按钮不渲染**（不是 disabled）——
 *    ⚠️ 这个权限码与 `update` **是两个码**。
 */
describe('项目详情页 · 「推进状态」入口（issue #436）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // ⚠️ 默认**全部有权限**（下面的「没权限」用例自己改）
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
  });

  /** 页面上的「推进状态」按钮 */
  function transitionButtons(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '推进状态',
    );
  }

  it('有 transition 权限 ⇒ 顶部有「推进状态」按钮', async () => {
    const { container } = await render(<ProjectDetail />);

    expect(
      transitionButtons(container).length,
      '详情页顶部没有「推进状态」按钮',
    ).toBeGreaterThan(0);
  });

  it('没有 transition 权限 ⇒ 整个按钮**不渲染**（不是 disabled）', async () => {
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_project:pm_project:transition',
    );

    const { container } = await render(<ProjectDetail />);

    expect(
      transitionButtons(container).length,
      '没 transition 权限却出现了「推进状态」按钮',
    ).toBe(0);
  });
});

/**
 * 项目详情页标题栏的**「← 工作台」回链**（issue #560）。
 *
 * ⚠️ **人 2026-12-24 的需求**「把项目详情页里面的 工作台的链接删除」
 *   ⇒ 详情页标题栏里**不再有**那个回链（`pm-project-back-to-dashboard`）。
 *
 * ⚠️ 钉死的是「**不存在**」⇒ 防止以后又被加回来
 *   （⚠️ 改动是**改断言**，不是删断言）。
 *
 * ⚠️ `Link` 的 mock 只渲染 children（不摊 `data-testid`）⇒
 *   这里断的是**文字**「工作台」不再出现在标题栏里。
 */
describe('项目详情页 · 标题栏没有「← 工作台」回链（issue #560）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
  });

  it('标题栏里没有「工作台」回链', async () => {
    const { container } = await render(<ProjectDetail />);

    const head = container.querySelector<HTMLElement>('.ant-card-head');
    expect(head).toBeTruthy();

    expect(
      head?.textContent ?? '',
      '详情页标题栏里又出现了「工作台」回链',
    ).not.toContain('工作台');

    expect(
      container.querySelectorAll('[data-testid="pm-project-back-to-dashboard"]')
        .length,
      '详情页里又出现了 pm-project-back-to-dashboard',
    ).toBe(0);
  });
});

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
 * **页签栏与内容之间那条空白带**（issue #346）。
 *
 * 人 2026-12-14 标红的那条：页签栏（概览 / 里程碑 / 任务 / 风险 / 成员）
 * 与**其下方内容**之间的一条横向空白带。
 *
 * ⚠️ **根因**（读 antd 6 源码，不是猜）：`.ant-tabs-nav`（页签栏）自带
 *    `margin: 0 0 16px 0` ⇒ 页签栏自己就有 16px 的下边距。
 * ⇒ 改法：用 antd 6 的**语义化样式 prop** `styles.header`（= 页签栏那块）
 *    **精确收掉这一条** ⇒ **不写全局 CSS 覆盖 `.ant-tabs-nav`**（会影响全站所有 Tabs）。
 *
 * ⚠️ **这里钉的是「机制」**（页签栏自己的下外边距 = 0）——
 *    **实测像素**由 `frontend/e2e/project-detail-tab-gap.spec.ts`（真浏览器）量。
 */
describe('项目详情页 · 页签栏与内容之间的空白带', () => {
  it('页签栏的下外边距是 0（antd 默认的 16px 收掉了）', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001' },
    });

    const { container } = await render(<ProjectDetail />);

    const nav = container.querySelector<HTMLElement>('.ant-tabs-nav');
    expect(nav).toBeTruthy();

    // ⚠️ 收成 0，**不许是负数**（负间距 ⇒ 内容会顶到页签文字上）
    expect(getComputedStyle(nav as HTMLElement).marginBottom).toBe('0px');
  });

  it('内容没有顶到页签文字上（净效果 ≥ 0）', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001' },
    });

    const { container } = await render(<ProjectDetail />);

    const activeTab = container.querySelector<HTMLElement>('.ant-tabs-tab-active');
    const pane = container.querySelector<HTMLElement>('.ant-tabs-content-active');
    expect(activeTab).toBeTruthy();
    expect(pane).toBeTruthy();

    // 页签**文字**的底边（页签元素本身还带 12px 下内边距 ⇒ 不能拿元素的底边当文字底边）
    const range = document.createRange();
    range.selectNodeContents(activeTab as HTMLElement);
    const rects = Array.from(range.getClientRects());
    expect(rects.length).toBeGreaterThan(0);
    const textBottom = Math.max(...rects.map((rect) => rect.bottom));

    const paneTop = (pane as HTMLElement).getBoundingClientRect().top;

    // 内容不许压到页签文字上（负数 = 压上去了）
    expect(paneTop).toBeGreaterThanOrEqual(textBottom);
  });
});

/**
 * **页签里的三个视图都不套白卡**（issue #336 · 方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` 标记**（不是「有没有 projectId」）
 *    ⇒ 详情页必须**显式告诉**这三个视图「嵌在页签里」。
 */describe('项目详情页 · 页签里的视图不套白卡', () => {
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

/**
 * **「会议记录」页签**（issue #471）。
 *
 * 钉死两件事：
 * 1. 详情页多了一个「会议记录」页签（与既有页签同一排）；
 * 2. 它**只看当前项目**的会议记录（`projectId` = 路由里的项目 id）。
 */
describe('项目详情页 · 「会议记录」页签（issue #471）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
  });

  it('有「会议记录」页签，点开后是**当前项目**的会议记录列表', async () => {
    const { getByRole, getByTestId } = await render(<ProjectDetail />);

    const tab = getByRole('tab', { name: '会议记录' });
    await expect.element(tab).toBeVisible();

    await userEvent.click(tab);

    const view = getByTestId('meeting-view');
    expect(
      view.element().getAttribute('data-project-id'),
      '会议记录页签没有限定到当前项目',
    ).toBe('1');
    // 与其它页签同一口径：详情页里**不套白卡**
    expect(view.element().getAttribute('data-embedded')).toBe('true');
  });
});

/**
 * **「进度」内容并进「概览」页签**（issue #543）。
 *
 * 钉死四件事：
 * 1. **页签是 7 个**（⭐ 8 → 7 ⇒ 「进度」页签没了 ⇒ 顺序为
 *    概览/里程碑/任务/风险/评论/会议记录/成员）；
 * 2. **概览里依次有**：项目基本信息 · **我的统计** · **进度**；
 * 3. **我的统计只在概览里出现一次**（⭐ 页签之上不再有那三个框）
 *    ⇒ 且它**带着小标题与说明**（是「我」的统计、不是本项目的）；
 * 4. 进度内容**只看当前项目**（`projectId` = 路由里的项目 id）且**嵌在页签里**。
 */
describe('项目详情页 · 「进度」并进「概览」页签（issue #543）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
  });

  it('页签是 7 个：「进度」页签没了，其余页签顺序与文案一字不动', async () => {
    const { container } = await render(<ProjectDetail />);

    const labels = Array.from(
      container.querySelectorAll<HTMLElement>('.ant-tabs-tab'),
    ).map((tab) => tab.textContent?.trim());

    expect(labels).toEqual([
      '概览',
      '里程碑',
      '任务',
      '风险',
      // ⚠️ issue #493：「评论」插在「风险」之后（既有页签的顺序一字不动）
      '评论',
      '会议记录',
      '成员',
    ]);
    // ⛔ 「进度」不再是页签
    expect(labels).not.toContain('进度');
  });

  it('概览里依次是：项目基本信息 → 我的统计 → 进度', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const overview = getByTestId('pm-overview-tab').element();
    const descriptions = overview.querySelector('.ant-descriptions');
    const myStats = getByTestId('pm-overview-my-stats').element();
    const progress = getByTestId('pm-overview-progress').element();

    expect(descriptions).toBeTruthy();
    expect(myStats).toBeTruthy();
    expect(progress).toBeTruthy();

    // 顺序：基本信息 → 我的统计 → 进度
    const order = Array.from(overview.children);
    const descIndex = descriptions ? order.indexOf(descriptions) : -1;
    expect(descIndex).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(myStats)).toBeGreaterThan(descIndex);
    expect(order.indexOf(progress)).toBeGreaterThan(order.indexOf(myStats));
  });

  it('我的统计**只在概览里出现一次**（页签之上不再有那三个框）', async () => {
    const { container, getByTestId } = await render(<ProjectDetail />);

    // 全页只有一处
    expect(container.querySelectorAll('[data-testid="my-stats"]').length).toBe(1);

    // ⭐ 而且它在**页签内容里**（不是页签之上的独立卡片区）
    const myStats = getByTestId('my-stats').element();
    expect(myStats.closest('.ant-tabs-content')).toBeTruthy();
  });

  it('「我的统计」有小标题与说明（是「我」的统计、不是本项目的）', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const title = getByTestId('pm-overview-my-stats-title').element();
    expect(title.textContent).toContain('我的统计');
    const note = getByTestId('pm-overview-my-stats-note').element();
    expect(note.textContent).toContain('我个人的统计');
    expect(note.textContent).toContain('不是本项目的');
  });

  it('「AI 使用次数」那张卡仍在（值是后端返回的 0）且保留说明', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const aiUsed = getByTestId('my-stats-ai_used').element();
    // ⚠️ 取数是异步的 ⇒ 等它落到值上再断言
    await vi.waitFor(() => {
      expect(aiUsed.textContent).toContain('AI 使用次数');
      // ⚠️ 后端恒为 0 ⇒ 照常显示这张卡（说明也保留）
      expect(aiUsed.textContent).toContain('0');
      expect(aiUsed.textContent).toContain('后端暂未统计，恒为 0');
    });
  });

  it('进度内容在概览里，只算当前项目（并嵌在页签里，不套白卡）', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const view = getByTestId('progress-view');
    expect(
      view.element().getAttribute('data-project-id'),
      '概览里的进度没有限定到当前项目',
    ).toBe('1');
    expect(view.element().getAttribute('data-embedded')).toBe('true');
  });
});

/**
 * **「评论」页签**（issue #493）。
 *
 * 钉死四件事：
 * 1. 详情页有 **7 个**页签（⭐ issue #543 把「进度」并进「概览」⇒ 8 → 7），
 *    「评论」**插在「风险」之后**（既有页签顺序不动）；
 * 2. 点开「评论」⇒ 请求里的 `target_type_code='project'` + `target_id=项目 id`；
 * 3. 形态与其它页签一致（**内嵌**，不套抽屉）；
 * 4. ⛔ 没有 `module_pm_comment:pm_comment:query` ⇒ **页签整个不渲染**。
 */
describe('项目详情页 · 「评论」页签（issue #493）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
    mocks.listComments.mockResolvedValue({ data: { items: [] } });
  });

  it('7 个页签：「评论」插在「风险」之后、「会议记录」之前', async () => {
    const { container } = await render(<ProjectDetail />);

    const labels = Array.from(
      container.querySelectorAll<HTMLElement>('.ant-tabs-tab'),
    ).map((tab) => tab.textContent?.trim());

    expect(labels).toEqual([
      '概览',
      '里程碑',
      '任务',
      '风险',
      '评论',
      '会议记录',
      '成员',
    ]);
  });

  it('点开「评论」⇒ 按 target_type_code=project + target_id=项目 id 取评论', async () => {
    const { getByRole } = await render(<ProjectDetail />);

    await userEvent.click(getByRole('tab', { name: '评论' }));

    await vi.waitFor(() => {
      expect(mocks.listComments).toHaveBeenCalled();
    });
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'project',
      target_id: 1,
      page_no: 1,
      page_size: 100,
    });
  });

  it('⛔ 没有评论查询权限 ⇒ **页签整个不渲染**（不是 disabled）', async () => {
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_comment:pm_comment:query',
    );

    const { container } = await render(<ProjectDetail />);

    const labels = Array.from(
      container.querySelectorAll<HTMLElement>('.ant-tabs-tab'),
    ).map((tab) => tab.textContent?.trim());

    expect(labels).not.toContain('评论');
    expect(labels).toContain('概览');
    expect(labels).toContain('成员');
  });
});

/**
 * **「问本项目」入口**（issue #524）。
 *
 * 钉死两件事：
 * 1. 详情页顶部（状态/优先级标签**同一区域**）有「问本项目」按钮
 *    ⇒ ⇒ **入口不依赖侧边栏**（侧边栏没有 AI 菜单）；
 * 2. 点开 ⇒ 弹窗里就是项目助理 ⇒ 且**直接带上了当前项目 id**。
 */
describe('项目详情页 · 「问本项目」入口（issue #524）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockImplementation(() => true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '星河项目', code: 'PRJ-001' },
    });
  });

  it('顶部有「问本项目」按钮', async () => {
    const { container } = await render(<ProjectDetail />);

    const button = container.querySelector(
      '[data-testid="pm-project-ask-assistant"]',
    );
    expect(button).toBeTruthy();
    expect(button?.textContent).toContain('问本项目');
  });

  it('点开 ⇒ 弹窗里是项目助理（并直接带上 project_id）', async () => {
    const { container } = await render(<ProjectDetail />);

    const button = container.querySelector(
      '[data-testid="pm-project-ask-assistant"]',
    ) as HTMLElement;
    await userEvent.click(button);

    await vi.waitFor(() => {
      // ⚠️ Modal 渲染在 portal 里 ⇒ 从 document 上找
      expect(
        document.querySelector('[data-testid="assistant-chat"]'),
      ).toBeTruthy();
    });
    const assistant = document.querySelector('[data-testid="assistant-chat"]');
    expect(assistant?.getAttribute('data-project-id')).toBe('1');
    expect(assistant?.getAttribute('data-project-name')).toBe('星河项目');
  });
});

/**
 * **「概览」内容与页签栏之间留一点间隔**（issue #578）。
 *
 * 人 2026-12-24 原话：「项目详情 的概览部分，页面内容跟上面标签页贴得太近了，
 * 文字都顶着最上面了，加一个间隔」⇒ 只给 `pm-overview-tab` 加 `paddingTop: 16`。
 *
 * 钉死三件事：
 * 1. 概览内容容器有 `paddingTop: 16`（**只有概览**）；
 * 2. ⛔ 页签栏的 `marginBottom: 0`（issue #346 的口径）**不动**；
 * 3. 概览内部顺序与内容不变（基本信息 → 我的统计 → 进度）。
 */
describe('项目详情页 · 「概览」与页签栏的间隔（issue #578）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getProjectDetail.mockResolvedValue({
      data: { id: 1, name: '项目一', code: 'P-001', status_code: 'planning' },
    });
  });

  it('概览内容容器有 paddingTop: 16（内容不再顶着页签栏）', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const overview = getByTestId('pm-overview-tab').element();
    expect(getComputedStyle(overview).paddingTop).toBe('16px');
  });

  it('⛔ 页签栏的 marginBottom 仍是 0（issue #346 的口径不动）', async () => {
    const { container } = await render(<ProjectDetail />);

    const nav = container.querySelector<HTMLElement>('.ant-tabs-nav');
    expect(nav).toBeTruthy();
    if (!nav) throw new Error('页签栏没渲染');
    expect(getComputedStyle(nav).marginBottom).toBe('0px');
  });

  it('概览内部顺序与内容不变（基本信息 → 我的统计 → 进度）', async () => {
    const { getByTestId } = await render(<ProjectDetail />);

    const overview = getByTestId('pm-overview-tab').element();
    const order = Array.from(overview.children);
    const descriptions = overview.querySelector('.ant-descriptions');
    const myStats = getByTestId('pm-overview-my-stats').element();
    const progress = getByTestId('pm-overview-progress').element();

    const descIndex = descriptions ? order.indexOf(descriptions) : -1;
    expect(descIndex).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(myStats)).toBeGreaterThan(descIndex);
    expect(order.indexOf(progress)).toBeGreaterThan(order.indexOf(myStats));
  });
});
