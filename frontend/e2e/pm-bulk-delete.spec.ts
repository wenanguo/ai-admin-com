import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  setupModulePage,
  tableRows,
} from './helpers';

/**
 * **批量删除**（issue #472）的前端闭环，接口全部拦截。
 *
 * 覆盖验收标准里的那几条：
 * - 四个列表都有多选（表头勾选框 + 行勾选框）；
 * - 勾选后出现「批量删除」按钮（未勾选时不出现）；
 * - 二次确认的**文案里带数量**；
 * - 删除成功 ⇒ 列表刷新 + **勾选状态清空**；
 * - 删除失败 ⇒ **不刷新列表** + **勾选状态保留**；
 * - 没有 `:delete` 权限 ⇒ 按钮**不渲染**；
 * - **删完最后一页的最后一条 ⇒ 回到上一页**（不停在空页上）；
 * - ⚠️ 删除请求的**请求体是裸数组**（后端批量删除端点要的就是这个形状）。
 */

const MILESTONE_PAGE_PATH = '/pm/milestone';
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const MILESTONE_DELETE_URL = `**/api/v1${PM_MILESTONE_PREFIX}/delete**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const dictDataUrl = (dictType: string) =>
  `**/api/v1/system/dict/data/info/${dictType}**`;

/** 任务页（本地切片的那一型） */
const TASK_PAGE_PATH = '/pm/task';
const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const TASK_DELETE_URL = `**/api/v1${PM_TASK_PREFIX}/delete**`;
const USER_LIST_URL = '**/api/v1/system/user/list**';

/** 里程碑菜单（type=2）+ 按钮权限节点（type=3） */
function milestoneMenu(withDelete = true) {
  return {
    title: '里程碑管理',
    routePath: 'milestone',
    permission: 'module_pm_project:pm_milestone:query',
    buttons: [
      { title: '新增里程碑', permission: 'module_pm_project:pm_milestone:create' },
      { title: '编辑里程碑', permission: 'module_pm_project:pm_milestone:update' },
      ...(withDelete
        ? [
            {
              title: '删除里程碑',
              permission: 'module_pm_project:pm_milestone:delete',
            },
          ]
        : []),
    ],
  };
}

/** 任务菜单（type=2）+ 按钮权限节点（type=3） */
const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
  buttons: [
    { title: '新增任务', permission: 'module_pm_project:pm_task:create' },
    { title: '编辑任务', permission: 'module_pm_project:pm_task:update' },
    { title: '删除任务', permission: 'module_pm_project:pm_task:delete' },
  ],
};

/** 写操作成功后的信封（提示文案由请求层统一弹，这里只让 promise 落地） */
const okResponse = {
  code: 0,
  msg: '操作成功',
  data: null,
  status_code: 200,
  success: true,
};

/** 业务错误（后端抛 CustomException 时的形态） */
const errorResponse = {
  code: -1,
  msg: '删除失败',
  data: null,
  status_code: 500,
  success: false,
};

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

const milestoneStatusDictResponse = dictDataResponse([
  { dict_label: '未开始', dict_value: 'upcoming', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
]);

function milestoneRow(id: number, name: string) {
  return {
    id,
    project_id: 1,
    name,
    description: null,
    start_date: '2026-11-05',
    due_date: '2026-11-20',
    actual_start_date: null,
    actual_end_date: null,
    status_code: 'in_progress',
    deliverables: null,
    sort_order: id,
    health_score: 80,
    progress: 50,
    project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
    created_time: '2026-11-01 09:00:00',
    updated_time: '2026-11-10 09:00:00',
  };
}

/** 里程碑列表（固定两行） */
const milestoneListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [milestoneRow(11, '需求分析完成'), milestoneRow(12, '联调准备')],
    total: 2,
    page_no: 1,
    page_size: 10,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 项目下拉的候选（里程碑表单用） */
const projectListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      {
        id: 1,
        code: 'AIPM-CORE',
        name: 'AIPM 核心项目',
        status_code: 'planning',
        priority_code: 'P1',
        start_date: '2026-11-01',
        due_date: '2026-12-31',
        owner_id: 1,
        owner_by: { id: 1, name: '张三', username: 'zhangsan' },
        tags: null,
      },
    ],
    total: 1,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/**
 * 装好里程碑页。
 *
 * @param withDelete 菜单里挂不挂「删除里程碑」这个权限节点
 * @param deleteStatus 删除接口的 HTTP 状态码（500 ⇒ 业务失败）
 * @param deleteBodies 收集删除请求的**请求体**（断言「裸数组」用）
 */
async function setupMilestonePage(
  page: Page,
  options: {
    withDelete?: boolean;
    deleteStatus?: number;
    deleteBodies?: unknown[];
  } = {},
): Promise<{ listRequests: string[] }> {
  const {
    withDelete = true,
    deleteStatus = 200,
    deleteBodies = [],
  } = options;

  const listRequests: string[] = [];

  await setupModulePage(page, {
    menus: [milestoneMenu(withDelete)],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: MILESTONE_LIST_URL,
    listBody: milestoneListResponse,
  });

  // setupModulePage 装的是固定响应 ⇒ 这里再装一次，把请求 URL 收集起来
  await page.unroute(MILESTONE_LIST_URL);
  await page.route(MILESTONE_LIST_URL, (route) => {
    listRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(milestoneListResponse),
    });
  });

  await page.route(MILESTONE_DELETE_URL, async (route) => {
    const raw = route.request().postData();
    deleteBodies.push(raw ? JSON.parse(raw) : null);
    await route.fulfill({
      status: deleteStatus,
      contentType: 'application/json',
      body: JSON.stringify(deleteStatus === 200 ? okResponse : errorResponse),
    });
  });

  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectListResponse),
    }),
  );

  await page.route(dictDataUrl('module_pm_milestone_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(milestoneStatusDictResponse),
    }),
  );

  return { listRequests };
}

/** 勾选表头的「全选」勾选框（勾上 ⇒ 本页的行全选） */
async function selectAllRows(page: Page): Promise<void> {
  await page.locator('.ant-table-thead .ant-checkbox-input').first().click();
}

/** 二次确认弹层（Popconfirm） */
function popconfirm(page: Page) {
  return page.locator('.ant-popconfirm:visible');
}

/** 点二次确认里的「删除」（⚠️ antd v6 会给两个汉字的按钮插空格 ⇒ 用正则） */
async function confirmBatchDelete(page: Page): Promise<void> {
  const pop = popconfirm(page);
  await expect(pop).toBeVisible();
  await pop.locator('button', { hasText: /删\s*除/ }).click();
}

test.describe('批量删除（issue #472）', () => {
  test('勾选后出现「批量删除」；未勾选时不出现', async ({ page }) => {
    await setupMilestonePage(page);

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    // 没勾选 ⇒ 「批量删除」按钮**不出现**
    await expect(page.getByRole('button', { name: '批量删除' })).toHaveCount(0);

    // 有勾选框（表头 + 行）
    await expect(page.locator('.ant-table-thead .ant-checkbox-input')).toHaveCount(
      1,
    );
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row .ant-checkbox-input'),
    ).toHaveCount(2);

    await selectAllRows(page);

    // 勾选后 ⇒ 按钮出现
    await expect(page.getByRole('button', { name: '批量删除' })).toBeVisible();
  });

  test('二次确认的文案里带数量；确认后删的是**裸数组**', async ({ page }) => {
    const deleteBodies: unknown[] = [];
    await setupMilestonePage(page, { deleteBodies });

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    await selectAllRows(page);
    await page.getByRole('button', { name: '批量删除' }).click();

    // 文案带数量
    await expect(popconfirm(page)).toContainText('确认删除选中的 2 条里程碑');
    await expect(popconfirm(page)).toContainText(
      '选中的 2 条里程碑删除后不可恢复',
    );

    await confirmBatchDelete(page);

    await expect.poll(() => deleteBodies.length).toBe(1);
    // ⚠️ 请求体是**裸数组**（不是 `{ ids }`）
    expect(deleteBodies[0]).toEqual([11, 12]);
  });

  test('删除成功 ⇒ 列表刷新 + 勾选状态清空', async ({ page }) => {
    const { listRequests } = await setupMilestonePage(page);

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    await expect.poll(() => listRequests.length).toBeGreaterThan(0);
    const listCallsBefore = listRequests.length;

    await selectAllRows(page);
    await page.getByRole('button', { name: '批量删除' }).click();
    await confirmBatchDelete(page);

    // 列表刷新了（又向后端要了一次）
    await expect.poll(() => listRequests.length).toBeGreaterThan(listCallsBefore);
    // 勾选清空 ⇒ 按钮又不见了
    await expect(page.getByRole('button', { name: '批量删除' })).toHaveCount(0);
  });

  test('删除失败 ⇒ 不刷新列表 + 勾选状态保留', async ({ page }) => {
    const { listRequests } = await setupMilestonePage(page, {
      deleteStatus: 500,
    });

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    await expect.poll(() => listRequests.length).toBeGreaterThan(0);
    const listCallsBefore = listRequests.length;

    await selectAllRows(page);
    await page.getByRole('button', { name: '批量删除' }).click();
    await confirmBatchDelete(page);

    // ⛔ 不刷新（列表请求数不变）
    await page.waitForTimeout(1000);
    expect(listRequests.length).toBe(listCallsBefore);
    // ✅ 勾选保留 ⇒ 按钮还在
    await expect(page.getByRole('button', { name: '批量删除' })).toBeVisible();
  });

  test('没有 `:delete` 权限 ⇒ 「批量删除」按钮不渲染', async ({ page }) => {
    await setupMilestonePage(page, { withDelete: false });

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    await selectAllRows(page);

    await expect(page.getByRole('button', { name: '批量删除' })).toHaveCount(0);
  });

  test('删完最后一页的最后一条 ⇒ 回到上一页（不停在空页上）', async ({ page }) => {
    const listRequests: string[] = [];
    const deleteBodies: unknown[] = [];

    // 造一个「第 2 页只有 1 条、共 11 条」的列表
    const page1 = Array.from({ length: 10 }, (_, index) =>
      milestoneRow(index + 1, `里程碑 ${index + 1}`),
    );
    const page2 = [milestoneRow(11, '最后一页的唯一一条')];

    await setupModulePage(page, {
      menus: [milestoneMenu()],
      parent: { routePath: '/pm', title: '项目管理' },
      listUrl: MILESTONE_LIST_URL,
      listBody: milestoneListResponse,
    });
    await page.unroute(MILESTONE_LIST_URL);
    await page.route(MILESTONE_LIST_URL, (route) => {
      const url = route.request().url();
      listRequests.push(url);
      const pageNo = Number(
        new URL(url).searchParams.get('page_no') ?? '1',
      );
      const items = pageNo === 2 ? page2 : page1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '查询成功',
          data: {
            items,
            total: 11,
            page_no: pageNo,
            page_size: 10,
            has_next: pageNo === 1,
          },
          status_code: 200,
          success: true,
        }),
      });
    });
    await page.route(MILESTONE_DELETE_URL, async (route) => {
      const raw = route.request().postData();
      deleteBodies.push(raw ? JSON.parse(raw) : null);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });
    await page.route(PROJECT_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(projectListResponse),
      }),
    );
    await page.route(dictDataUrl('module_pm_milestone_status'), (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(milestoneStatusDictResponse),
      }),
    );

    await gotoModulePage(
      page,
      MILESTONE_PAGE_PATH,
      page.locator('.ant-menu').getByText('里程碑管理'),
    );

    // 翻到第 2 页
    await page.locator('.ant-pagination-item-2').click();
    await expect
      .poll(() =>
        listRequests.some((url) => url.includes('page_no=2')),
      )
      .toBe(true);
    await expect(tableRows(page)).toHaveCount(1);

    // 勾选那一页的唯一一条 ⇒ 删掉
    await page
      .locator('.ant-table-tbody tr.ant-table-row .ant-checkbox-input')
      .first()
      .click();
    await page.getByRole('button', { name: '批量删除' }).click();
    await confirmBatchDelete(page);

    await expect.poll(() => deleteBodies.length).toBe(1);
    expect(deleteBodies[0]).toEqual([11]);

    // ⚠️ 分页回到**上一页**（page_no=1），不停在空页上
    await expect
      .poll(() =>
        listRequests.filter((url) => url.includes('page_no=1')).length,
      )
      .toBeGreaterThan(1);
  });
});

/**
 * 任务页（**本地切片**的那一型）—— 批量删除的请求体同样是裸数组。
 */
test.describe('任务列表的批量删除（issue #472）', () => {
  test('勾选 ⇒ 批量删除 ⇒ 请求体是裸数组 + 列表重新取数', async ({ page }) => {
    const deleteBodies: unknown[] = [];
    const taskListRequests: string[] = [];

    const taskRow = {
      id: 21,
      title: '部署服务',
      status_code: 'doing',
      type_code: 'dev',
      priority_code: 'P1',
      project_id: 1,
      milestone_id: null,
      assignee_by: null,
      reporter_by: null,
      created_time: '2026-11-01 09:00:00',
      updated_time: '2026-11-10 09:00:00',
    };

    await setupModulePage(page, {
      menus: [taskMenu],
      parent: { routePath: '/pm', title: '项目管理' },
      listUrl: TASK_LIST_URL,
      listBody: {
        code: 0,
        msg: '查询成功',
        data: { items: [taskRow], total: 1, page_no: 1, page_size: 100 },
        status_code: 200,
        success: true,
      },
    });
    await page.unroute(TASK_LIST_URL);
    await page.route(TASK_LIST_URL, (route) => {
      taskListRequests.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '查询成功',
          data: { items: [taskRow], total: 1, page_no: 1, page_size: 100 },
          status_code: 200,
          success: true,
        }),
      });
    });
    await page.route(TASK_DELETE_URL, async (route) => {
      const raw = route.request().postData();
      deleteBodies.push(raw ? JSON.parse(raw) : null);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });
    await page.route(PROJECT_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(projectListResponse),
      }),
    );
    await page.route(MILESTONE_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '查询成功',
          data: { items: [], total: 0 },
          status_code: 200,
          success: true,
        }),
      }),
    );
    await page.route(USER_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '查询成功',
          data: { items: [], total: 0 },
          status_code: 200,
          success: true,
        }),
      }),
    );
    for (const dictType of [
      'module_pm_task_status',
      'module_pm_task_type',
      'module_pm_priority',
      'module_pm_task_created_via',
    ]) {
      await page.route(dictDataUrl(dictType), (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(dictDataResponse([])),
        }),
      );
    }

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await expect(tableRows(page)).toHaveCount(1);

    await selectAllRows(page);
    await page.getByRole('button', { name: '批量删除' }).click();
    await expect(popconfirm(page)).toContainText('确认删除选中的 1 条任务');
    await confirmBatchDelete(page);

    await expect.poll(() => deleteBodies.length).toBe(1);
    expect(deleteBodies[0]).toEqual([21]);
    // 本地切片 ⇒ 重新取全量
    await expect
      .poll(() => taskListRequests.length)
      .toBeGreaterThan(1);
  });
});
