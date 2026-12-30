import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  modalFormItem,
  pickInModal,
  pickTodayRange,
  seedAuthState,
  tableRows,
  typeTagsInModal,
  waitForApp,
} from './helpers';
import {
  CURRENT_INFO_URL,
  dictDataResponse,
  dictDataUrl,
  okResponse,
  PROJECT_CREATE_URL,
  PROJECT_DELETE_URL,
  PROJECT_DETAIL_URL,
  PROJECT_LIST_URL,
  PROJECT_PAGE_PATH,
  PROJECT_TRANSITION_URL,
  PROJECT_UPDATE_URL,
  pmCurrentUserResponse,
  pmCurrentUserResponseWithoutTransition,
  projectDetailResponse,
  priorityDictResponse,
  projectListResponse,
  projectRow,
  setupProjectPage,
  statusDictResponse,
  USER_LIST_URL,
  userListResponse,
  visibilityDictResponse,
} from './pm-project-fixture';

/**
 * 项目管理列表页(/pm/project)的前端闭环,接口全部拦截。
 *
 * 覆盖五件事(brief 逐条):
 * - 列表渲染 + 分页参数用后端约定的 page_no / page_size
 * - 新增提交的是**线上码**:status_code='planning' / priority_code='P1'
 *   (字典的 dict_value,不是中文标签「规划中」「高」)
 * - code 不符合 ^[A-Z0-9_-]{2,32}$ 时表单内报错,请求根本不发
 * - 编辑提交 owner_id(后端必填,整对象 PUT)
 * - 删除的请求体是**裸数组**(后端 delete 接口收 ids: list[int])
 *
 * 菜单树与既有 spec 的差别:PM 模块挂在「/pm」目录下,不是 /system ——
 * 这里手造信封(子菜单的相对 route_path 'project' 会被拼到 /pm 下,
 * 必须与前端路由表对齐)。helpers.buildCurrentUserResponse 现在也支持
 * 自定义父目录(helpers 的 MenuParent),但这份夹具的 id/用户字段是
 * 本仓自己的,保持原样不动。
 *
 * ⚠️ 这份夹具现在住在 **./pm-project-fixture.ts**(项目工作台的 spec 也共用它):
 *    测试文件之间互相 import 会把被 import 的 `test(...)` **再注册一遍**
 *    ⇒ 共用的夹具必须放在**不是测试文件**的模块里。
 */

