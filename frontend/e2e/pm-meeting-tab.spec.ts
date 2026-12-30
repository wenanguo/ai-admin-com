import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { PM_MEETING_PREFIX } from '../src/services/api/pm/paths';
import {
  buildCurrentUserResponse,
  gotoModulePage,
  mockPmProgressLists,
  modalFormItem,
  pickInModal,
  seedAuthState,
} from './helpers';

/**
 * **「会议记录」页签**的端到端（issue #471）。
 *
 * 覆盖 issue 的验收标准里**浏览器里才算数**的那几条：
 *
 * 1. 项目详情页多一个「会议记录」页签，**只看当前项目**（请求带 `project_id=1`）；
 * 2. 列表**按会议时间倒序**（请求带 `order_by`）；
 * 3. 能新增（弹窗、字段照后端 schema）⇒ 新增后列表刷新；
 * 4. ⛔ **`attendees` 发出去的是对象** `{"user_ids": [...]}`（发数组后端 422）
 *    —— 与 #470 的 `mentions` 同一个坑；
 * 5. 能删除（**二次确认**的文案照 `components/CrudTable/deleteConfirmText.ts`）；
 * 6. 没有 `…:create` 权限 ⇒ **「新增」按钮整个不渲染**（不是 disabled）。
 */

const MEETING_LIST_URL = `**/api/v1${PM_MEETING_PREFIX}/list**`;
const MEETING_CREATE_URL = `**/api/v1${PM_MEETING_PREFIX}/create**`;
const MEETING_DELETE_URL = `**/api/v1${PM_MEETING_PREFIX}/delete**`;
const ME_STATS_URL = '**/api/v1/pm_project/pm/me/stats**';
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';
const USER_LIST_URL = '**/api/v1/system/user/list**';
const PROJECT_DETAIL_URL = '**/api/v1/pm_project/pm_project/detail/**';

/** 会议状态字典（线上码是提交给后端的东西） */
const MEETING_STATUS_DICT = [
  { dict_value: 'planned', dict_label: '待召开', list_class: 'info' },
  { dict_value: 'done', dict_label: '已结束', list_class: 'success' },
];

/** 两条会议记录（形状对齐后端 `ModulePmMeetingOutSchema`） */
const MEETING_ROWS = [
  {
    id: 1,
    project_id: 1,
    title: '需求评审会',
    content: '确认了三个需求点',
    duration_minutes: 60,
    meeting_time: '2026-12-20 10:00:00',
    attendees: { user_ids: [1], user_names: { '1': '张三' } },
    status_code: 'planned',
    created_time: '2026-12-20 09:00:00',
    updated_time: '2026-12-20 09:00:00',
  },
  {
    id: 2,
    project_id: 1,
    title: '周会',
    content: null,
    duration_minutes: 30,
    meeting_time: '2026-12-21 09:00:00',
    attendees: null,
    status_code: 'done',
    created_time: '2026-12-21 09:00:00',
    updated_time: '2026-12-21 09:00:00',
  },
];

/** 装好项目详情页（会议记录相关的接口全拦 ⇒ 不打真实后端）。 */
async function setupMeetingPage(
  page: Page,
  options: { withCreatePermission?: boolean } = {},
): Promise<{ listRequests: string[]; createBodies: unknown[] }> {
  const listRequests: string[] = [];
  const createBodies: unknown[] = [];

  const buttons = [
    {
      title: '新增会议记录',
      permission: 'module_pm_meeting:pm_meeting:create',
    },
    {
      title: '编辑会议记录',
      permission: 'module_pm_meeting:pm_meeting:update',
    },
    {
      title: '删除会议记录',
      permission: 'module_pm_meeting:pm_meeting:delete',
    },
  ].filter(
    (button) =>
      options.withCreatePermission !== false ||
      button.permission !== 'module_pm_meeting:pm_meeting:create',
  );

  await page.route('**/api/v1/system/user/current/info', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        buildCurrentUserResponse(
          [
            {
              title: '项目列表',
              routePath: 'project',
              permission: 'module_pm_project:pm_project:query',
            },
            {
              title: '会议记录',
              routePath: 'meeting',
              permission: 'module_pm_meeting:pm_meeting:query',
              buttons,
            },
          ],
          { routePath: '/pm', title: '项目管理' },
        ),
      ),
    }),
  );

  await page.route(PROJECT_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          id: 1,
          code: 'AIPM-CORE',
          name: 'AIPM 核心项目',
          status_code: 'planning',
        },
        status_code: 200,
        success: true,
      }),
    }),
  );

  await page.route(MEETING_LIST_URL, (route) => {
    listRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: MEETING_ROWS,
          total: MEETING_ROWS.length,
          page_no: 1,
          page_size: 10,
        },
        status_code: 200,
        success: true,
      }),
    });
  });

  await page.route(MEETING_CREATE_URL, (route) => {
    createBodies.push(route.request().postDataJSON());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '创建会议记录成功',
        data: MEETING_ROWS[0],
        status_code: 200,
        success: true,
      }),
    });
  });

  await page.route(MEETING_DELETE_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '删除会议记录成功',
        data: null,
        status_code: 200,
        success: true,
      }),
    }),
  );

  // 字典：按 URL 里的字典类型分别回（会议状态 / 项目状态）
  await page.route(DICT_DATA_URL, (route) => {
    const url = route.request().url();
    const isMeetingStatus = url.includes('module_pm_meeting_status');
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: isMeetingStatus ? MEETING_STATUS_DICT : [],
        status_code: 200,
        success: true,
      }),
    });
  });

  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [
            { id: 1, username: 'zhangsan', name: '张三' },
            { id: 2, username: 'lisi', name: '李四' },
          ],
          total: 2,
          page_no: 1,
          page_size: 100,
        },
        status_code: 200,
        success: true,
      }),
    }),
  );

  await page.route(ME_STATS_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: { active_tasks: 0, week_done: 0, ai_used: 0 },
        status_code: 200,
        success: true,
      }),
    }),
  );

  // ⚠️ issue #543：「进度」内容并进了「概览」页签 ⇒ 进详情页就会拉任务/里程碑列表
  // ⇒ ⇒ 不打桩 ⇒ 401 ⇒ 全局跳登录页 ⇒ 断言全落空。
  await mockPmProgressLists(page);

  await seedAuthState(page);

  return { listRequests, createBodies };
}

