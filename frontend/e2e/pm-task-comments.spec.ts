import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_COMMENT_PREFIX,
  PM_ME_PREFIX,
  PM_MILESTONE_PREFIX,
  PM_NOTIFY_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  buildCurrentUserResponse,
  gotoModulePage,
  seedAuthState,
  tableRows,
} from './helpers';

/**
 * **任务评论**的端到端（issue #470）。
 *
 * ⭐ **最有价值的一条**：发一条 **@ 了自己**的评论 ⇒ **通知中心出现一条 `mention`
 *    （标签「评论」）通知** ⇒ **点它跳回那条任务**（跨 #435 的通知中心与本单）。
 *
 * ## mock 的形状照后端来
 *
 * - 评论：`GET/POST/PUT/DELETE /pm_comment/pm_comment/*`（后端 `module_pm_comment`）
 *   ⇒ 出参形状对齐 `ModulePmCommentOutSchema`（`created_id` / `created_by` / `content` /
 *   `mentions` / `created_time`）；
 * - 通知：`GET /pm_project/pm/notify/feed` ⇒ `data = {items, unread_count, page, page_size}`。
 *
 * ## ⭐ mention 是**真链路**（不是写死的条目）
 *
 * 通知 feed 的 mock **从评论仓里推导** mention 条目：
 * `mentions.user_ids` 含当前用户 id ⇒ 出一条 `{type:'mention', target_type:'task', …}`
 * ⇒ ⇒ 与后端 `notify/service.py:_safe_extract_mentioned_user_ids` 的判定**同一套逻辑**
 * ⇒ ⇒ 「发了 @ 自己的评论 ⇒ 通知中心真的多一条 mention」这条链才被验到。
 */

const TASK_PAGE_PATH = '/pm/task';
const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const USER_LIST_URL = '**/api/v1/system/user/list**';
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';
const NOTIFY_FEED_URL = `**/api/v1${PM_NOTIFY_PREFIX}/feed**`;
const ME_STATS_URL = `**/api/v1${PM_ME_PREFIX}/stats**`;
const COMMENT_LIST_URL = `**/api/v1${PM_COMMENT_PREFIX}/list**`;
const COMMENT_CREATE_URL = `**/api/v1${PM_COMMENT_PREFIX}/create**`;

/** 当前登录用户的 id（`buildCurrentUserResponse` 里写死是 1） */
const CURRENT_USER_ID = 1;
/** 被评论的任务 id */
const TASK_ID = 12;

/** 任务行（形状对齐后端 `TaskOut`） */
const taskRow = {
  id: TASK_ID,
  project_id: 1,
  milestone_id: 11,
  parent_id: null,
  title: '输出需求规格说明书',
  description: '需求评审通过后交付',
  type_code: 'feature',
  status_code: 'in_progress',
  priority_code: 'P1',
  assignee_id: 1,
  reporter_id: 1,
  start_date: '2026-11-06',
  due_date: '2026-11-15',
  sort_order: 0,
  created_via_code: 'manual',
  assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
  reporter_by: { id: 1, name: '张三', username: 'zhangsan' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-06 09:00:00',
};

/** @ 选择器的候选（当前登录用户也在里面 ⇒ 能 @ 自己） */
const userListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      { id: CURRENT_USER_ID, username: 'admin', name: '管理员' },
      { id: 2, username: 'lisi', name: '李四' },
    ],
    total: 2,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 评论仓（内存）—— 通知 feed 从这里推导 mention */
type StoredComment = {
  id: number;
  target_type_code: string;
  target_id: number;
  content: string;
  mentions: { user_ids: number[]; user_names?: Record<string, string> } | null;
  created_id: number;
  created_by: { id: number; name: string; username: string } | null;
  created_time: string;
  /** ⭐ 父评论 id（issue #564：回复 ⇒ 挂在父评论下面） */
  parent_id: number | null;
};

