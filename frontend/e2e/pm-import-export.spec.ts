import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  type ModuleMenu,
  gotoModulePage,
  setupModulePage,
} from './helpers';

/**
 * **导入导出**（issue #434）—— 任务 / 里程碑 / 项目 / 风险四个模块。
 *
 * 三个动作都有断言，**拦接口验请求**（不真的下载再解析 xlsx）：
 * 1. **导出** ⇒ `POST <prefix>/export`，**query 上带着当前的筛选条件**
 *    （后端 export 是 POST 不是 GET ⇒ 筛选条件只能走 query）；
 * 2. **导入** ⇒ `POST <prefix>/import` 是 multipart/form-data 且带着那个 `.xlsx`，
 *    成功后**显示后端返回的导入结果**；
 * 3. **下载模板** ⇒ `POST <prefix>/download/template`。
 *
 * 另外钉死**权限门控**：没有 `<模块>:export` 权限 ⇒ 「导出 Excel」按钮
 * **整个不渲染**（不是 disabled）。
 */

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 一个最小的成功信封 */
function ok<T>(data: T, msg = 'ok') {
  return {
    code: 0,
    msg,
    data,
    status_code: 200,
    success: true,
  };
}

/** 一个最小的分页结果 */
function listResult<T>(items: T[]) {
  return ok({
    items,
    total: items.length,
    page_no: 1,
    page_size: 10,
    has_next: false,
  });
}

/** 任务行（形状对齐 TaskOut） */
const taskRow = {
  id: 21,
  project_id: 1,
  milestone_id: 11,
  title: '输出需求规格说明书',
  type_code: 'feature',
  status_code: 'in_progress',
  priority_code: 'P1',
  estimate_hours: 8,
  actual_hours: 4,
  assignee_id: 1,
  reporter_id: 1,
  start_date: '2026-11-06',
  due_date: '2026-11-15',
  sort_order: 0,
  created_via_code: 'manual',
};

/** 里程碑行 */
const milestoneRow = {
  id: 11,
  project_id: 1,
  name: '需求分析完成',
  status_code: 'in_progress',
  start_date: '2026-11-01',
  due_date: '2026-11-20',
  sort_order: 1,
};

/** 项目行 */
const projectRow = {
  id: 1,
  code: 'AIPM',
  name: 'AIPM 核心项目',
  status_code: 'active',
  priority_code: 'P1',
  owner_id: 1,
  start_date: '2026-10-01',
  due_date: '2026-12-31',
  visibility_code: 'private',
};

/** 风险行 */
const riskRow = {
  id: 31,
  project_id: 1,
  title: '第三方接口联调延期',
  category_code: 'technical',
  probability: 3,
  impact: 4,
  score: 12,
  status_code: 'open',
  owner_id: 1,
};

/**
 * 装一个「PM 模块」的受控页面。
 *
 * ⚠️ **字典 / 项目 / 用户这些侧载接口也要拦** —— 不拦的话请求会打到真的
 *    preview 服务（8010）⇒ 页面里到处是失败提示 ⇒ 断言不稳定。
 */
async function setupPmPage(
  page: Page,
  options: {
    menus: ModuleMenu[];
    listUrl: string;
    listBody: unknown;
  },
): Promise<void> {
  await setupModulePage(page, {
    menus: options.menus,
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: options.listUrl,
    listBody: options.listBody,
  });

  // 字典选项（状态/类型/优先级…）
  await page.route('**/api/v1/system/dict/data/info/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(ok([])),
    }),
  );

  // 用户列表（负责人/报告人的远程搜索候选）
  await page.route('**/api/v1/system/user/list**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(listResult([])),
    }),
  );

  // 项目列表（里程碑/风险/任务页都要侧载项目名）
  await page.route(`**/api/v1${PM_PROJECT_PREFIX}/list**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(listResult([projectRow])),
    }),
  );

  // 里程碑列表（任务页要侧载里程碑名）
  await page.route(`**/api/v1${PM_MILESTONE_PREFIX}/list**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(listResult([milestoneRow])),
    }),
  );
}

/** 三个按钮权限（导出 / 导入 / 下载模板） */
function importExportButtons(modulePrefix: string) {
  return [
    { title: '导出', permission: `${modulePrefix}:export` },
    { title: '导入', permission: `${modulePrefix}:import` },
    { title: '下载模板', permission: `${modulePrefix}:download` },
  ];
}