const PROJECT_MEMBERS_URL = `**/api/v1${PM_PROJECT_PREFIX}/members/1`;
const PROJECT_MEMBER_ADD_URL = `**/api/v1${PM_PROJECT_PREFIX}/member/add**`;
const PROJECT_MEMBER_REMOVE_URL = `**/api/v1${PM_PROJECT_PREFIX}/member/remove**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const RISK_LIST_URL = `**/api/v1${PM_RISK_PREFIX}/list**`;

/* -------------------------------------------------------------------------- */
/* 详情页用到的其余字典                                                         */
/* -------------------------------------------------------------------------- */

/** 里程碑状态(五态:upcoming/in_progress/at_risk/done/missed) */
const milestoneStatusDictResponse = dictDataResponse([
  { dict_label: '未开始', dict_value: 'upcoming', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '风险', dict_value: 'at_risk', list_class: 'warning' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
  { dict_label: '已延期', dict_value: 'missed', list_class: 'danger' },
]);

/** 任务状态(七态) */
const taskStatusDictResponse = dictDataResponse([
  { dict_label: '待规划', dict_value: 'backlog', list_class: 'default' },
  { dict_label: '待办', dict_value: 'todo', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '阻塞', dict_value: 'blocked', list_class: 'warning' },
  { dict_label: '评审', dict_value: 'review', list_class: 'primary' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
  { dict_label: '已取消', dict_value: 'cancelled', list_class: 'danger' },
]);

/** 风险状态(五态) */
/** 任务类型(独立任务页的「类型」列要它) */
const taskTypeDictResponse = dictDataResponse([
  { dict_label: '功能', dict_value: 'feature', list_class: 'primary' },
  { dict_label: '缺陷', dict_value: 'bug', list_class: 'danger' },
]);

const riskStatusDictResponse = dictDataResponse([
  { dict_label: '已识别', dict_value: 'identified', list_class: 'info' },
  { dict_label: '分析中', dict_value: 'analyzing', list_class: 'primary' },
  { dict_label: '缓解中', dict_value: 'mitigating', list_class: 'warning' },
  { dict_label: '已关闭', dict_value: 'closed', list_class: 'success' },
  { dict_label: '已发生', dict_value: 'realized', list_class: 'danger' },
]);

/** 项目成员角色(五角色) */
const projectRoleDictResponse = dictDataResponse([
  { dict_label: '浏览者', dict_value: 'viewer', list_class: 'default' },
  { dict_label: '成员', dict_value: 'member', list_class: 'info' },
  { dict_label: '执行者', dict_value: 'assignee', list_class: 'primary' },
  { dict_label: '管理者', dict_value: 'manager', list_class: 'warning' },
  { dict_label: '所有者', dict_value: 'owner', list_class: 'danger' },
]);

/* -------------------------------------------------------------------------- */
/* 项目详情页的夹具                                                             */
/* -------------------------------------------------------------------------- */

/**
 * ⚠️ 详情接口的信封与 URL 现在住在**共享夹具** `pm-project-fixture.ts`
 * （`projectDetailResponse` / `PROJECT_DETAIL_URL`）——
 * 列表页的编辑弹窗**提交前**也要读它（issue #436）⇒ 两边共用一份。
 */

/**
 * 里程碑 tab 的那一行(形状对齐 MilestoneOut)。
 * progress=66 是后端缓存的派生字段 —— 里程碑响应里没有任何任务数据,
 * 前端不可能算出 66,页面能显示它就证明读的是后端字段而不是前端重算
 */
const milestoneRow = {
  id: 11,
  project_id: 1,
  name: '需求分析完成',
  description: '输出需求规格说明书',
  start_date: '2026-11-05',
  due_date: '2026-11-20',
  actual_start_date: '2026-11-06',
  actual_end_date: null,
  status_code: 'in_progress',
  deliverables: null,
  sort_order: 1,
  health_score: 80,
  progress: 66,
  project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-10 09:00:00',
};

/**
 * 一屏拉不满的里程碑:后端一共 250 个,但只回了**最新的 100 个**
 * (后端 page_size 上限就是 100 —— 详情页的子列表一次只拉一页,不翻页)
 */
const truncatedMilestoneRows = Array.from({ length: 100 }, (_, index) => ({
  ...milestoneRow,
  id: 1000 + index,
  name: `里程碑 ${index + 1}`,
}));

/** 任务 tab 的那一行(形状对齐 TaskOut;负责人读 assignee_by 冗余字段) */
const taskRow = {
  id: 21,
  project_id: 1,
  milestone_id: 11,
  parent_id: null,
  title: '输出需求规格说明书',
  description: null,
  type_code: 'feature',
  status_code: 'in_progress',
  priority_code: 'P1',
  estimate_hours: 8,
  actual_hours: 4,
  assignee_id: 1,
  reporter_id: 1,
  reviewers: null,
  labels: null,
  start_date: '2026-11-06',
  due_date: '2026-11-15',
  actual_start_date: '2026-11-06',
  actual_end_date: null,
  sort_order: 0,
  created_via_code: 'manual',
  blocked_reason: null,
  assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
  reporter_by: { id: 1, name: '张三', username: 'zhangsan' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-06 09:00:00',
};

/**
 * 风险 tab 的两行(形状对齐 RiskOut)。后端只有 score 没有 level ——
 * 16(4×4)按共享件 riskLevel 落 SEVERE,6(2×3)落 MEDIUM,
 * 两个不同等级能证明等级标签真的是按 score 推导的
 */
const riskRows = [
  {
    id: 31,
    project_id: 1,
    title: '核心开发人员流失',
    description: null,
    category_code: 'scope',
    probability: 4,
    impact: 4,
    score: 16,
    status_code: 'identified',
    owner_id: 1,
    mitigation_plan: null,
    contingency_plan: null,
    due_date: null,
    trigger_date: null,
    created_via_code: 'manual',
    ai_suggestion: null,
    created_time: '2026-11-01 09:00:00',
    updated_time: '2026-11-01 09:00:00',
  },
  {
    id: 32,
    project_id: 1,
    title: '需求评审延期',
    description: null,
    category_code: 'schedule',
    probability: 2,
    impact: 3,
    score: 6,
    status_code: 'mitigating',
    owner_id: 2,
    mitigation_plan: '提前锁定评审时间',
    contingency_plan: null,
    due_date: '2026-11-25',
    trigger_date: null,
    created_via_code: 'manual',
    ai_suggestion: null,
    created_time: '2026-11-01 09:00:00',
    updated_time: '2026-11-02 09:00:00',
  },
];

/** 成员 tab 的那一行(形状对齐 ProjectMemberOut;姓名在 user_info 里) */
const memberRow = {
  id: 41,
  project_id: 1,
  user_id: 1,
  role_code: 'owner',
  joined_at: '2026-11-01T09:00:00',
  user_info: { id: 1, username: 'zhangsan', name: '张三' },
};

/**
 * ⭐ **普通成员**（issue #593）—— **不是**项目负责人 ⇒ ⇒ 他**照常可以被移除**。
 *
 * ⚠️ 项目详情那条 fixture 的 `owner_id` 是 **1** ⇒ 张三就是**负责人**
 * ⇒ ⇒ 他的那一行**不渲染「移除」**（issue #593 的新口径）。
 */
const otherMemberRow = {
  id: 42,
  project_id: 1,
  user_id: 2,
  role_code: 'member',
  joined_at: '2026-11-02T09:00:00',
  user_info: { id: 2, username: 'lisi', name: '李四' },
};

/**
 * 详情页子列表的分页信封(详情页不翻页,一次拉满 page_size=100)。
 *
 * total 默认等于 items 的条数;单独传 total 用来造「后端一共 N 条、
 * 只回了 M 条」的截断夹具(后端 page_size 上限就是 100)
 */
function pagedListResponse(items: unknown[], total = items.length) {
  return {
    code: 0,
    msg: '查询成功',
    data: {
      items,
      total,
      page_no: 1,
      page_size: 100,
      has_next: false,
    },
    status_code: 200,
    success: true,
  };
}

/** members 接口的信封:返回的是**数组**(不是分页信封) */
function membersResponse(members: unknown[]) {
  return {
    code: 0,
    msg: '获取项目成员列表成功',
    data: members,
    status_code: 200,
    success: true,
  };
}

/**
 * 当前激活的 tab 面板(懒挂载:只有打开过的 tab 才在 DOM 里)。
 * 隐藏面板是 aria-hidden="true",激活的才是 false —— 用 ARIA 契约选,
 * 不碰 antd 内部类名(antd 6 的面板类名已从 ant-tabs-tabpane-* 改成 ant-tabs-content-*)
 *
 */
function activePanel(page: Page) {
  return page.locator('[role="tabpanel"][aria-hidden="false"]');
}

/**
 * 详情页四个 tab 的子列表收集器：project_id 过滤断言与懒加载断言共用 ——
 * 懒加载要求进页面时四个数组都是空的
 */
type SubListRequests = {
  milestones: string[];
  tasks: string[];
  risks: string[];
  members: string[];
};

/** 详情页子列表夹具：不传就给空列表 */
type DetailTabFixture = {
  milestones?: unknown[];
  tasks?: unknown[];
  risks?: unknown[];
  members?: unknown[];
  /**
   * 子列表信封里的 total(默认等于 items 的条数)。
   * 用来造「后端一共 N 条、只回了 M 条」的截断夹具
   */
  totals?: {
    milestones?: number;
    tasks?: number;
    risks?: number;
  };
};

/**
 * 装好详情页：登录态 + current/info 菜单树(复用列表页那套) +
 * 项目详情 + 详情页要用的全部字典 + 四个子列表接口。
 *
 * 子列表接口在这里一并拦截并收集 URL —— 既是 project_id 过滤断言的素材，
 * 也是懒加载断言的素材(进页面时四个收集器都该是空的)
 */
async function setupProjectDetailPage(
  page: Page,
  fixture: DetailTabFixture = {},
): Promise<SubListRequests> {
  const requests: SubListRequests = {
    milestones: [],
    tasks: [],
    risks: [],
    members: [],
  };

  await page.route(CURRENT_INFO_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(pmCurrentUserResponse),
    }),
  );

  await page.route(PROJECT_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectDetailResponse),
    }),
  );

  // 详情页用到的全部字典：概览三个与列表页共用，另加四个 tab 各自的
  const dictBodies: Record<string, unknown> = {
    module_pm_project_status: statusDictResponse,
    module_pm_priority: priorityDictResponse,
    module_pm_visibility: visibilityDictResponse,
    module_pm_milestone_status: milestoneStatusDictResponse,
    module_pm_task_status: taskStatusDictResponse,
    module_pm_task_type: taskTypeDictResponse,
    module_pm_risk_status: riskStatusDictResponse,
    module_pm_project_role: projectRoleDictResponse,
  };
  for (const [dictType, body] of Object.entries(dictBodies)) {
    await page.route(dictDataUrl(dictType), (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      }),
    );
  }

  // 四个子列表：拦截即收集 URL(读之前先 expect.poll，别在请求前读)
  const subListIntercepts: { url: string; body: unknown; sink: string[] }[] = [
    {
      url: MILESTONE_LIST_URL,
      body: pagedListResponse(
        fixture.milestones ?? [],
        fixture.totals?.milestones,
      ),
      sink: requests.milestones,
    },
    {
      url: TASK_LIST_URL,
      body: pagedListResponse(fixture.tasks ?? [], fixture.totals?.tasks),
      sink: requests.tasks,
    },
    {
      url: RISK_LIST_URL,
      body: pagedListResponse(fixture.risks ?? [], fixture.totals?.risks),
      sink: requests.risks,
    },
    {
      url: PROJECT_MEMBERS_URL,
      body: membersResponse(fixture.members ?? []),
      sink: requests.members,
    },
  ];
  for (const { url, body, sink } of subListIntercepts) {
    await page.route(url, (route) => {
      sink.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    });
  }

  /*
    项目列表(侧载)与用户列表(负责人下拉)。

    ⚠️ **必须 mock**：e2e 的预览服务器把 `/api` 代理到**真后端**
    ⇒ 假 token 拿到 401 ⇒ 全局请求层清登录态并跳登录页。
    （详情页的「任务」页签要里程碑名，独立任务页要项目名。）
  */
  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectListResponse),
    }),
  );
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(userListResponse),
    }),
  );

  await seedAuthState(page);

  return requests;
}

test.describe('项目详情页', () => {
  const DETAIL_PAGE_PATH = '/pm/project/1';

  test('渲染项目的概览信息，子列表仍然懒加载（除了概览里的「进度」）', async ({
    page,
  }) => {
    const requests = await setupProjectDetailPage(page);

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    // 页头：项目名 + 编码 + 状态/优先级字典标签(切到其它 tab 也能认出是哪个项目)
    const head = page.locator('.ant-card-head');
    await expect(head).toContainText('AIPM 核心项目');
    await expect(head).toContainText('AIPM-CORE');
    await expect(head).toContainText('规划中');
    await expect(head).toContainText('高');

    // 概览：详情接口的字段原样呈现，字典字段渲染成中文标签
    const overview = activePanel(page);
    await expect(overview).toContainText('AIPM-CORE');
    await expect(overview).toContainText('规划中');
    await expect(overview).toContainText('公开');
    await expect(overview).toContainText('张三');
    await expect(overview).toContainText('2026-11-01 ~ 2026-12-31');
    await expect(overview).toContainText('财务');
    await expect(overview).toContainText('合规');

    // 五个 tab 都在(评论 tab v1 不做)
    for (const label of ['概览', '里程碑', '任务', '风险', '成员']) {
      await expect(page.getByRole('tab', { name: label })).toBeVisible();
    }
    await expect(page.getByRole('tab', { name: '评论' })).toHaveCount(0);

    // ⚠️ issue #543：「进度」内容并进了「概览」⇒ 任务/里程碑两个 list
    //    **进页面就会拉**（概览是默认页签）⇒ 这两个不再是「零请求」。
    await expect.poll(() => requests.tasks.length).toBeGreaterThan(0);
    await expect.poll(() => requests.milestones.length).toBeGreaterThan(0);
    // ⭐ 且都**限定到当前项目**（单项目口径 ⇒ 不许串味）
    expect(requests.tasks[0]).toContain('project_id=1');
    expect(requests.milestones[0]).toContain('project_id=1');

    // 懒加载：其余子列表仍然一个请求都没有（负向断言留一个缓冲窗口：
    // 上面的文案都渲染完了，风险/成员两个列表仍然一个请求都没有）
    await page.waitForTimeout(500);
    expect(requests.risks).toHaveLength(0);
    expect(requests.members).toHaveLength(0);
  });

  /**
   * **「进度」内容在「概览」页签里**（issue #543）。
   *
   * ⭐ 页签从 8 个变 7 个 ⇒ **没有独立的「进度」页签**了
   * ⇒ ⇒ 进度内容（四个指标 + 口径）**在概览里**。
   */
  test('「进度」内容在「概览」页签里（没有独立的「进度」页签）', async ({
    page,
  }) => {
    await setupProjectDetailPage(page, {
      tasks: [taskRow],
      milestones: [milestoneRow],
    });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    // ⛔ 不再有独立的「进度」页签
    await expect(page.getByRole('tab', { name: '进度' })).toHaveCount(0);

    // 进度内容在**概览面板**里（四个指标 + 口径）
    const overview = activePanel(page);
    await expect(overview.getByTestId('pm-progress-tab')).toBeVisible();
    await expect(overview.getByTestId('pm-progress-kpis')).toBeVisible();
    await expect(overview.getByTestId('pm-progress-caliber')).toBeVisible();
    // 四个指标（#491 的口径文案 ⇒ 一字未改）
    for (const id of [
      'pm-progress-kpi-taskCompletion',
      'pm-progress-kpi-effortCompletion',
      'pm-progress-kpi-milestoneAchievement',
      'pm-progress-kpi-health',
    ]) {
      await expect(overview.getByTestId(id)).toBeVisible();
    }
    // 口径小字（#491 的四行）
    await expect(
      overview.getByTestId('pm-progress-caliber-taskCompletion'),
    ).toContainText('done 任务数 / 该项目任务总数');
  });

  test('里程碑 tab 用后端缓存的 progress 渲染进度条，不在前端重算', async ({
    page,
  }) => {
    const requests = await setupProjectDetailPage(page, {
      milestones: [milestoneRow],
    });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    await page.getByRole('tab', { name: '里程碑' }).click();
    const panel = activePanel(page);

    // 里程碑卡片：名称 + 状态字典标签 + 计划/实际区间
    await expect(panel).toContainText('需求分析完成');
    await expect(panel).toContainText('进行中');
    await expect(panel).toContainText('2026-11-05 ~ 2026-11-20');
    await expect(panel).toContainText('2026-11-06 ~ -');

    // 进度条显示后端缓存的 progress 字段(66%)：里程碑响应里没有任何任务数据，
    // 前端算不出 66 —— 能显示出来就证明读的是后端字段
    await expect(panel.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '66',
    );
    await expect(panel.getByText('66%')).toBeVisible();

    // 子列表请求带 project_id 过滤
    await expect.poll(() => requests.milestones.length).toBeGreaterThan(0);
    expect(requests.milestones[0]).toContain('project_id=1');
  });

  test('子列表跟独立列表页一样翻页 ⇒ 超过 100 条也能翻到,不再截断', async ({
    page,
  }) => {
    /*
      ⚠️ 以前详情页的子列表是「一次拉 100 条 + 截断提示」。
      现在详情页用的是**与独立列表页同一个组件** ⇒ **翻页**
      ⇒ 超过 100 条也能翻到 ⇒ 那个「上限不静默」的提示不再需要。

      ⚠️ **例外：任务 tab 不分页**（issue #562）—— 它是**树形表格**
      ⇒ 分页器只数根节点却渲染整棵树 ⇒ 会数错 ⇒ 不分页。
    */
    // 里程碑:后端一共 250 个（每页 10 条 ⇒ 25 页）
    const requests = await setupProjectDetailPage(page, {
      milestones: truncatedMilestoneRows,
      tasks: [taskRow],
      risks: riskRows,
      totals: { milestones: 250 },
    });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    // 里程碑 tab：**有分页器**，且总数摆出来 ⇒ 能翻到第 25 页
    await page.getByRole('tab', { name: '里程碑' }).click();
    const milestonePanel = activePanel(page);
    await expect(milestonePanel.locator('.ant-pagination')).toBeVisible();
    await expect(milestonePanel).toContainText('总共 250 条');

    // ⚠️ **不再有截断提示**（能翻页就不存在「只加载了一部分」这回事）
    await expect(milestonePanel.locator('.ant-alert')).toHaveCount(0);

    // ⚠️ **任务 tab 不分页**（issue #562）：任务列表是**树形表格**
    //    ⇒ 分页器只数**根节点**却把**整棵树**都渲染出来 ⇒ 会数错
    //    ⇒ ⇒ 任务 tab **没有**分页器（里程碑 / 风险不受影响）
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(activePanel(page).locator('.ant-pagination')).toHaveCount(0);
    // 行照旧渲染（树形表格 ⇒ 任务一条不少）
    // ⚠️ **限定在当前页签里**（antd 的 Tabs 不销毁切走的面板 ⇒ 里程碑那一页签的行还在 DOM 里）
    await expect(
      activePanel(page).locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toContainText('输出需求规格说明书');

    // 风险 tab：同样有分页器
    await page.getByRole('tab', { name: '风险' }).click();
    await expect(activePanel(page).locator('.ant-pagination')).toBeVisible();

    await expect.poll(() => requests.milestones.length).toBeGreaterThan(0);
  });

  test('任务 tab 显示精简表格，请求带 project_id 过滤', async ({ page }) => {
    const requests = await setupProjectDetailPage(page, { tasks: [taskRow] });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    await page.getByRole('tab', { name: '任务' }).click();

    // 精简表格：标题/状态/优先级/负责人/截止日(负责人读 assignee_by 冗余字段)
    const rows = tableRows(page);
    await expect(rows).toHaveCount(1);
    const row = rows.first();
    await expect(row).toContainText('输出需求规格说明书');
    await expect(row).toContainText('进行中');
    await expect(row).toContainText('高');
    await expect(row).toContainText('张三');
    await expect(row).toContainText('2026-11-15');

    // 子列表请求带 project_id 过滤
    await expect.poll(() => requests.tasks.length).toBeGreaterThan(0);
    expect(requests.tasks[0]).toContain('project_id=1');
  });

  test('风险 tab 显示风险等级标签(由 score 本地推导，后端没有 level)', async ({
    page,
  }) => {
    const requests = await setupProjectDetailPage(page, { risks: riskRows });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    await page.getByRole('tab', { name: '风险' }).click();
    const panel = activePanel(page);

    await expect(panel).toContainText('核心开发人员流失');
    await expect(panel).toContainText('需求评审延期');
    await expect(panel).toContainText('已识别');
    await expect(panel).toContainText('缓解中');

    // 等级标签：共享件 riskLevel(score) 推导 —— 16 → SEVERE(严重/红)，
    // 6 → MEDIUM(中/黄)；文案与预设色都对得上才算等级真的按 score 推导了
    const severe = panel.getByText('严重', { exact: true });
    await expect(severe).toBeVisible();
    await expect(severe).toHaveClass(/ant-tag-error/);
    const medium = panel.getByText('中', { exact: true });
    await expect(medium).toBeVisible();
    await expect(medium).toHaveClass(/ant-tag-gold/);

    /*
      分数随行展示(等级的推导依据)。

      ⚠️ **格式与独立风险页一致**：列头就叫「分数」⇒ 单元格里是裸数字
      （以前详情页写的是「16 分」—— 两边格式不一样正是这次要消掉的东西）。
      ⚠️ 按**表头文字**定位列号，不写死「第几列」⇒ 以后加列也不会指错。
    */
    const scoreColumn = await panel
      .locator('.ant-table-thead th')
      .evaluateAll((ths) =>
        ths.findIndex((th) => th.textContent?.trim() === '分数'),
      );
    expect(scoreColumn).toBeGreaterThan(0);
    // ⚠️ 用 `tr.ant-table-row` 挑**数据行**：antd 在 `scroll.x` 时会把表头拆成
    //    独立的表，那张表里有一行「测量列宽」用的 tbody ⇒ 不能按 `.ant-table-tbody` 挑
    const scoreCells = panel
      .locator('.ant-table-tbody tr.ant-table-row')
      .first()
      .locator('td');
    await expect(scoreCells.nth(scoreColumn)).toHaveText('16');
    await expect(
      panel
        .locator('.ant-table-tbody tr.ant-table-row')
        .nth(1)
        .locator('td')
        .nth(scoreColumn),
    ).toHaveText('6');

    // 子列表请求带 project_id 过滤
    await expect.poll(() => requests.risks.length).toBeGreaterThan(0);
    expect(requests.risks[0]).toContain('project_id=1');
  });

  test('成员 tab 调 members 接口渲染成员与角色', async ({ page }) => {
    const requests = await setupProjectDetailPage(page, {
      members: [memberRow],
    });

    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );

    await page.getByRole('tab', { name: '成员' }).click();

    // 成员表格：姓名在 user_info 里(JOIN sys_user 的冗余)，角色是字典标签
    const rows = tableRows(page);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('张三');
    await expect(rows.first()).toContainText('所有者');
    // joined_at 是 ISO 字符串，展示时把 T 换成空格
    await expect(rows.first()).toContainText('2026-11-01 09:00:00');

    // members 是路径参数接口(/pm_project/pm_project/members/{id})，返回数组不是分页信封
    await expect.poll(() => requests.members.length).toBeGreaterThan(0);
    expect(requests.members[0]).toContain(`${PM_PROJECT_PREFIX}/members/1`);
  });
});

test.describe('项目管理列表页', () => {
  test('渲染后端菜单与项目列表,分页参数用 page_no / page_size', async ({
    page,
  }) => {
    const listRequests = await setupProjectPage(page);

    await gotoModulePage(
      page,
      PROJECT_PAGE_PATH,
      page.locator('.ant-menu').getByText('项目列表'),
    );

    // 侧边栏来自后端菜单:PM 目录挂在 /pm 下(不是 /system)
    await expect(page.locator('.ant-menu').getByText('项目管理')).toBeVisible();
    await expect(page.locator('.ant-menu').getByText('项目列表')).toBeVisible();

    // 表格渲染出后端返回的数据
    const rows = tableRows(page);
    await expect(rows).toHaveCount(1);
    const row = rows.first();
    await expect(row).toContainText('AIPM-CORE');
    await expect(row).toContainText('AIPM 核心项目');
    // 字典线上码渲染成中文标签(不是原始的 planning / P1)
    await expect(row).toContainText('规划中');
    await expect(row).toContainText('高');
    // 负责人读 owner_by 冗余字段
    await expect(row).toContainText('张三');
    await expect(row).toContainText('2026-11-01 ~ 2026-12-31');
    // 标签是 JSON 数组字符串,表格里渲染成 Tag 串
    await expect(row).toContainText('财务');
    await expect(row).toContainText('合规');

    // 分页参数用后端约定的 page_no / page_size
    //
    // ⚠️ **第一次请求取 100 条**（共享数据集一次取满；后端 page_size 上限就是 100）
    //    ⇒ 表格的分页是**本地**切片，不再问后端要第 2 页。
    // ⚠️ **解析查询参数**再断言（不是子串匹配）：
    //    `'page_size=1000'.includes('page_size=100')` 是**真** ⇒ 子串匹配是假阳性。
    await expect.poll(() => listRequests.length).toBeGreaterThan(0);
    const firstListUrl = new URL(listRequests[0]);
    expect(firstListUrl.searchParams.get('page_no')).toBe('1');
    expect(firstListUrl.searchParams.get('page_size')).toBe('100');
  });

  test('新增项目提交的是后端的线上码,不是中文标签', async ({ page }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    const listRequests = await setupProjectPage(page);
    void listRequests;

    await page.route(PROJECT_CREATE_URL, (route) => {
      const request = route.request();
      createRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // ⭐ issue #626：新增默认值（规划中 / 低 / 公开）—— 打开就预选好（可改）
    await expect(modalFormItem(page, '状态')).toContainText('规划中');
    await expect(modalFormItem(page, '优先级')).toContainText('低');
    await expect(modalFormItem(page, '可见性')).toContainText('公开');

    await modalFormItem(page, '项目编码').locator('input').fill('E2E-PM-1');
    await modalFormItem(page, '项目名称')
      .locator('input')
      .fill('AIPM 核心项目二期');

    // 负责人:远程搜索下拉,选项来自 listUsers
    await pickInModal(page, '负责人', '李四');

    // 状态/优先级/可见性:字典下拉,提交 dict_value
    await pickInModal(page, '状态', '规划中');
    await pickInModal(page, '优先级', '高');
    await pickInModal(page, '可见性', '公开');

    // 计划起止:一个范围框选「今天 ~ 今天」(issue #626;提交时拆回
    // start_date / due_date 两个 YYYY-MM-DD 字符串)
    await pickTodayRange(page, '计划起止');

    // 标签:标签输入框(issue #607)—— 输入文字按回车 ⇒ 出一个 chip
    // ⚠️ 提交给后端的仍是 **JSON 数组字符串**(形状与改动前完全一致)
    await typeTagsInModal(page, '标签', ['财务', '合规']);

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    expect(createRequests[0].method).toBe('POST');
    expect(createRequests[0].url).toContain(`${PM_PROJECT_PREFIX}/create`);

    // 提交的是线上码(dict_value),不是中文标签
    const body = createRequests[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      code: 'E2E-PM-1',
      name: 'AIPM 核心项目二期',
      owner_id: 2,
      status_code: 'planning',
      priority_code: 'P1',
      visibility_code: 'public',
      tags: '["财务","合规"]',
    });
    // 表单里看到的中文标签没有混进请求体
    expect(JSON.stringify(body)).not.toContain('规划中');
    expect(JSON.stringify(body)).not.toContain('高');
    // 日期提交为 YYYY-MM-DD 字符串(后端 date 协议),不是时间戳
    expect(String(body.start_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.start_date).toBe(body.due_date);
  });

  test('code 不符合正则时表单内报错,请求根本不发', async ({ page }) => {
    const createRequests: unknown[] = [];

    const listRequests = await setupProjectPage(page);
    void listRequests;

    await page.route(PROJECT_CREATE_URL, (route) => {
      createRequests.push(route.request().postDataJSON());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 后端 ModulePmProjectCreateSchema.code 的正则 ^[A-Z0-9_-]{2,32}$
    // (小写 + 空格 + 感叹号,三种非法字符都占了)
    await modalFormItem(page, '项目编码')
      .locator('input')
      .fill('invalid code!');

    // 其余必填项留空也无所谓:任何一项校验失败都不该发请求
    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    // 表单内报错(不是后端 422 之后的 toast)
    await expect(
      page.getByText('项目编码需为 2-32 位大写字母/数字/下划线/连字符'),
    ).toBeVisible();
    // 请求根本没发出去
    expect(createRequests).toHaveLength(0);
  });

  test('编辑提交 owner_id(后端必填),整对象原样回传', async ({ page }) => {
    const updateRequests: { url: string; method: string; body: unknown }[] = [];

    const listRequests = await setupProjectPage(page);
    void listRequests;

    await page.route(PROJECT_UPDATE_URL, (route) => {
      const request = route.request();
      updateRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '编辑' }).first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 回显:负责人是张三(owner_id=1,下拉把 id 显示成姓名)
    await expect(
      modalFormItem(page, '负责人').locator('.ant-select-content'),
    ).toContainText('张三');

    // ⚠️ **issue #607**：标签回填成**一个个 chip**（不再是 JSON 文本）
    await expect(modalFormItem(page, '标签')).toContainText('财务');
    await expect(modalFormItem(page, '标签')).not.toContainText('["财务"');

    // 换成李四(owner_id=2)
    await pickInModal(page, '负责人', '李四');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => updateRequests.length).toBe(1);
    expect(updateRequests[0].method).toBe('PUT');
    expect(updateRequests[0].url).toContain(`${PM_PROJECT_PREFIX}/update/1`);

    // 后端必填的 owner_id 提交的是用户 id;更新是整对象 PUT,其余必填字段都在
    const body = updateRequests[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      code: 'AIPM-CORE',
      name: 'AIPM 核心项目',
      owner_id: 2,
      status_code: 'planning',
      priority_code: 'P1',
      visibility_code: 'public',
      // 日期以 YYYY-MM-DD 字符串原样回传(后端 date 协议)
      start_date: '2026-11-01',
      due_date: '2026-12-31',
      tags: '["财务","合规"]',
    });
  });

  test('点项目名称进详情页(菜单里没有详情项,入口在列表页)', async ({
    page,
  }) => {
    // 列表页与详情页的接口一起装好:点完链接直接落到详情页
    await setupProjectPage(page);
    await setupProjectDetailPage(page);

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    // 项目名称是个链接,指向 /pm/project/:id
    const link = tableRows(page)
      .first()
      .getByRole('link', { name: 'AIPM 核心项目' });
    await expect(link).toBeVisible();
    await link.click();

    // 详情页真的打开了(地址变了 + 详情的内容渲染出来了)
    await expect(page).toHaveURL(/\/pm\/project\/1$/);
    const head = page.locator('.ant-card-head');
    await expect(head).toContainText('AIPM 核心项目');
    await expect(head).toContainText('AIPM-CORE');
  });

  test('编辑时负责人显示名字,不是裸 id', async ({ page }) => {
    await setupProjectPage(page);

    // 用户列表里**没有**项目的负责人(张三):远程搜索只回一页,
    // 负责人不在候选里时编辑框里就只是个裸 id —— 行里的 owner_by 把它补上
    await page.unroute(USER_LIST_URL);
    await page.route(USER_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...userListResponse,
          data: {
            items: [userListResponse.data.items[1]],
            total: 1,
            page_no: 1,
            page_size: 100,
            has_next: false,
          },
        }),
      }),
    );

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '编辑' }).first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 负责人显示的是名字(不是 id 1)
    const owner = modalFormItem(page, '负责人').locator('.ant-select-content');
    await expect(owner).toContainText('张三');
    await expect(owner).not.toContainText('1');
  });

  test('删除的请求体是裸数组(后端收 ids: list[int])', async ({ page }) => {
    const deleteRequests: { url: string; method: string; body: unknown }[] = [];

    const listRequests = await setupProjectPage(page);
    void listRequests;

    await page.route(PROJECT_DELETE_URL, (route) => {
      const request = route.request();
      deleteRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '删除' }).first().click();

    // Popconfirm 的确认按钮用 class 定位(文案随 antd locale 变)
    await page.locator('.ant-popconfirm-buttons .ant-btn-primary').click();

    await expect.poll(() => deleteRequests.length).toBe(1);
    expect(deleteRequests[0].method).toBe('DELETE');
    expect(deleteRequests[0].url).toContain(`${PM_PROJECT_PREFIX}/delete`);
    // 裸数组,不是 { ids: [...] } 的包裹形态
    expect(deleteRequests[0].body).toEqual([1]);
  });
});

/**
 * **详情页的三个页签与独立列表页共用同一份列定义。**
 *
 * ## 为什么要有这条
 *
 * 用户报过的痛点：「项目详情里的任务/里程碑/风险，跟外面的**不一致**，
 * 每次改都要改两个地方」。
 *
 * ⇒ 列定义抽成了共享件（`components/pm/columns/*`），两个页面都用它。
 *
 * ## 这条用例钉的是什么
 *
 * **运行时**对比两个页面的表头 —— 不是把列名写死在测试里：
 * - 共享定义加一列 ⇒ 两边同时变 ⇒ 这条**不用改**照样绿；
 * - 有人又给详情页**手抄**一份列定义 ⇒ 两边对不上 ⇒ 这条红。
 *
 * ⚠️ 两边的列**基本一致**（一列不多一列不少）——
 *    详情页就是**同一个列表组件**，只是多带一个「限定当前项目」的过滤。
 *
 * ⭐ **issue #683 更新**：详情页页签里**隐藏**「所属项目」列（当前就在这个项目下
 * ⇒ 冗余）⇒ ⇒ 断言改成「详情页的列 = 独立页的列 **去掉「所属项目」**」
 * ⇒ 而「两边**完全一样**」是 #683 之前的旧口径（已作废）。
 */
