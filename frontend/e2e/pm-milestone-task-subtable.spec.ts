import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_COMMENT_PREFIX,
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage, tableRows } from './helpers';

/**
 * **里程碑行展开 ⇒ 任务子表（只读）** 的端到端（issue #602）。
 *
 * 人 2026-12-24 原话：「在现在的里程碑里面放入当前里程碑相关的任务
 * （里程碑界面不支持任务的新增和修改，只能查看详情）」
 *
 * 覆盖 issue 的验收标准里**浏览器里才算数**的那几条：
 *
 * 1. 里程碑行**可展开**（默认收起）⇒ 展开后显示**该里程碑**的任务子表
 *    （请求带 `milestone_id`）；
 * 2. 子表**只读**：**没有**新增 / 编辑 / 删除任务的入口，**只有「详情」**；
 * 3. 点「详情」⇒ 打开**现有的任务详情抽屉**（只读查看）。
 */

const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const COMMENT_LIST_URL = `**/api/v1${PM_COMMENT_PREFIX}/list**`;
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';
const USER_LIST_URL = '**/api/v1/system/user/list**';

/** 一条里程碑 */
const MILESTONE_ROW = {
  id: 11,
  project_id: 1,
  name: '需求分析完成',
  description: '输出需求规格说明书',
  start_date: '2026-11-05',
  due_date: '2026-11-20',
  status_code: 'in_progress',
  sort_order: 1,
  progress: 66,
  project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
};

/** 里程碑 11 下的那条任务 */
const TASK_ROW = {
  id: 7,
  project_id: 1,
  milestone_id: 11,
  title: '写接口文档',
  status_code: 'doing',
  assignee_by: { id: 3, name: '张三', username: 'zhangsan' },
  estimate_hours: 8,
  actual_hours: 3,
  due_date: '2026-12-05',
  labels: '["财务"]',
};

/** 装好里程碑页（里程碑列表 + 任务列表 + 评论列表 + 字典全拦）。 */
async function setupMilestonePage(page: Page): Promise<string[]> {
  const listRequests = await setupModulePage(page, {
    menus: [
      {
        title: '里程碑管理',
        routePath: 'milestone',
        permission: 'module_pm_project:pm_milestone:query',
        // ⭐ 子表里的「详情」按钮按**任务的查询权限**门控
        //   （与任务列表的详情入口同一个码）⇒ 得给它一个按钮节点
        buttons: [
          {
            title: '任务详情',
            permission: 'module_pm_project:pm_task:query',
          },
        ],
      },
    ],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: MILESTONE_LIST_URL,
    listBody: {
      code: 0,
      msg: '查询成功',
      data: {
        items: [MILESTONE_ROW],
        total: 1,
        page_no: 1,
        page_size: 10,
      },
    },
  });

  // 字典（状态标签 / 任务状态标签都要）
  await page.route(DICT_DATA_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: [
          {
            dict_value: 'in_progress',
            dict_label: '进行中',
            list_class: 'primary',
          },
          { dict_value: 'doing', dict_label: '进行中', list_class: 'primary' },
        ],
      }),
    }),
  );

  // 项目列表（「所属项目」下拉的候选）
  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [
            { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
          ],
          total: 1,
        },
      }),
    }),
  );

  // 人员（任务的负责人下拉 / 评论的 @ 候选人）
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [{ id: 3, username: 'zhangsan', name: '张三' }],
          total: 1,
        },
      }),
    }),
  );

  // 任务列表（子表的数据）—— 按 milestone_id 过滤
  await page.route(TASK_LIST_URL, (route) => {
    const url = new URL(route.request().url());
    const milestoneId = Number(url.searchParams.get('milestone_id'));
    const items = milestoneId === MILESTONE_ROW.id ? [TASK_ROW] : [];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: { items, total: items.length, page_no: 1, page_size: 100 },
      }),
    });
  });

  // 评论列表（任务详情抽屉里的评论区 · #584）
  await page.route(COMMENT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: { items: [], total: 0, page_no: 1, page_size: 100 },
      }),
    }),
  );

  return listRequests;
}

test.describe('里程碑行展开 ⇒ 任务子表（issue #602）', () => {
  test('展开里程碑 ⇒ 显示该里程碑的任务（只读 · 只有「详情」）', async ({
    page,
  }) => {
    await setupMilestonePage(page);

    await gotoModulePage(
      page,
      '/pm/milestone',
      page.getByText('需求分析完成'),
    );
    await expect(tableRows(page)).toHaveCount(1);

    // ⭐ **默认收起** ⇒ 看不到子表
    await expect(page.getByTestId('milestone-task-table-11')).toHaveCount(0);

    // 点展开箭头
    await page.locator('.ant-table-row-expand-icon').first().click();

    // 子表出来了 ⇒ 里面有那条任务
    const sub = page.getByTestId('milestone-task-table-11');
    await expect(sub).toBeVisible();
    await expect(sub).toContainText('写接口文档');
    await expect(sub).toContainText('#7');

    // ⛔ **只读**：没有新增 / 编辑 / 删除任务的入口
    await expect(sub).not.toContainText('新增');
    await expect(sub).not.toContainText('编辑');
    await expect(sub).not.toContainText('删除');
    // ⇒ 只有一个「详情」
    await expect(sub.getByTestId('milestone-task-detail-7')).toBeVisible();
  });

  test('点子表的「详情」⇒ 打开任务详情抽屉（只读查看）', async ({
    page,
  }) => {
    await setupMilestonePage(page);

    await gotoModulePage(
      page,
      '/pm/milestone',
      page.getByText('需求分析完成'),
    );
    await expect(tableRows(page)).toHaveCount(1);

    await page.locator('.ant-table-row-expand-icon').first().click();
    const sub = page.getByTestId('milestone-task-table-11');
    await expect(sub).toBeVisible();

    await sub.getByTestId('milestone-task-detail-7').click();

    // ⇒ 打开现有的任务详情抽屉（只读 · 含评论）
    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('写接口文档');
  });
});
