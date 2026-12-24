import { expect, type Page, test } from '@playwright/test';
import { gotoModulePage, mockPmWorkbenchLists, seedAuthState } from './helpers';
import { CURRENT_INFO_URL, pmCurrentUserResponse } from './pm-project-fixture';

/**
 * **通知中心 + 我的统计**的端到端用例（issue #435）。
 *
 * 两个端点都**拦接口喂 mock** ⇒ 断言前端真的把返回的条目与数字渲染出来了：
 * - `GET /pm_project/pm/notify/feed` ⇒ 铃铛上的未读数 + 面板里的条目 + 跳转；
 * - `GET /pm_project/pm/me/stats` ⇒ 「我的统计」三张卡上的数字。
 *
 * ⚠️ **mock 的形状照后端测试来**（不自己编一套）：
 * - `D:/project/AiAdmin/backend/tests/plugin/module_pm_project/notify/test_feed.py`
 *   ⇒ `data = {items, unread_count, page, page_size}`
 * - `.../notify/test_read_all.py` ⇒ `data = {read_count, ts}`
 * - `.../me_stats/test_stats.py` ⇒ `data = {active_tasks, week_done, ai_used}`
 *
 * ⚠️ **feed 的 mock 会按 `read_ids` 算 unread**（跟后端一样：
 *    `unread = item.id not in read_ids`）⇒ 这样「已读状态存本地」这条
 *    才真的被验到（刷新页面后未读数仍是 0）。
 */

const NOTIFY_FEED_URL = '**/api/v1/pm_project/pm/notify/feed**';
const NOTIFY_READ_ALL_URL = '**/api/v1/pm_project/pm/notify/read-all**';
const ME_STATS_URL = '**/api/v1/pm_project/pm/me/stats**';
const PROJECT_DETAIL_URL = '**/api/v1/pm_project/pm_project/detail/**';
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';

/** 两条通知（形状对齐后端 NotifyItemSchema） */
const NOTIFY_ITEMS = [
  {
    id: 'task-12-1734000000',
    type: 'assignment',
    title: '任务 #12 需求分析',
    desc: '状态：in_progress · 优先级：P1',
    target_id: 12,
    target_type: 'task',
    created_by: 1,
    time: '2026-12-20T08:00:00',
    unread: true,
  },
  {
    id: 'risk-5',
    type: 'risk',
    title: '风险登记 #5',
    desc: '第三方接口不稳定',
    target_id: 5,
    target_type: 'risk',
    created_by: 1,
    time: '2026-12-19T08:00:00',
    unread: true,
  },
];

/** 装好登录态 + 菜单树（顶栏的铃铛挂在 ProLayout 上 ⇒ 要有菜单） */
async function setupShell(page: Page): Promise<void> {
  await page.route(CURRENT_INFO_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(pmCurrentUserResponse),
    }),
  );
  // ⭐ issue #539：home 页就是 PM 工作台 ⇒ 它会发三个 list 请求 ⇒ 打桩（不 401）
  await mockPmWorkbenchLists(page);
  await seedAuthState(page);
}

/**
 * 装好通知 feed 的 mock。
 *
 * ⚠️ **按 `read_ids` 算 unread**（跟后端一样）⇒ 「已读存本地」这条能被验到。
 *
 * @param requests 收集到的请求 URL（用来断言 `read_ids` 真的带上了）
 */
async function setupNotifyFeed(page: Page): Promise<string[]> {
  const requests: string[] = [];

  await page.route(NOTIFY_FEED_URL, (route) => {
    const url = new URL(route.request().url());
    requests.push(url.toString());

    let readIds: string[] = [];
    try {
      const parsed: unknown = JSON.parse(
        url.searchParams.get('read_ids') ?? '[]',
      );
      if (Array.isArray(parsed)) {
        readIds = parsed.filter((id): id is string => typeof id === 'string');
      }
    } catch {
      readIds = [];
    }

    const items = NOTIFY_ITEMS.map((item) => ({
      ...item,
      unread: !readIds.includes(item.id),
    }));

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '获取成功',
        data: {
          items,
          unread_count: items.filter((item) => item.unread).length,
          page: 1,
          page_size: 20,
        },
        status_code: 200,
        success: true,
      }),
    });
  });

  await page.route(NOTIFY_READ_ALL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '已全部已读',
        data: { read_count: 0, ts: '2026-12-20T09:00:00.000000' },
        status_code: 200,
        success: true,
      }),
    }),
  );

  return requests;
}

/** 铃铛上的未读数徽标（antd 的 Badge） */
function bellBadge(page: Page) {
  return page.locator('.notify-bell-badge .ant-badge-count');
}

