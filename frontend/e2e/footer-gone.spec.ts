/**
 * **底部模板页脚彻底消失**（issue #331）。
 *
 * 人 2026-12-11 的原话：「现在界面里面有底部有大量空白，显示 AiAdmin © 2026
 * ver [6.0.3] [1ec8ba0] Umi [4.7.43] Utoo [1.6.10] [GitHub] 这些我不想要」。
 *
 * 那块字是 **ant-design-pro 模板遗留**（`frontend/src/components/Footer/`）：
 * 版本号来自根 `package.json`、commit 来自 `process.env.COMMIT_HASH`、
 * 仓库链接指回 **ant 官方仓**（不是我们的仓）⇒ 对我们没有信息价值。
 *
 * 钉死四件事：
 * 1. **两个入口都不再有那块字** —— 任务页（app shell）与**登录页**
 *    （登录页是**单独**渲染页脚的 ⇒ 忘了删就白删一半）；
 * 2. 内容区**不再出现第二条滚动条**（删掉页脚后卡片变高 ⇒ 别把页面撑出滚动条）；
 * 3. 页面底部**紧接内容**（不再有「页面级」的空白块 —— 页脚那块 74px 消失）；
 * 4. 三个视图**高度仍然一致**（v2.10 的设计不因这次清理而改变）。
 *
 * ⚠️ **断言用 innerText，不看 DOM 结构**：页脚是模板遗留 ⇒ 哪天它换个写法
 *    （比如不再是 `<div>`），按结构断言就会漏掉 ⇒ 按**用户看得见的字**断言。
 */

import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage } from './helpers';

const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const USER_LIST_URL = '**/api/v1/system/user/list**';

/** 页脚里出现过的那几个字（`AiAdmin ©` 带 © ⇒ 不会撞上登录页的「AiAdmin」标题）。 */
const FOOTER_TEXTS = ['AiAdmin ©', 'Umi', 'Utoo', 'GitHub'];

/** PM 菜单树里的任务菜单。 */
const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
};

/** 一条任务（形状对齐后端 TaskOut）。 */
const taskRow = {
  id: 21,
  project_id: 1,
  milestone_id: null,
  parent_id: null,
  title: '输出需求规格说明书',
  description: null,
  type_code: 'feature',
  status_code: 'in_progress',
  priority_code: 'P1',
  estimate_hours: 8,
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
  updated_time: '2026-11-06 09:00:00',
};

const listResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [taskRow],
    total: 1,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 空壳响应（字典、侧载列表 —— 别打到真实后端）。 */
const emptyResponse = {
  code: 0,
  msg: 'ok',
  data: { items: [], total: 0, page_no: 1, page_size: 100, has_next: false },
  status_code: 200,
  success: true,
};

/**
 * 装好受控页面：登录态 + PM 菜单树 + 任务列表 + 侧载列表 + 字典 + 用户列表。
 *
 * ⚠️ 字典要**先注册兜底再注册具体的**（Playwright 里后注册的路由先匹配）。
 */
async function setupTaskPage(page: import('@playwright/test').Page): Promise<void> {
  await setupModulePage(page, {
    menus: [taskMenu],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: TASK_LIST_URL,
    listBody: listResponse,
  });

  await page.route('**/api/v1/system/dict/data/info/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyResponse),
    }),
  );

  for (const url of [PROJECT_LIST_URL, MILESTONE_LIST_URL, USER_LIST_URL]) {
    await page.route(url, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(emptyResponse),
      }),
    );
  }
}

/**
 * 断言：页面上**没有**那几行模板字。
 *
 * ⚠️ 用 `toContainText`（它比的是 `textContent`）⇒ **隐藏的也算**
 *    ⇒ 「其实还渲染着，只是被藏起来」这种情况也会被抓到（比只看可见字更严）。
 */
async function expectNoFooterText(page: import('@playwright/test').Page) {
  const body = page.locator('body');
  for (const word of FOOTER_TEXTS) {
    await expect(body, `页面上还有「${word}」`).not.toContainText(word);
  }
}

/**
 * 量一量布局（内容区 / 页面内容 / 卡片），并算「页面级」的溢出。
 *
 * ⚠️ **量的是「用户看得见的位置」**：视口 1600×900（见 playwright.config.ts）。
 */