test.describe('详情页与独立列表页的列一致', () => {
  /** 项目详情页的路径（与上面那条用例同一个） */
  const DETAIL_PAGE_PATH = '/pm/project/1';

  /**
   * 当前可见表格的表头文字。
   *
   * ⚠️ 详情页的表格在**活动的 tabpanel** 里；独立列表页**没有 tabpanel**
   *    ⇒ 找不到就退回整页。
   */
  async function columnTitles(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const panel = [...document.querySelectorAll('[role="tabpanel"]')].find(
        (element) => element.getAttribute('aria-hidden') === 'false',
      );
      const scope = panel ?? document;
      const head = scope.querySelector('.ant-table-thead');
      return [...(head?.querySelectorAll('th') ?? [])]
        .map((th) => th.textContent?.trim() ?? '')
        .filter(Boolean);
    });
  }

  test('任务：详情页的列 == 独立任务页的列（**少「所属项目」那一列** · issue #683）', async ({
    page,
  }) => {
    await setupProjectDetailPage(page, {
      tasks: [
        {
          id: 21,
          project_id: 1,
          title: '需求分析',
          status_code: 'in_progress',
          priority_code: 'P1',
          type_code: 'feature',
          assignee_id: 1,
          assignee_by: { id: 1, name: '石锦锋' },
          reporter_by: { id: 1, name: '石锦锋' },
          start_date: '2026-07-01',
          due_date: '2026-07-20',
          estimate_hours: 16,
          actual_hours: 12,
          sort_order: 1,
          created_via_code: 'manual',
        },
      ],
    });

    // 1) 独立任务页的列
    await gotoModulePage(page, '/pm/task', page.locator('.ant-table-thead'));
    const standalone = await columnTitles(page);

    // 2) 详情页「任务」页签的列
    await gotoModulePage(
      page,
      DETAIL_PAGE_PATH,
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-thead')).toBeVisible();
    const detail = await columnTitles(page);

    /*
      ⭐ **issue #683**：详情页页签里**隐藏**「所属项目」列
      （当前就在这个项目下 ⇒ 这一列冗余）⇒ **独立页照旧显示**。

      ⇒ ⇒ 断言改成「详情页的列 = 独立页的列 **去掉「所属项目」**」
      （**不是**「两边完全一样」—— 那是 #683 之前的旧口径）。
    */
    const standaloneWithoutProject = standalone.filter(
      (title) => title !== '所属项目',
    );
    // 独立页**确实有**这一列（否则下面那条断言会空过）
    expect(
      standalone,
      '独立任务页应该保留「所属项目」列（issue #683）',
    ).toContain('所属项目');
    // 一列不多一列不少（只少了「所属项目」）
    expect(detail).toEqual(standaloneWithoutProject);
    // 顺带确认两边都不是空的（别让「都为空」蒙混过关）
    expect(detail.length).toBeGreaterThan(5);
  });
});