const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
  buttons: importExportButtons('module_pm_project:pm_task'),
};

const milestoneMenu = {
  title: '里程碑管理',
  routePath: 'milestone',
  permission: 'module_pm_project:pm_milestone:query',
  buttons: importExportButtons('module_pm_project:pm_milestone'),
};

const projectMenu = {
  title: '项目管理',
  routePath: 'project',
  permission: 'module_pm_project:pm_project:query',
  buttons: importExportButtons('module_pm_project:pm_project'),
};

const riskMenu = {
  title: '风险登记册',
  routePath: 'risk',
  permission: 'module_pm_risk:pm_risk:query',
  buttons: importExportButtons('module_pm_risk:pm_risk'),
};

test.describe('导出（四个模块）', () => {
  test('任务：点「导出 Excel」⇒ POST /export，query 上带着当前的筛选条件', async ({
    page,
  }) => {
    const exportRequests: { url: string; method: string }[] = [];

    await setupPmPage(page, {
      menus: [taskMenu],
      listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
      listBody: listResult([taskRow]),
    });

    await page.route(`**/api/v1${PM_TASK_PREFIX}/export**`, (route) => {
      const request = route.request();
      exportRequests.push({ url: request.url(), method: request.method() });
      return route.fulfill({
        status: 200,
        contentType: XLSX_CONTENT_TYPE,
        headers: {
          'content-disposition': 'attachment; filename=module_pm_task.xlsx',
        },
        body: 'xlsx-bytes',
      });
    });

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 先用关键词筛一下 ⇒ 导出必须**带着这个条件**
    await page.getByTestId('task-search-input').locator('input').fill('输出');
    await page.getByTestId('task-search-button').click();
    await expect(page.locator('.ant-table-tbody tr.ant-table-row')).toHaveCount(1);

    // 点「导出 Excel」⇒ 浏览器下载一个文件
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('task-export-button').click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('module_pm_task.xlsx');

    await expect.poll(() => exportRequests.length).toBe(1);
    expect(exportRequests[0].method).toBe('POST');
    const url = new URL(exportRequests[0].url);
    expect(url.pathname).toContain(`${PM_TASK_PREFIX}/export`);
    // ⭐ 筛选条件在 **query** 上（导出是 POST，不是 GET）
    expect(url.searchParams.get('title')).toBe('输出');
  });

  test('里程碑 / 项目 / 风险：各自的导出端点', async ({ page }) => {
    const seen: string[] = [];

    const capture = (prefix: string) => {
      void page.route(`**/api/v1${prefix}/export**`, (route) => {
        seen.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
        return route.fulfill({
          status: 200,
          contentType: XLSX_CONTENT_TYPE,
          headers: {
            'content-disposition': `attachment; filename=module_pm_x.xlsx`,
          },
          body: 'xlsx-bytes',
        });
      });
    };

    await setupPmPage(page, {
      menus: [milestoneMenu, projectMenu, riskMenu],
      listUrl: `**/api/v1${PM_MILESTONE_PREFIX}/list**`,
      listBody: listResult([milestoneRow]),
    });
    await page.route(`**/api/v1${PM_RISK_PREFIX}/list**`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(listResult([riskRow])),
      }),
    );
    await capture(PM_MILESTONE_PREFIX);
    await capture(PM_PROJECT_PREFIX);
    await capture(PM_RISK_PREFIX);

    // 里程碑
    await gotoModulePage(page, '/pm/milestone', page.getByText('里程碑管理'));
    await page.getByTestId('milestone-export-button').click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toContain(`POST /api/v1${PM_MILESTONE_PREFIX}/export`);

    // 项目（列表视图 ⇒ ?view=list）
    await gotoModulePage(page, '/pm/project?view=list', page.getByText('项目管理'));
    await page.getByTestId('project-export-button').click();
    await expect.poll(() => seen.length).toBe(2);
    expect(seen[1]).toContain(`POST /api/v1${PM_PROJECT_PREFIX}/export`);

    // 风险
    await gotoModulePage(page, '/pm/risk', page.getByText('风险登记册'));
    await page.getByTestId('risk-export-button').click();
    await expect.poll(() => seen.length).toBe(3);
    expect(seen[2]).toContain(`POST /api/v1${PM_RISK_PREFIX}/export`);
  });

  test('没有导出权限 ⇒ 「导出 Excel」按钮**整个不渲染**', async ({ page }) => {
    await setupPmPage(page, {
      // 菜单里**不挂**导出那个按钮节点 ⇒ 前端收不到这个权限码
      menus: [
        {
          ...taskMenu,
          buttons: importExportButtons('module_pm_project:pm_task').filter(
            (button) => !button.permission.endsWith(':export'),
          ),
        },
      ],
      listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
      listBody: listResult([taskRow]),
    });

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect(page.getByTestId('task-export-button')).toHaveCount(0);
    // 导入权限还在 ⇒ 导入按钮在
    await expect(page.getByTestId('task-import-button')).toHaveCount(1);
  });
});

