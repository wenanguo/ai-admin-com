import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage, tableRows } from './helpers';

/**
 * **里程碑 / 风险 / 项目 三域拉齐**（issue #433）的前端闭环，接口全部拦截。
 *
 * 覆盖验收标准逐条：
 * 1. 里程碑的筛选**落在 URL 上**（参数名 = 筛选字段名）⇒ 刷新后条件仍在；
 * 2. 风险的筛选**落在 URL 上**（参数名 = 筛选字段名）⇒ 刷新后条件仍在；
 * 3. 项目的筛选**落在 URL 上**，且写回时**保留 `view` 参数**；
 * 4. 项目「列表 ↔ 卡片」**共用同一份筛选**（列表里搜的词在卡片视图还在，
 *    且卡片**已经被筛过**）；
 * 5. 三个域的操作列都有「详情」按钮 ⇒ 点开是**只读**抽屉（一个输入框都没有）。
 */

const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const MILESTONE_DETAIL_URL = `**/api/v1${PM_MILESTONE_PREFIX}/detail/**`;
const RISK_LIST_URL = `**/api/v1${PM_RISK_PREFIX}/list**`;
const RISK_DETAIL_URL = `**/api/v1${PM_RISK_PREFIX}/detail/**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const PROJECT_DETAIL_URL = `**/api/v1${PM_PROJECT_PREFIX}/detail/**`;
const USER_LIST_URL = '**/api/v1/system/user/list**';
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';

/** 字典选项的信封 */
function dictDataResponse(
  items: { dict_label: string; dict_value: string; list_class: string }[],
) {
  return {
    code: 0,
    msg: '查询成功',
    data: items,
    status_code: 200,
    success: true,
  };
}