/**
 * **详情页「任务」页签的标题**（issue #272）。
 *
 * 任务页签与独立任务页**共用同一个组件**（`TaskWorkspace`）
 * ⇒ 「任务管理」标题也在**表格上方那一行**（ProTable 的 `headerTitle`）
 * ⇒ 与「里程碑」页签（`MilestoneListView` 的 `headerTitle="里程碑管理"`）**同一口径**。
 */test.describe('详情页「任务」页签的标题', () => {
  test('任务页签显示「任务管理」标题', async ({ page }) => {
    await setupProjectDetailPage(page, {
      tasks: [
        {
          id: 21,
          project_id: 1,
          title: '需求分析',
          status_code: 'in_progress',
          priority_code: 'P1',
          type_code: 'feature',
          assignee_id: 1,
          assignee_by: { id: 1, name: '石锦锋' },
          reporter_by: { id: 1, name: '石锦锋' },
          start_date: '2026-07-01',
          due_date: '2026-07-20',
          estimate_hours: 16,
          actual_hours: 12,
          sort_order: 1,
          created_via_code: 'manual',
        },
      ],
    });

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();

    // 标题在**表格上方那一行**（ProTable 工具栏行的左半边）
    const title = activePanel(page).locator(
      '.ant-pro-table-list-toolbar-title',
    );
    await expect(title).toHaveText('任务管理');
  });
});

