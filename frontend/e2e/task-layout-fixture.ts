/**
 * **任务页布局守卫的受控页面夹具**（issue #306）。
 *
 * ⚠️ 单独一个模块（不是 `.spec.ts`）—— spec 之间共用夹具时，
 *    放 `.spec.ts` 里会把它的用例**注册两遍**。
 */
import type { Page } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { buildCurrentUserResponse, seedAuthState } from './helpers';

export const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
export const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
export const PROJECT_DETAIL_URL = `**/api/v1${PM_PROJECT_PREFIX}/detail/**`;
export const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
export const RISK_LIST_URL = `**/api/v1${PM_RISK_PREFIX}/list**`;
export const USER_LIST_URL = '**/api/v1/system/user/list**';

/** 一条任务（形状对齐后端的 TaskOut）。 */
function taskRow(id: number, title: string): Record<string, unknown> {
  return {
    id,
    project_id: 1,
    milestone_id: null,
    parent_id: null,
    title,
    description: '需求评审通过后交付',
    type_code: 'feature',
    status_code: 'todo',
    priority_code: 'P1',
    estimate_hours: 3,
    actual_hours: null,
    assignee_id: 1,
    reporter_id: 2,
    reviewers: null,
    labels: null,
    start_date: null,
    due_date: null,
    actual_start_date: null,
    actual_end_date: null,
    sort_order: 0,
    created_via_code: 'manual',
    blocked_reason: null,
    assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
    reporter_by: { id: 2, name: '李四', username: 'lisi' },
    created_time: '2026-11-01 09:00:00',
    updated_time: '2026-11-04 09:00:00',
  };
}

/**
 * **11 条任务**（issue #306 截图里是「第 1-10 条 / 总共 11 条」）
 * ⇒ 表格体**必须自己滚**（唯一的那条滚动条就是它）。
 *
 * ⚠️ **第一条的标题特别长**（issue #331 改过）：页面去掉底部模板页脚后
 *    **页面高了 74px** ⇒ 表格体也跟着高 74px ⇒ 每页那 10 行**正好填满**
 *    （490 = 490）⇒ 表格体不滚了 ⇒ 「整页只有一条滚动条（表格体那条）」那条
 *    守卫就**测不到东西**了（它断言的是「表格体在滚、且只有它在滚」）。
 *    ⇒ 给第一条一个**长标题**（在 220px 宽的列里折成好几行）⇒ 表格体**一定溢出**
 *    ⇒ 守卫照旧有效。
 */
const LONG_TITLE =
  '任务 1：这是一个特别长的任务标题，用来把这一行在 220px 宽的列里折成好几行，' +
  '好让表格体一定溢出、那条「只有一条滚动条」的守卫测得到东西';

export const taskListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: Array.from({ length: 11 }, (_, index) =>
      taskRow(index + 1, index === 0 ? LONG_TITLE : `任务 ${index + 1}`),
    ),
    total: 11,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

const emptyDictResponse = {
  code: 0,
  msg: '查询成功',
  data: [],
  status_code: 200,
  success: true,
};

/** 空列表（形状对齐后端的分页返回）—— 风险页签要的是这个，不是空数组。 */
const emptyListResponse = {
  code: 0,
  msg: '查询成功',
  data: { items: [], total: 0, page_no: 1, page_size: 10 },
  status_code: 200,
  success: true,
};

export const projectRow = {
  id: 1,
  code: 'AIPM-CORE',
  name: 'AIPM 核心项目',
  description: 'v1 交付',
  owner_id: 1,
  template_id: null,
  status_code: 'planning',
  priority_code: 'P1',
  start_date: '2026-11-01',
  due_date: '2026-12-31',
  visibility_code: 'public',
  tags: '["财务","合规"]',
  extra_fields: null,
  owner_by: { id: 1, name: '张三', username: 'zhangsan' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-01 09:00:00',
};

/** 菜单树：项目 + 任务（两个入口都要能进）。 */
const menus = [
  {
    title: '项目列表',
    routePath: 'project',
    permission: 'module_pm_project:pm_project:query',
  },
  {
    title: '任务管理',
    routePath: 'task',
    permission: 'module_pm_project:pm_task:query',
  },
];

/** 装好受控页面（接口全拦 ⇒ 不打真实后端）。 */
export async function setupTaskPage(page: Page): Promise<void> {
  await page.route('**/api/v1/system/user/current/info', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        buildCurrentUserResponse(menus, { routePath: '/pm', title: '项目管理' }),
      ),
    }),
  );

  await page.route(TASK_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskListResponse),
    }),
  );

  await page.route(PROJECT_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: projectRow,
        status_code: 200,
        success: true,
      }),
    }),
  );

  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [projectRow],
          total: 1,
          page_no: 1,
          page_size: 100,
          has_next: false,
        },
        status_code: 200,
        success: true,
      }),
    }),
  );

  await page.route(MILESTONE_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyDictResponse),
    }),
  );

  // 风险页签也要能开（详情页的三个页签之一 ⇒ issue #336 的「三视图一致」要测它）
  await page.route(RISK_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyListResponse),
    }),
  );

  await page.route('**/api/v1/system/dict/data/info/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyDictResponse),
    }),
  );

  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [{ id: 1, name: '张三', username: 'zhangsan' }],
          total: 1,
          page_no: 1,
          page_size: 100,
          has_next: false,
        },
        status_code: 200,
        success: true,
      }),
    }),
  );

  await seedAuthState(page);
}