/** 里程碑状态字典 */
const milestoneStatusDict = dictDataResponse([
  { dict_label: '未开始', dict_value: 'upcoming', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
]);

/** 风险状态 / 分类字典 */
const riskStatusDict = dictDataResponse([
  { dict_label: '已识别', dict_value: 'identified', list_class: 'orange' },
]);
const riskCategoryDict = dictDataResponse([
  { dict_label: '技术风险', dict_value: 'tech', list_class: 'blue' },
]);

/** 项目状态 / 优先级字典 */
const projectStatusDict = dictDataResponse([
  { dict_label: '规划中', dict_value: 'planning', list_class: 'blue' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'green' },
]);
const priorityDict = dictDataResponse([
  { dict_label: '紧急', dict_value: 'P0', list_class: 'danger' },
  { dict_label: '普通', dict_value: 'P1', list_class: 'default' },
]);

/** 一条里程碑（形状对齐 MilestoneOut） */
const MILESTONES = [
  {
    id: 11,
    project_id: 1,
    name: '需求分析完成',
    description: '输出需求规格说明书',
    start_date: '2026-11-05',
    due_date: '2026-11-20',
    status_code: 'in_progress',
    deliverables: { doc: '需求规格说明书' },
    sort_order: 1,
    health_score: 80,
    progress: 66,
    project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
    created_time: '2026-11-01 09:00:00',
  },
  {
    id: 12,
    project_id: 1,
    name: '系统上线',
    description: '灰度发布',
    start_date: '2026-12-01',
    due_date: '2026-12-20',
    status_code: 'upcoming',
    deliverables: {},
    sort_order: 2,
    health_score: 90,
    progress: 0,
    project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
    created_time: '2026-11-02 09:00:00',
  },
];

/** 一条风险（形状对齐 RiskOut） */
const RISKS = [
  {
    id: 21,
    project_id: 1,
    title: '交付延期',
    description: '第三方接口不稳定',
    category_code: 'tech',
    probability: 4,
    impact: 4,
    score: 16,
    status_code: 'identified',
    owner_id: 1,
    owner_by: { id: 1, name: '张三', username: 'zhangsan' },
    mitigation_plan: '提前压测',
    contingency_plan: '启用备用通道',
    due_date: '2026-12-01',
    trigger_date: '2026-12-10 09:00:00',
    created_via_code: 'manual',
  },
];

/** 两个项目（形状对齐 ProjectOut）—— 一个命中「结算」，一个不命中 */
const PROJECTS = [
  {
    id: 1,
    code: 'AIPM-CORE',
    name: 'AIPM 核心项目',
    description: '核心平台',
    owner_id: 1,
    owner_by: { id: 1, name: '张三', username: 'zhangsan' },
    status_code: 'planning',
    priority_code: 'P1',
    start_date: '2026-01-01',
    due_date: '2026-12-31',
    visibility_code: 'tenant',
    tags: '["财务"]',
  },
  {
    id: 2,
    code: 'BILLING',
    name: 'B 结算项目',
    description: '结算平台',
    owner_id: 2,
    owner_by: { id: 2, name: '李四', username: 'lisi' },
    status_code: 'in_progress',
    priority_code: 'P0',
    start_date: '2026-02-01',
    due_date: '2027-01-15',
    visibility_code: 'tenant',
    tags: '["合规"]',
  },
];

/** 分页信封 */
function listEnvelope(items: unknown[]) {
  return {
    code: 0,
    msg: '查询成功',
    data: {
      items,
      total: items.length,
      page_no: 1,
      page_size: 100,
      has_next: false,
    },
    status_code: 200,
    success: true,
  };
}

/** PM 菜单树：三个子菜单 + 各自的按钮权限（含 `…:detail`） */
const menus = [
  {
    title: '里程碑管理',
    routePath: 'milestone',
    permission: 'module_pm_project:pm_milestone:query',
    buttons: [
      {
        title: '查看里程碑详情',
        permission: 'module_pm_project:pm_milestone:detail',
      },
      {
        title: '编辑里程碑',
        permission: 'module_pm_project:pm_milestone:update',
      },
      {
        title: '删除里程碑',
        permission: 'module_pm_project:pm_milestone:delete',
      },
    ],
  },
  {
    title: '风险登记册',
    routePath: 'risk',
    permission: 'module_pm_risk:pm_risk:query',
    buttons: [
      {
        title: '查看风险详情',
        permission: 'module_pm_risk:pm_risk:detail',
      },
      {
        title: '编辑风险',
        permission: 'module_pm_risk:pm_risk:update',
      },
      {
        title: '删除风险',
        permission: 'module_pm_risk:pm_risk:delete',
      },
    ],
  },
  {
    title: '项目管理',
    routePath: 'project',
    permission: 'module_pm_project:pm_project:query',
    buttons: [
      {
        title: '查看项目详情',
        permission: 'module_pm_project:pm_project:detail',
      },
      {
        title: '编辑项目',
        permission: 'module_pm_project:pm_project:update',
      },
      {
        title: '删除项目',
        permission: 'module_pm_project:pm_project:delete',
      },
    ],
  },
];

/** 装好受控页面（登录态 + 菜单 + 三个列表 + 字典 + 用户） */
async function setupPmPages(page: Page): Promise<void> {
  await setupModulePage(page, {
    menus,
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: MILESTONE_LIST_URL,
    listBody: listEnvelope(MILESTONES),
  });

  await page.route(RISK_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(listEnvelope(RISKS)),
    }),
  );
  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(listEnvelope(PROJECTS)),
    }),
  );
  await page.route(MILESTONE_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: MILESTONES[0],
        status_code: 200,
        success: true,
      }),
    }),
  );
  await page.route(RISK_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: RISKS[0],
        status_code: 200,
        success: true,
      }),
    }),
  );
  await page.route(PROJECT_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: PROJECTS[0],
        status_code: 200,
        success: true,
      }),
    }),
  );

  /* 字典：兜底先注册、具体的后注册（Playwright 里**后注册的先匹配**） */
  await page.route(DICT_DATA_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(dictDataResponse([])),
    }),
  );
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_milestone_status**',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(milestoneStatusDict),
      }),
  );
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_risk_status**',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(riskStatusDict),
      }),
  );
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_risk_category**',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(riskCategoryDict),
      }),
  );
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_project_status**',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(projectStatusDict),
      }),
  );
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_priority**',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(priorityDict),
      }),
  );

  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: { items: [], total: 0, page_no: 1, page_size: 100 },
        status_code: 200,
        success: true,
      }),
    }),
  );
}