/**
 * **项目列表的搜索与筛选工具栏**（issue #293）。
 *
 * 搜索与筛选从 ProTable 自带的查询表单收进了表格上方的**一行**工具栏：
 * `[🔍 搜索框] [查询] [筛选]` ⇒ 点「筛选」弹出一列字段的面板。
 *
 * 钉死四件事：
 * 1. 表格上方**只有一行**工具栏（搜索框 + 查询 + 筛选），
 *    ProTable 自带的查询表单（`.ant-pro-query-filter`）**不存在**；
 * 2. 搜索框输入关键词 ⇒ 点「查询」⇒ 表格按关键词过滤；
 *    点搜索框的「×」⇒ **立刻**恢复全部（不只是清空输入框）；
 * 3. 关键词命中「名称**或**编码」（⚠️ 不是「名称**与**编码」）——
 *    这与**卡片视图**是同一口径（`ProjectCardView.matchesKeyword`）；
 * 4. 面板里**四个**字段（状态/优先级/负责人/编码）⇒ 选一个状态 ⇒ 点「确定」
 *    ⇒ 表格按该状态过滤；面板里的「重置」**立即**生效。
 *
 * ⚠️ 筛选语义仍由 `filterProjects` 决定（条件经 ProTable 的 `params` 传进 `request`）
 * ⇒ 这里断言的是**行数与内容**，不是另起一套筛选逻辑。
 */