/** 打开项目详情页并切到「会议记录」页签 */
async function gotoMeetingTab(page: Page): Promise<void> {
  await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
  await page.getByRole('tab', { name: '会议记录' }).click();
}

test.describe('项目详情页的「会议记录」页签（issue #471）', () => {
  test('列表是**当前项目**的会议记录，且按会议时间倒序', async ({ page }) => {
    const { listRequests } = await setupMeetingPage(page);

    await gotoMeetingTab(page);

    const rows = page.locator('.ant-table-tbody tr.ant-table-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('需求评审会');
    await expect(rows.first()).toContainText('张三');
    await expect(rows.first()).toContainText('待召开');

    await expect.poll(() => listRequests.length).toBeGreaterThan(0);
    const last = listRequests[listRequests.length - 1];
    expect(last, '列表请求没带 project_id ⇒ 会显示全部项目的会议记录').toContain(
      'project_id=1',
    );
    expect(last, '列表请求没带 order_by ⇒ 行序不是「按会议时间倒序」').toContain(
      'order_by=',
    );
  });

  test('能新增会议记录，且 ⛔ attendees 发出去的是**对象**', async ({ page }) => {
    const { createBodies } = await setupMeetingPage(page);

    await gotoMeetingTab(page);

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 会议名称
    await modalFormItem(page, '会议名称').locator('input').fill('冲刺会');
    // 状态（字典下拉）
    await pickInModal(page, '状态', '待召开');
    // 参会人（⭐ issue #675：**标签式自由输入** ⇒ 手打名字 + 回车成 chip）
    await modalFormItem(page, '参会人').locator('input').fill('张三');
    await page.keyboard.press('Enter');

    // ⚠️ 提交按钮是 footer 里的那个**主按钮**（文案随 locale 变 ⇒ 不按文案找）
    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createBodies.length).toBe(1);
    const body = createBodies[0] as {
      project_id?: number;
      title?: string;
      attendees?: unknown;
    };

    expect(body.title).toBe('冲刺会');
    expect(body.project_id, '新增的会议记录没挂在当前项目上').toBe(1);
    // ⛔ **对象**（发数组后端 422）
    expect(Array.isArray(body.attendees)).toBe(false);
    // ⭐ issue #675：新形状是 `{"names": [...]}`（自由文本标签）
    expect(body.attendees).toEqual({ names: ['张三'] });
  });

  test('能删除（二次确认的文案照共用的 deleteConfirmText）', async ({ page }) => {
    await setupMeetingPage(page);
    await gotoMeetingTab(page);

    await page
      .locator('.ant-table-tbody tr.ant-table-row')
      .first()
      .getByRole('button', { name: '删除' })
      .click();

    const popconfirm = page.locator('.ant-popconfirm');
    await expect(popconfirm).toContainText('确认删除该会议记录?');
    await expect(popconfirm).toContainText('「需求评审会」删除后不可恢复。');

    await popconfirm
      .locator('button')
      .filter({ hasText: /^删\s*除$/ })
      .click();

    await expect(popconfirm).toBeHidden();
  });

  test('⛔ 没有 `…:create` 权限 ⇒「新增」按钮**整个不渲染**（不是 disabled）', async ({
    page,
  }) => {
    await setupMeetingPage(page, { withCreatePermission: false });
    await gotoMeetingTab(page);

    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toBeVisible();

    await expect(
      page.getByRole('button', { name: '新增' }),
      '没 create 权限却出现了「新增」按钮',
    ).toHaveCount(0);
  });
});