/** 装好任务页需要的一切（任务列表 / 侧载 / 字典 / 用户 / 通知） */
async function setupTaskPage(page: Page): Promise<StoredComment[]> {
  const comments: StoredComment[] = [];
  let nextCommentId = 200;

  await page.route('**/api/v1/system/user/current/info', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        buildCurrentUserResponse(
          [
            {
              title: '任务管理',
              routePath: 'task',
              permission: 'module_pm_project:pm_task:query',
              buttons: [
                {
                  title: '新增任务',
                  permission: 'module_pm_project:pm_task:create',
                },
                {
                  title: '编辑任务',
                  permission: 'module_pm_project:pm_task:update',
                },
                {
                  title: '删除任务',
                  permission: 'module_pm_project:pm_task:delete',
                },
                {
                  title: '查看评论',
                  permission: 'module_pm_comment:pm_comment:query',
                },
                {
                  title: '发表评论',
                  permission: 'module_pm_comment:pm_comment:create',
                },
              ],
            },
          ],
          { routePath: '/pm', title: '项目管理' },
        ),
      ),
    }),
  );
  await seedAuthState(page);

  // 任务列表
  await page.route(TASK_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: [taskRow],
          total: 1,
          page_no: 1,
          page_size: 10,
          has_next: false,
        },
        status_code: 200,
        success: true,
      }),
    }),
  );

  // 侧载的项目 / 里程碑（任务响应里没有名字）
  const emptyPage = {
    code: 0,
    msg: '查询成功',
    data: {
      items: [],
      total: 0,
      page_no: 1,
      page_size: 100,
      has_next: false,
    },
    status_code: 200,
    success: true,
  };
  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyPage),
    }),
  );
  await page.route(MILESTONE_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyPage),
    }),
  );
  await page.route(DICT_DATA_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: [],
        status_code: 200,
        success: true,
      }),
    }),
  );

  // @ 选择器的候选
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(userListResponse),
    }),
  );

  // 「我的统计」（顶栏会拉）
  await page.route(ME_STATS_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '获取成功',
        data: { active_tasks: 1, week_done: 0, ai_used: 0 },
        status_code: 200,
        success: true,
      }),
    }),
  );

  /* ---- 评论接口（内存仓）---- */
  await page.route(COMMENT_LIST_URL, (route) => {
    const url = new URL(route.request().url());
    const targetId = Number(url.searchParams.get('target_id'));
    const items = comments.filter(
      (comment) =>
        comment.target_type_code === 'task' && comment.target_id === targetId,
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询评论列表成功',
        data: {
          items,
          total: items.length,
          page_no: 1,
          page_size: 100,
          has_next: false,
        },
        status_code: 200,
        success: true,
      }),
    });
  });

  await page.route(COMMENT_CREATE_URL, (route) => {
    const payload = route.request().postDataJSON() as {
      target_type_code: string;
      target_id: number;
      content: string;
      mentions?: { user_ids: number[] };
      parent_id?: number | null;
    };
    const comment: StoredComment = {
      id: nextCommentId++,
      target_type_code: payload.target_type_code,
      target_id: payload.target_id,
      content: payload.content,
      mentions: payload.mentions ?? null,
      created_id: CURRENT_USER_ID,
      created_by: {
        id: CURRENT_USER_ID,
        name: '管理员',
        username: 'admin',
      },
      created_time: '2026-12-20T08:00:00',
      // ⭐ 回复 ⇒ 带上父评论 id（issue #564）
      parent_id: payload.parent_id ?? null,
    };
    comments.push(comment);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '创建评论成功',
        data: comment,
        status_code: 200,
        success: true,
      }),
    });
  });

  /* ---- 通知 feed：从评论仓里推导 mention（与后端同一套判定）---- */
  await page.route(NOTIFY_FEED_URL, (route) => {
    const items = comments
      .filter((comment) => {
        const ids = comment.mentions?.user_ids ?? [];
        return (
          comment.target_type_code === 'task' && ids.includes(CURRENT_USER_ID)
        );
      })
      .map((comment) => ({
        id: `comment-${comment.id}`,
        type: 'mention',
        title: `评论 #${comment.id} 中提到了你`,
        desc: comment.content.slice(0, 80),
        target_id: comment.target_id,
        target_type: 'task',
        created_by: comment.created_id,
        time: comment.created_time,
        unread: true,
      }));

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '获取成功',
        data: {
          items,
          unread_count: items.length,
          page: 1,
          page_size: 20,
        },
        status_code: 200,
        success: true,
      }),
    });
  });

  return comments;
}