/** 在筛选面板的某个下拉里选一个候选（面板在 portal 里，用 data-testid 定位字段）。 */
async function pickProjectFilterOption(
  page: Page,
  fieldTestId: string,
  optionText: string,
): Promise<void> {
  // 上一个下拉可能还在关闭动画里（仍 display:block）⇒ 先等它关完
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
  await page
    .locator(`[data-testid="${fieldTestId}"] input[role="combobox"]`)
    .click();
  const escaped = optionText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page
    .locator('.ant-select-dropdown:visible .ant-select-item-option')
    .filter({ hasText: new RegExp(`^\\s*${escaped}\\s*$`) })
    .first()
    .click();
}

test.describe('项目列表的搜索与筛选工具栏', () => {
  /**
   * 三行项目 —— 每一行都故意让「名称命中」与「编码命中」指向**不同的行**：
   * - `部署服务` / `DEPLOY-SVC`：名称里有「部署」，编码里没有；
   * - `核心平台` / `CORE`：编码里有「CORE」，名称里没有；
   * - `文档中心` / `DOCS`：两个都不命中。
   */
  const rows = [
    {
      ...projectRow,
      id: 1,
      name: '部署服务',
      code: 'DEPLOY-SVC',
      status_code: 'planning',
    },
    {
      ...projectRow,
      id: 2,
      name: '核心平台',
      code: 'CORE',
      status_code: 'active',
    },
    {
      ...projectRow,
      id: 3,
      name: '文档中心',
      code: 'DOCS',
      status_code: 'planning',
    },
  ];

  /** 装好项目列表页，并把列表换成上面那三行 */
  async function setupProjectListPage(page: Page): Promise<void> {
    await setupProjectPage(page);

    await page.unroute(PROJECT_LIST_URL);
    await page.route(PROJECT_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...projectListResponse,
          data: {
            ...projectListResponse.data,
            items: rows,
            total: rows.length,
          },
        }),
      }),
    );
  }

  test('表格上方只有一行工具栏：搜索框 + 查询 + 筛选；查询表单不见了', async ({
    page,
  }) => {
    await setupProjectListPage(page);

    await gotoModulePage(
      page,
      PROJECT_PAGE_PATH,
      page.locator('.ant-menu').getByText('项目列表'),
    );

    // 三个控件各**只有一个**（ProTable 自带的查询表单要是还在，
    // 页面上就会有两个搜索框、两个「查询」按钮）
    await expect(page.getByTestId('project-search-input')).toHaveCount(1);
    await expect(page.getByTestId('project-search-button')).toHaveCount(1);
    await expect(page.getByTestId('project-filter-button')).toHaveCount(1);
    await expect(page.getByTestId('project-search-input')).toBeVisible();
    await expect(page.getByTestId('project-search-button')).toBeVisible();
    await expect(page.getByTestId('project-filter-button')).toBeVisible();

    // ⚠️ issue #342：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）
    await expect(page.getByTestId('project-query-button')).toHaveCount(0);

    // ⚠️ 左侧**没有**放大镜图标了（人 2026-12-11 的截图里没有）
    await expect(
      page.getByTestId('project-search-input').locator('.ant-input-prefix'),
    ).toHaveCount(0);

    // ⚠️ ProTable 自带的那一整块查询表单**不存在**
    await expect(page.locator('.ant-pro-query-filter')).toHaveCount(0);

    // 「新增」按钮仍在工具栏右侧（位置与权限判断没变）
    await expect(page.getByRole('button', { name: '新增' })).toBeVisible();
  });

  test('输入关键词点右侧的放大镜按名称过滤；点「×」立刻恢复全部', async ({
    page,
  }) => {
    await setupProjectListPage(page);

    await gotoModulePage(
      page,
      PROJECT_PAGE_PATH,
      page.locator('.ant-menu').getByText('项目列表'),
    );

    await expect(tableRows(page)).toHaveCount(3);

    // ⚠️ `data-testid` 挂在 `Input.Search` 的**根节点**上 ⇒ 要往里找一层
    const input = page.getByTestId('project-search-input').locator('input');
    await input.fill('部署');
    await page.getByTestId('project-search-button').click();

    // 只剩名称命中的那一行
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('部署服务');

    // 点「×」⇒ **立刻**恢复全部（不只是清空输入框）
    // ⚠️ **用 class 定位，不用 aria-label**：antd 的清除按钮的 aria-label
    //    跟着界面语言走（en-US 是「Clear」，本仓的 zh-CN 是「清除」）
    //    ⇒ 写死文案会在 CI（中文界面）上永远等不到那个按钮。
    //    `.ant-input-clear-icon` 是 antd 的稳定类名（没值时它带 `-hidden`）。
    await page.locator('.ant-input-clear-icon').first().click();

    await expect(tableRows(page)).toHaveCount(3);
    await expect(input).toHaveValue('');
  });

  test('关键词命中「编码」也算（名称里没有那个词）', async ({ page }) => {
    await setupProjectListPage(page);

    await gotoModulePage(
      page,
      PROJECT_PAGE_PATH,
      page.locator('.ant-menu').getByText('项目列表'),
    );

    await expect(tableRows(page)).toHaveCount(3);

    // 「CORE」只在**编码**里（名称是「核心平台」）⇒ 命中的是编码那一列
    await page.getByTestId('project-search-input').locator('input').fill('CORE');
    await page.getByTestId('project-search-button').click();

    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('核心平台');
  });

  test('筛选面板四个字段；选状态点「确定」按状态过滤；「重置」立即生效', async ({
    page,
  }) => {
    await setupProjectListPage(page);

    await gotoModulePage(
      page,
      PROJECT_PAGE_PATH,
      page.locator('.ant-menu').getByText('项目列表'),
    );

    await expect(tableRows(page)).toHaveCount(3);

    await page.getByTestId('project-filter-button').click();

    // 四个筛选项都在（**不多不少**）
    for (const field of [
      'project-filter-status',
      'project-filter-priority',
      'project-filter-owner',
      'project-filter-code',
    ]) {
      await expect(page.getByTestId(field)).toBeVisible();
    }

    // 选一个状态 ⇒ 点「确定」⇒ 表格按该状态过滤
    await pickProjectFilterOption(page, 'project-filter-status', '进行中');
    await page.getByTestId('project-filter-apply').click();

    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('核心平台');

    // 「重置」**立即**生效（不用再点「确定」）
    await page.getByTestId('project-filter-button').click();
    await page.getByTestId('project-filter-reset').click();

    await expect(tableRows(page)).toHaveCount(3);
  });
});