test.describe('通知中心（issue #435）', () => {
  test('铃铛显示未读数；点开有通知条目；「全部已读」后未读归零、刷新仍是已读', async ({
    page,
  }) => {
    await setupShell(page);
    const feedRequests = await setupNotifyFeed(page);

    await gotoModulePage(page, '/app/home', page.getByTestId('notify-bell'));

    // 未读数 = 后端给的 unread_count
    await expect(bellBadge(page)).toHaveText('2');

    // 点开铃铛 ⇒ 面板里出条目
    await page.getByTestId('notify-bell').click();
    await expect(page.getByText('任务 #12 需求分析')).toBeVisible();
    await expect(page.getByText('风险登记 #5')).toBeVisible();

    // 「全部已读」⇒ 未读数归零
    await page.getByTestId('notify-read-all').click();
    await expect(bellBadge(page)).toHaveCount(0);

    // 已读状态落在**本地**（后端 v1 的口径：read-all 不落库）
    const stored = await page.evaluate(() =>
      window.localStorage.getItem('pm_notify_read_ids'),
    );
    expect(stored).toContain('task-12-1734000000');
    expect(stored).toContain('risk-5');

    // 刷新页面 ⇒ **仍是已读**（本地已读 id 跟着 read_ids 发给了后端）
    // ⚠️ 用 waitForResponse 等**刷新后**那一次请求 ⇒ 不靠“数组里最后一条”猜
    //    （刷新前的那次请求也在数组里 ⇒ 猜会猜错）
    const feedResponse = page.waitForResponse((res) =>
      res.url().includes('/pm/notify/feed'),
    );
    await page.reload();
    const response = await feedResponse;

    // 刷新后的那次请求**带上了**本地已读 id
    expect(response.url()).toContain('read_ids=');
    expect(decodeURIComponent(response.url())).toContain(
      'task-12-1734000000',
    );
    // 后端据此算出未读数 = 0 ⇒ 铃铛上不显示数字
    await expect(bellBadge(page)).toHaveCount(0);
    // 顺带确认：这次请求确实发出去了
    expect(feedRequests.length).toBeGreaterThan(0);
  });

  test('点一条任务通知 ⇒ 按 target_type 跳到那条任务', async ({ page }) => {
    await setupShell(page);
    await setupNotifyFeed(page);

    await gotoModulePage(page, '/app/home', page.getByTestId('notify-bell'));
    await page.getByTestId('notify-bell').click();
    await page.getByText('任务 #12 需求分析').click();

    // ⚠️ target_type=task + target_id=12 ⇒ 跳到任务页并带上 task_id
    await expect(page).toHaveURL(/\/pm\/task\?task_id=12$/);
  });
});

test.describe('「我的统计」（issue #435 · issue #543 并进概览）', () => {
  test('「概览」页签里渲染出后端给的三个数', async ({ page }) => {
    await setupShell(page);
    await setupNotifyFeed(page);

    // 项目详情（进页面只会拉 detail + 三个字典；页签是懒加载的）
    await page.route(PROJECT_DETAIL_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: 'ok',
          data: {
            id: 1,
            name: 'AIPM 核心项目',
            code: 'AIPM-CORE',
            status_code: 'planning',
            priority_code: 'P1',
            visibility_code: 'public',
          },
          status_code: 200,
          success: true,
        }),
      }),
    );
    await page.route(DICT_DATA_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: 'ok',
          data: [],
          status_code: 200,
          success: true,
        }),
      }),
    );

    // 「我的统计」⇒ 三个数照后端返回的渲染
    await page.route(ME_STATS_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '获取成功',
          data: { active_tasks: 3, week_done: 5, ai_used: 0 },
          status_code: 200,
          success: true,
        }),
      }),
    );

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByTestId('my-stats'),
    );

    const activeTasks = page.getByTestId('my-stats-active_tasks');
    const weekDone = page.getByTestId('my-stats-week_done');
    const aiUsed = page.getByTestId('my-stats-ai_used');

    await expect(activeTasks).toContainText('3');
    await expect(weekDone).toContainText('5');
    // ⚠️ `ai_used` 后端恒为 0 ⇒ 前端照常显示这张卡，值就是 0
    await expect(aiUsed).toContainText('0');
    await expect(aiUsed).toContainText('AI 使用次数');
    // ⚠️ issue #543：搬进「概览」⇒ **说明也跟着搬**（不许把口径说明丢了）
    await expect(aiUsed).toContainText('后端暂未统计，恒为 0');

    // ⚠️ issue #543：「我的统计」在**概览页签里**（页签之上不再有那三个框）
    //    ⇒ 它在 tab 的内容面板里，且带「我的统计」小标题与说明。
    const overview = page.locator('.ant-tabs-content-active');
    await expect(overview.getByTestId('my-stats')).toBeVisible();
    await expect(
      overview.getByTestId('pm-overview-my-stats-title'),
    ).toHaveText('我的统计');
    await expect(
      overview.getByTestId('pm-overview-my-stats-note'),
    ).toContainText('不是本项目的');
  });
});