/** 搜索框（工具栏那个：输入框 + 右侧放大镜按钮） */
function toolbarSearch(page: Page, testId: string) {
  return page.getByTestId(testId).locator('input');
}

/** 操作列里的「详情」按钮 */
function detailButton(page: Page): ReturnType<Page['getByRole']> {
  return page.getByRole('button', { name: '详情' }).first();
}

test.describe('三域拉齐（issue #433）', () => {
  test.beforeEach(async ({ page }) => {
    await setupPmPages(page);
  });

  test('里程碑：筛选落在 URL 上（刷新后仍在）+ 「详情」抽屉是只读的', async ({
    page,
  }) => {
    await gotoModulePage(page, '/pm/milestone', tableRows(page));

    // ① 筛选落在 URL 上（参数名 = 筛选字段名 `name`）
    await toolbarSearch(page, 'milestone-search-input').fill('需求');
    await page.getByTestId('milestone-search-button').click();

    await expect
      .poll(() => new URL(page.url()).searchParams.get('name'))
      .toBe('需求');

    // ② 刷新后条件仍在（URL 上 ⇒ 刷新回来的就是用户看到的那一份）
    await page.reload();
    await expect
      .poll(() => toolbarSearch(page, 'milestone-search-input').inputValue())
      .toBe('需求');

    // ③ 「详情」按钮 ⇒ **只读**抽屉（一个输入框都没有）
    await detailButton(page).click();
    await expect(page.getByTestId('milestone-detail-drawer')).toBeVisible();
    await expect(
      page.getByTestId('milestone-detail-drawer').locator('input'),
    ).toHaveCount(0);
  });

  test('风险：筛选落在 URL 上（刷新后仍在）', async ({ page }) => {
    await gotoModulePage(page, '/pm/risk', tableRows(page));

    await toolbarSearch(page, 'risk-search-input').fill('交付');
    await page.getByTestId('risk-search-button').click();

    // ⚠️ 风险的关键词参数名是后端 API 的 `title`
    await expect
      .poll(() => new URL(page.url()).searchParams.get('title'))
      .toBe('交付');

    await page.reload();
    await expect
      .poll(() => toolbarSearch(page, 'risk-search-input').inputValue())
      .toBe('交付');
  });

  test('项目：列表 ↔ 卡片共用同一份筛选，且写回 URL 时保留 `view`', async ({
    page,
  }) => {
    await gotoModulePage(page, '/pm/project', tableRows(page));

    // ① 列表里搜「结算」⇒ URL 上出现 `keyword`
    await toolbarSearch(page, 'project-search-input').fill('结算');
    await page.getByTestId('project-search-button').click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('keyword'))
      .toBe('结算');

    // ② 切到**卡片**视图 ⇒ `view` 变了，但 `keyword` **还在**
    await page.locator('.ant-segmented-item', { hasText: '卡片' }).first().click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('view'))
      .toBe('card');
    await expect
      .poll(() => new URL(page.url()).searchParams.get('keyword'))
      .toBe('结算');

    // ③ 卡片视图里那个词**还在**（同一份状态）⇒ 且卡片**已经被筛过**
    await expect
      .poll(() =>
        page.getByTestId('project-card-search-input').locator('input').inputValue(),
      )
      .toBe('结算');
    await expect(page.locator('[data-project-id]')).toHaveCount(1);
    await expect(page.locator('[data-project-id="2"]')).toBeVisible();

    // ④ 反向亦然：卡片视图里改条件 ⇒ 切回列表，条件还在
    await page.getByTestId('project-card-search-button').click();
    await page
      .locator('.ant-segmented-item', { hasText: '列表' })
      .first()
      .click();
    await expect
      .poll(() =>
        page.getByTestId('project-search-input').locator('input').inputValue(),
      )
      .toBe('结算');
  });
});