/**
 * **项目详情页「成员」页签的添加 / 移除成员**（issue #383）。
 *
 * 钉的是**端到端的请求与表格刷新**：
 * - 添加成员 ⇒ `POST /pm_project/pm_project/member/add`（带 project_id / user_id / role_code）
 *   ⇒ 弹窗关闭 ⇒ **成员表重新拉取**并含新成员；
 * - 移除成员 ⇒ `POST /pm_project/pm_project/member/remove`（带 project_id / user_id）
 *   ⇒ 二次确认后该行**消失** ⇒ 表格刷新。
 *
 * ⚠️ **成员列表是「有状态的」**：add/remove 之后列表要真的变
 *    ⇒ 才能证明前端是**重新拉取**的（而不是本地改数组）。
 */
test.describe('项目详情页 · 成员页签的添加/移除成员（issue #383）', () => {
  /** 装好成员页签：登录态 + 菜单树(含 member:write 权限码) + 详情 + 成员列表 + 两个写接口 */
  async function setupMemberWritePage(
    page: Page,
    initialMembers: unknown[] = [memberRow],
  ) {
    const addRequests: { url: string; method: string; body: unknown }[] = [];
    const removeRequests: { url: string; method: string; body: unknown }[] = [];

    // 成员列表（可变）
    let members: unknown[] = [...initialMembers];

    await setupProjectDetailPage(page, { members: [...initialMembers] });

    /*
      覆盖 members 路由（Playwright：**后注册的先匹配**）
      ⇒ 列表随增删变化 ⇒ 表格刷新看得出来。
    */
    await page.route(PROJECT_MEMBERS_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(membersResponse(members)),
      }),
    );

    await page.route(PROJECT_MEMBER_ADD_URL, (route) => {
      const request = route.request();
      const body = request.postDataJSON() as {
        user_id: number;
        role_code: string;
      };
      addRequests.push({
        url: request.url(),
        method: request.method(),
        body,
      });
      members = [
        ...members,
        {
          id: 42,
          project_id: 1,
          user_id: body.user_id,
          role_code: body.role_code,
          joined_at: '2026-12-16T10:00:00',
          user_info: { id: body.user_id, username: 'lisi', name: '李四' },
        },
      ];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await page.route(PROJECT_MEMBER_REMOVE_URL, (route) => {
      const request = route.request();
      const body = request.postDataJSON() as { user_id: number };
      removeRequests.push({
        url: request.url(),
        method: request.method(),
        body,
      });
      members = members.filter(
        (member) => (member as { user_id: number }).user_id !== body.user_id,
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    return { addRequests, removeRequests };
  }

  test('添加成员：远程搜索选人 → 提交 → 成员表刷新并含新成员', async ({
    page,
  }) => {
    const { addRequests } = await setupMemberWritePage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '成员' }).click();

    // 有 member:write 权限码 ⇒ 「添加成员」按钮在
    await page.getByRole('button', { name: '添加成员' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 角色默认「成员」（五档里的中间那档，提交的是线上码 member）
    await expect(
      modalFormItem(page, '角色').locator('.ant-select-content'),
    ).toContainText('成员');

    // 用户：远程搜索下拉（候选来自 listUsers）
    await pickInModal(page, '用户', '李四');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    // 请求：POST member/add，带 project_id / user_id / role_code
    await expect.poll(() => addRequests.length).toBe(1);
    expect(addRequests[0].method).toBe('POST');
    expect(addRequests[0].url).toContain(
      `${PM_PROJECT_PREFIX}/member/add`,
    );
    expect(addRequests[0].body).toMatchObject({
      project_id: 1,
      user_id: 2,
      role_code: 'member',
    });

    // 弹窗关闭 + 成员表重新拉取（张三 + 李四 两行）
    await expect(page.locator('.ant-modal')).toBeHidden();
    await expect(tableRows(page)).toHaveCount(2);
    await expect(tableRows(page).nth(1)).toContainText('李四');
    // 角色显示**中文标签**，不是线上码
    await expect(tableRows(page).nth(1)).toContainText('成员');
  });

  test('移除成员：二次确认 → 该行消失并刷新', async ({ page }) => {
    // ⭐ issue #593：移除的是**普通成员**（李四）⇒ 负责人（张三）**不可移除**
    const { removeRequests } = await setupMemberWritePage(page, [
      memberRow,
      otherMemberRow,
    ]);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '成员' }).click();

    await expect(tableRows(page)).toHaveCount(2);
    await expect(tableRows(page).nth(1)).toContainText('李四');

    // 点「移除」⇒ 先弹二次确认（**只有李四那一行有**「移除」）
    await page.getByRole('button', { name: '移除' }).first().click();
    await expect(page.locator('.ant-popconfirm')).toBeVisible();

    // 确认（Popconfirm 的主按钮用 class 定位：文案随 antd locale 变）
    await page.locator('.ant-popconfirm-buttons .ant-btn-primary').click();

    // 请求：POST member/remove，带 project_id / user_id
    await expect.poll(() => removeRequests.length).toBe(1);
    expect(removeRequests[0].method).toBe('POST');
    expect(removeRequests[0].url).toContain(
      `${PM_PROJECT_PREFIX}/member/remove`,
    );
    expect(removeRequests[0].body).toEqual({ project_id: 1, user_id: 2 });

    // 该行消失（表格重新拉取 ⇒ 只剩负责人那一行）
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('张三');
  });

  /**
   * ⭐ **issue #593**：**项目负责人不可移除**（谁都删不了）。
   *
   * - 负责人（`project.owner_id` = 张三）那一行**没有**「移除」按钮（不是 disabled）；
   * - 普通成员（李四）那一行**照常**有；
   * - ⛔ 就算当前登录的人**有** `member:write` 权限，**也**删不掉负责人。
   */
  test('⭐ 项目负责人那一行**没有**「移除」按钮（谁都删不了）', async ({
    page,
  }) => {
    await setupMemberWritePage(page, [memberRow, otherMemberRow]);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '成员' }).click();

    await expect(tableRows(page)).toHaveCount(2);

    // 负责人那一行：没有「移除」按钮，只有「负责人」提示
    const ownerRow = tableRows(page).nth(0);
    await expect(ownerRow).toContainText('张三');
    await expect(ownerRow).not.toContainText('移除');
    await expect(ownerRow.getByTestId('member-owner-hint')).toBeVisible();

    // 普通成员那一行：照常有「移除」
    await expect(tableRows(page).nth(1).getByRole('button', { name: '移除' })).toBeVisible();
  });

  test('取消二次确认 ⇒ 不发请求、表格不动', async ({ page }) => {
    const { removeRequests } = await setupMemberWritePage(page, [
      memberRow,
      otherMemberRow,
    ]);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '成员' }).click();

    await page.getByRole('button', { name: '移除' }).first().click();
    await expect(page.locator('.ant-popconfirm')).toBeVisible();

    // 取消（非主按钮）
    await page
      .locator('.ant-popconfirm-buttons .ant-btn:not(.ant-btn-primary)')
      .click();

    await page.waitForTimeout(500);
    expect(removeRequests).toHaveLength(0);
    await expect(tableRows(page)).toHaveCount(2);
    await expect(tableRows(page).first()).toContainText('张三');
  });
});