/**
 * ⭐ **issue #584**：打开任务**详情抽屉**（评论就在里面）。
 *
 * ⚠️ 以前是「操作列的『评论』按钮」⇒ ⇒ 现在那个按钮**没了**
 *    ⇒ ⇒ 评论**并进详情抽屉**了（人 2026-12-24 原话：「任务的评论和详情应该在一个页面」）。
 */
async function openTaskDetailDrawer(page: Page): Promise<void> {
  const row = tableRows(page).first();
  await row.getByRole('button', { name: '详情' }).click();
  await expect(page.getByTestId('task-detail-drawer')).toBeVisible();
}

test.describe('任务评论（issue #470）', () => {
  test('⭐ 发一条 @ 了自己的评论 ⇒ 通知中心出现 mention 通知 ⇒ 点它跳回那条任务', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, TASK_PAGE_PATH, tableRows(page));
    await expect(tableRows(page)).toHaveCount(1);

    // 通知中心此时是空的（还没评论）
    await page.getByTestId('notify-bell').click();
    await expect(page.getByText('暂无通知')).toBeVisible();
    await page.keyboard.press('Escape');

    // ⭐ issue #584：评论**并进详情抽屉**了 ⇒ 从「详情」进
    await openTaskDetailDrawer(page);
    const panel = page.getByTestId('task-comments-panel');
    await expect(panel).toBeVisible();

    // 写内容（**一个**输入框 · issue #584）
    const input = panel.locator('[data-testid="task-comment-input"] textarea');
    await input.fill('这条评论提到了自己');

    // @ 自己（**输入框内 @** ⇒ 弹出候选下拉 · issue #584）
    await input.pressSequentially(' @');
    const option = page
      .locator('.ant-mentions-dropdown-menu-item')
      .filter({ hasText: '管理员' })
      .first();
    await expect(option).toBeVisible();
    await option.click();

    // 发送
    await panel.getByTestId('task-comment-send').click();

    // 评论立刻出现在面板里
    await expect(panel.getByTestId('task-comment-item')).toHaveCount(1);
    await expect(panel.getByText('这条评论提到了自己')).toBeVisible();
    // @ 了谁显示出来了
    await expect(panel.getByTestId('task-comment-mention')).toHaveText(
      '@管理员',
    );

    // 关掉**抽屉**（它的遮罩会挡住顶栏的铃铛）
    await page.locator('.ant-drawer-close').first().click();
    await expect(panel).toBeHidden();

    // ⭐ 通知中心出现一条 mention（标签「评论」）
    await page.getByTestId('notify-bell').click();
    const mentionItem = page.getByTestId('notify-item').first();
    await expect(mentionItem).toBeVisible();
    await expect(mentionItem).toContainText('评论');
    await expect(mentionItem).toContainText('这条评论提到了自己');

    // 点它 ⇒ 跳回那条任务
    await mentionItem.click();
    await expect(page).toHaveURL(
      new RegExp(`${TASK_PAGE_PATH}\\?task_id=${TASK_ID}$`),
    );
  });

  test('评论列表**不分页**（一次全取；没有翻页控件）', async ({ page }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, TASK_PAGE_PATH, tableRows(page));

    await openTaskDetailDrawer(page);
    const panel = page.getByTestId('task-comments-panel');
    await expect(panel).toBeVisible();

    // 没有分页控件（antd 的 Pagination）
    await expect(panel.locator('.ant-pagination')).toHaveCount(0);
  });

  /**
   * ⭐ **issue #564：回复 ⇒ 出现嵌套回复且缩进**。
   *
   * 链路：发一条根评论 ⇒ 点它的「回复」⇒ 就地展开输入框 ⇒ 发送
   * ⇒ ⇒ 列表里多一条**挂在下面**的回复 ⇒ ⇒ 而且**比父评论更靠右**（缩进）。
   *
   * ⭐ issue #574：**回复输入框也在同一片竖线区域里**（点开时就已经对齐子回复）。
   */
  test('回复 ⇒ 出现嵌套回复且缩进（issue #564 / #574）', async ({ page }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, TASK_PAGE_PATH, tableRows(page));

    await openTaskDetailDrawer(page);
    const panel = page.getByTestId('task-comments-panel');
    await expect(panel).toBeVisible();

    // 先发一条根评论
    await panel.locator('[data-testid="task-comment-input"] textarea').fill('这是父评论');
    await panel.getByTestId('task-comment-send').click();
    await expect(panel.getByTestId('task-comment-item')).toHaveCount(1);

    const root = panel.getByTestId('task-comment-item').first();
    const rootBox = await root.boundingBox();

    // 点它的「回复」⇒ 就地展开输入框
    await panel.getByTestId('task-comment-reply').first().click();
    const replyEditor = panel.locator(
      '[data-testid="task-comment-reply-editor"] textarea',
    );
    await expect(replyEditor).toBeVisible();

    // ⭐ #574：输入框在**回复区**里（同一片竖线区域），且缩进对齐子回复
    const editorHost = panel.locator(
      '[data-testid="task-comment-replies"]:has([data-testid="task-comment-reply-editor"])',
    );
    await expect(editorHost).toHaveCount(1);
    const editorBox = await replyEditor.boundingBox();
    expect(editorBox?.x ?? 0).toBeGreaterThan(rootBox?.x ?? 0);

    await replyEditor.fill('这是一条回复');
    await panel.getByTestId('task-comment-reply-send').click();

    // 列表里多了一条（父评论 + 回复）
    await expect(panel.getByTestId('task-comment-item')).toHaveCount(2);
    await expect(panel.getByText('这是一条回复')).toBeVisible();

    // 回复挂在父评论下面（data-parent-id）且**缩进**（更靠右）
    const reply = panel.getByTestId('task-comment-item').nth(1);
    const rootId = await root.getAttribute('data-comment-id');
    expect(await reply.getAttribute('data-parent-id')).toBe(rootId);
    expect(await reply.getAttribute('data-depth')).toBe('1');

    const replyBox = await reply.boundingBox();
    expect(rootBox).not.toBeNull();
    expect(replyBox).not.toBeNull();
    expect(replyBox?.x ?? 0).toBeGreaterThan(rootBox?.x ?? 0);

    // ⭐ #574：子回复**嵌在父卡片里**（不是另起一张带边框的独立卡片）
    expect(await reply.getAttribute('data-reply')).toBe('true');
    const insideRootCard = await panel.evaluate(
      (element, { rootId: id }) => {
        const items = Array.from(
          element.querySelectorAll<HTMLElement>(
            '[data-testid="task-comment-item"]',
          ),
        );
        const rootItem = items.find(
          (el) => el.getAttribute('data-comment-id') === id,
        );
        // ⚠️ 子回复的 `[data-testid="task-comment-card"]` **在**父卡片的子树里 ⇒
        //    从父 item 里按「`data-reply="true"` 的那个 item」再往下找，别用 `querySelector` 直接抓
        const replyItem = Array.from(
          rootItem?.querySelectorAll<HTMLElement>(
            '[data-testid="task-comment-item"][data-reply="true"]',
          ) ?? [],
        )[0];
        const replyCard = replyItem?.querySelector<HTMLElement>(
          '[data-testid="task-comment-card"]',
        );
        const rootCard = rootItem?.querySelector<HTMLElement>(
          '[data-testid="task-comment-card"]',
        );
        if (!rootCard || !replyCard || !replyItem) return null;
        const cs = getComputedStyle(replyCard);
        const rootCs = getComputedStyle(rootCard);
        return {
          inRootCard: rootCard.contains(replyItem),
          // ⚠️ `border-top-style` 的**初始值就是 `solid`** ⇒ 没写边框时它也是 `solid`
          //    （宽度是 0 ⇒ 看不见）⇒ ⇒ **要看宽度**（0px = 没有边框）
          replyBorderWidth: cs.borderTopWidth,
          replyRadius: cs.borderTopLeftRadius,
          rootBorderWidth: rootCs.borderTopWidth,
        };
      },
      { rootId },
    );
    expect(insideRootCard?.inRootCard, '子回复不在父卡片里').toBe(true);
    expect(insideRootCard?.rootBorderWidth, '父卡片没有边框了').toBe('1px');
    expect(insideRootCard?.replyBorderWidth, '子回复还带边框').toBe('0px');
    expect(insideRootCard?.replyRadius, '子回复还带圆角').toBe('0px');
  });
});