test.describe('导入与模板下载（任务模块）', () => {
  test('导入：选一个 .xlsx ⇒ POST /import 是 multipart，且显示后端返回的结果', async ({
    page,
  }) => {
    const importRequests: {
      url: string;
      method: string;
      contentType: string;
      body: string;
    }[] = [];

    await setupPmPage(page, {
      menus: [taskMenu],
      listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
      listBody: listResult([taskRow]),
    });

    await page.route(`**/api/v1${PM_TASK_PREFIX}/import**`, (route) => {
      const request = route.request();
      importRequests.push({
        url: request.url(),
        method: request.method(),
        contentType: request.headers()['content-type'] ?? '',
        body: request.postData() ?? '',
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(ok('成功导入 2 条，失败 1 条', '导入任务成功')),
      });
    });

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await page.getByTestId('task-import-button').click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 选一个 .xlsx 文件
    await page
      .locator('.ant-modal input[type="file"]')
      .setInputFiles({
        name: 'tasks.xlsx',
        mimeType: XLSX_CONTENT_TYPE,
        buffer: Buffer.from('xlsx-bytes'),
      });

    await page.locator('.ant-modal-footer .ant-btn-primary').click();

    await expect.poll(() => importRequests.length).toBe(1);
    expect(importRequests[0].method).toBe('POST');
    expect(new URL(importRequests[0].url).pathname).toContain(
      `${PM_TASK_PREFIX}/import`,
    );
    // ⭐ multipart/form-data（浏览器自己带 boundary）
    expect(importRequests[0].contentType).toContain('multipart/form-data');
    expect(importRequests[0].body).toContain('tasks.xlsx');

    // ⭐ 后端返回的导入结果**原样显示**
    await expect(page.getByTestId('import-excel-result')).toContainText(
      '成功导入 2 条，失败 1 条',
    );
  });

  test('下载模板 ⇒ POST /download/template', async ({ page }) => {
    const templateRequests: { url: string; method: string }[] = [];

    await setupPmPage(page, {
      menus: [taskMenu],
      listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
      listBody: listResult([taskRow]),
    });

    await page.route(`**/api/v1${PM_TASK_PREFIX}/download/template**`, (route) => {
      const request = route.request();
      templateRequests.push({ url: request.url(), method: request.method() });
      return route.fulfill({
        status: 200,
        contentType: XLSX_CONTENT_TYPE,
        headers: {
          'content-disposition':
            "attachment; filename*=UTF-8''%E4%BB%BB%E5%8A%A1%E5%AF%BC%E5%85%A5%E6%A8%A1%E6%9D%BF.xlsx",
        },
        body: 'xlsx-bytes',
      });
    });

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await page.getByTestId('task-import-button').click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('import-template-button').click();
    const download = await downloadPromise;

    // 后端给的文件名（URL 编码的 中文名 ⇒ 解码后是「任务导入模板.xlsx」）
    expect(download.suggestedFilename()).toBe('任务导入模板.xlsx');

    await expect.poll(() => templateRequests.length).toBe(1);
    expect(templateRequests[0].method).toBe('POST');
    expect(new URL(templateRequests[0].url).pathname).toContain(
      `${PM_TASK_PREFIX}/download/template`,
    );
  });

  test('没有下载权限 ⇒ 弹窗里**没有**「下载模板」按钮', async ({ page }) => {
    await setupPmPage(page, {
      menus: [
        {
          ...taskMenu,
          buttons: importExportButtons('module_pm_project:pm_task').filter(
            (button) => !button.permission.endsWith(':download'),
          ),
        },
      ],
      listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
      listBody: listResult([taskRow]),
    });

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await page.getByTestId('task-import-button').click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    await expect(page.getByTestId('import-template-button')).toHaveCount(0);
  });
});