/* -------------------------------------------------------------------------- */
/* 项目状态推进（issue #436）                                                 */
/* -------------------------------------------------------------------------- */

/**
 * **项目状态推进**（issue #436）。
 *
 * 钉死三件事：
 *
 * 1. **端点断言** —— 提交走的是 **`POST /pm_project/pm_project/transition/{id}`**
 *    （**不是** `/update/{id}`）且 body 里带 `status_code`；
 * 2. **单条提示** —— 后端说「状态未变化」时**只弹一条**（不是红+黄两条），
 *    且**状态没变**；
 * 3. **无权限不渲染** —— 菜单树里没有 `module_pm_project:pm_project:transition`
 *    ⇒ 页面上**没有**「推进状态」入口（**不是 disabled**）。
 *
 * ⚠️ 菜单树里**必须有** transition 那个 type=3 节点 ⇒ 否则入口按设计不渲染
 *    ⇒ 用例必红（见 `pm-project-fixture.ts`）。
 */
test.describe('项目状态推进（issue #436）', () => {
  /**
   * 页面上的 antd message 提示条（`.ant-message-notice`）。
   *
   * ⚠️ **数的是 notice 条数** ⇒ 「只弹一条」就是这里 **1** 条。
   */
  function messageNotices(page: Page) {
    return page.locator('.ant-message-notice');
  }

  test('提交走 transition 端点（不是 update/{id}），body 里带 status_code', async ({
    page,
  }) => {
    const transitionRequests: {
      url: string;
      method: string;
      body: unknown;
    }[] = [];

    await setupProjectPage(page);

    // ⚠️ 拦 transition 端点（**不是** update）
    await page.route(PROJECT_TRANSITION_URL, (route) => {
      const request = route.request();
      transitionRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    // 操作列里的「推进状态」入口
    await page.getByRole('button', { name: '推进状态' }).first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 目标状态：字典驱动，选一个**不是当前状态**的
    await pickInModal(page, '目标状态', '进行中');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => transitionRequests.length).toBe(1);
    const request = transitionRequests[0];

    // ⚠️ **端点**：POST .../transition/{id}（**不是** .../update/{id}）
    expect(request.method).toBe('POST');
    expect(request.url).toContain(`${PM_PROJECT_PREFIX}/transition/1`);
    expect(request.url).not.toContain('/update/');

    // body 带**线上码**的 status_code（不是中文标签）
    const body = request.body as Record<string, unknown>;
    expect(body).toMatchObject({ status_code: 'active' });
    expect(JSON.stringify(body)).not.toContain('进行中');
  });

  test('后端说「状态未变化」⇒ 只弹一条提示，且状态没变', async ({ page }) => {
    await setupProjectPage(page);

    // 后端回「状态未变化」（HTTP 500 + 业务信封 ⇒ 走 BizError 分支）
    await page.route(PROJECT_TRANSITION_URL, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          code: -1,
          msg: '状态未变化',
          data: null,
          status_code: 500,
          success: false,
        }),
      }),
    );

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    await page.getByRole('button', { name: '推进状态' }).first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();
    await pickInModal(page, '目标状态', '进行中');
    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    // ⚠️ **只弹一条**（全局错误处理已被 `skipErrorHandler` 关掉 ⇒ 不多一条）
    await expect(messageNotices(page)).toHaveCount(1);
    await expect(messageNotices(page).first()).toContainText('状态未变化');

    // ⚠️ **状态没变**（还是「规划中」）⇒ 失败没有当成成功
    await expect(tableRows(page).first()).toContainText('规划中');

    // ⚠️ 失败 ⇒ 弹窗**不关闭**
    await expect(page.locator('.ant-modal')).toBeVisible();
  });

  test('没有 transition 权限 ⇒ 「推进状态」入口**不渲染**（不是 disabled）', async ({
    page,
  }) => {
    await setupProjectPage(page);

    // ⚠️ Playwright：**后注册的路由先匹配** ⇒ 用「没有 transition 权限」的
    //    菜单树覆盖 current/info（其余权限照旧）。
    await page.route(CURRENT_INFO_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(pmCurrentUserResponseWithoutTransition()),
      }),
    );

    await gotoModulePage(page, PROJECT_PAGE_PATH, tableRows(page).first());

    // 列表视图：入口**整个不渲染**
    await expect(
      page.getByRole('button', { name: '推进状态' }),
      '没 transition 权限却出现了「推进状态」入口',
    ).toHaveCount(0);

    // 卡片视图：同一套权限门控 ⇒ 也没有
    await page.goto(`${PROJECT_PAGE_PATH}?view=card`);
    await waitForApp(page);
    await expect(
      page.getByRole('button', { name: '推进状态' }),
      '卡片视图里没 transition 权限却出现了「推进状态」入口',
    ).toHaveCount(0);
  });
});