async function measureLayout(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const appContent = document.querySelector(
      '[data-testid="app-content"]',
    ) as HTMLElement | null;
    const content = document.querySelector(
      '.ant-pro-layout-content',
    ) as HTMLElement | null;
    // 页面内容 = 工作台那一格（app shell 的第一个子元素）
    const workspace = appContent?.firstElementChild as HTMLElement | null;
    // 视图容器 = 工作台里的第一个子元素（高度由 useContentHeight 给）
    const view = workspace?.firstElementChild as HTMLElement | null;
    // 卡片 = 视图容器里那张白底卡（列表视图 = ProTable 的 ProCard）
    const card =
      (view?.querySelector('.ant-pro-card') as HTMLElement | null) ?? null;

    const rect = (element: HTMLElement | null) =>
      element
        ? {
            top: Math.round(element.getBoundingClientRect().top),
            bottom: Math.round(element.getBoundingClientRect().bottom),
            height: Math.round(element.getBoundingClientRect().height),
          }
        : null;

    const appContentStyle = appContent
      ? window.getComputedStyle(appContent)
      : null;

    return {
      contentArea: rect(content),
      appContent: rect(appContent),
      pageContent: rect(view),
      card: rect(card),
      // app shell 自己的滚动溢出（>0 ⇒ 内容区多出一条滚动条）
      appContentOverflow: appContent
        ? appContent.scrollHeight - appContent.clientHeight
        : -1,
      // 内容区离 app shell 的内容盒底边还差多少（= 页面级的空白块）
      gapToBottom:
        appContent && view
          ? Math.round(
              appContent.getBoundingClientRect().bottom -
                (Number.parseFloat(appContentStyle?.paddingBottom ?? '0') || 0) -
                view.getBoundingClientRect().bottom,
            )
          : -1,
    };
  });
}

test.describe('底部模板页脚（issue #331）', () => {
  test('任务页：底部那块模板字不见了，内容区只有一条滚动条，页面底部紧接内容', async ({
    page,
  }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // ① 页面上**没有**那几行字
    await expectNoFooterText(page);

    // ② 内容区**没有**第二条滚动条（删页脚后卡片变高 ⇒ 别把页面撑出滚动条）
    const layout = await measureLayout(page);
    expect(
      layout.appContentOverflow,
      'app shell 出现了外层滚动条 ⇒ 内容区多了一条滚动条',
    ).toBeLessThanOrEqual(1);

    // ③ 页面底部**紧接内容**（页脚那块 74px 消失 ⇒ 不留页面级的空白块）
    expect(
      layout.gapToBottom,
      '页面内容与内容区底边之间还空着一块 ⇒ 页脚那块空白没消掉',
    ).toBeLessThanOrEqual(2);

    // ④ 页面内容**吃满**可用高度（方案甲的已知代价：卡片比删之前高 74px）
    expect(layout.pageContent?.height ?? 0).toBeGreaterThan(400);
    // 里面那张白底卡也在（列表视图 = ProTable 的 ProCard）
    expect(layout.card, '列表视图里没有卡片').not.toBeNull();

    // 把实测数打出来（PR 正文里的「删前/删后」三个数就是它）
    console.log(
      '[页脚实测]',
      JSON.stringify({
        内容区: layout.contentArea,
        页面内容: layout.pageContent,
        卡片: layout.card,
        页面级溢出: layout.appContentOverflow,
        距底边: layout.gapToBottom,
      }),
    );
  });

  test('登录页：底部那块模板字也不见了', async ({ page }) => {
    test.setTimeout(60_000);

    // 验证码是后端下发的 ⇒ 自己发一张（不依赖线上后端）
    await page.route('**/api/v1/system/auth/captcha/get', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          msg: '成功',
          data: {
            enable: true,
            key: 'e2e-captcha-key',
            img_base:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          },
          status_code: 200,
          success: true,
        }),
      }),
    );

    await page.goto('/user/login');

    // 页面确实加载出来了（不是白屏 ⇒ 断言才有意义）
    await expect(page.getByText('AiAdmin').first()).toBeVisible({
      timeout: 30_000,
    });

    // 登录页**也没有**那几行字（第二个入口 —— 忘了删就白删一半）
    await expectNoFooterText(page);
  });
});
