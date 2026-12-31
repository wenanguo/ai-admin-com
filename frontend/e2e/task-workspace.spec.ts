import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  mainContent,
  mockPmWorkbenchLists,
  setupModulePage,
} from './helpers';

/**
 * **任务工作台**（列表 / 看板 / 甘特三合一）的前端闭环,接口全部拦截。
 *
 * 覆盖三件事:
 * 1. **切视图零请求** —— 页面进入时取一次数,之后切列表/看板/甘特
 *    **一个请求都不该多发**（这是「切换太慢」的根因:以前每次切都重新取数）;
 * 2. **三个视图是同一份数据** —— 看板里拖一张卡改状态,切回列表,
 *    那一行的状态**已经变了**（以前两个页面互不相通）;
 * 3. **旧地址不失效** —— `/pm/task/board` 重定向到 `/pm/task?view=board`。
 */

const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const TASK_UPDATE_URL = `**/api/v1${PM_TASK_PREFIX}/update/**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const dictDataUrl = (dictType: string) =>
  `**/api/v1/system/dict/data/info/${dictType}**`;
/**
 * 用户列表（列表页「负责人」下拉的远程搜索候选）。
 *
 * ⚠️ **不拦它就会 401** ⇒ 共享请求层「刷新 token ⇒ 还是 401」⇒ 全局登出
 *    ⇒ 页面跳到 /user/login ⇒ 后面所有断言超时。
 */
const USER_LIST_URL = '**/api/v1/system/user/list**';

/** 一张卡片的数据(形状对齐后端的 TaskOut) */
function taskRow(row: {
  id: number;
  title: string;
  status_code: string;
}): Record<string, unknown> {
  return {
    id: row.id,
    project_id: 1,
    milestone_id: null,
    parent_id: null,
    title: row.title,
    description: '需求评审通过后交付',
    type_code: 'feature',
    status_code: row.status_code,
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

/** 三条任务:分别在「待办」「进行中」「已完成」 */
const listResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      taskRow({ id: 31, title: '梳理需求清单', status_code: 'todo' }),
      taskRow({
        id: 32,
        title: '输出需求规格说明书',
        status_code: 'in_progress',
      }),
      taskRow({ id: 33, title: '初始化仓库', status_code: 'done' }),
    ],
    total: 3,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 任务状态字典(列标题 + 列表里的状态标签) */
const statusDictResponse = {
  code: 0,
  msg: '查询成功',
  data: [
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'backlog',
      dict_label: '待规划',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'todo',
      dict_label: '待办',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'in_progress',
      dict_label: '进行中',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'blocked',
      dict_label: '阻塞',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'review',
      dict_label: '评审',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'done',
      dict_label: '已完成',
    },
    {
      dict_type: 'module_pm_task_status',
      dict_value: 'cancelled',
      dict_label: '已取消',
    },
  ],
  status_code: 200,
  success: true,
};

/** 其余字典(类型/优先级/创建方式/项目字典……)给个空壳,别打到真实后端 */
const emptyDictResponse = {
  code: 0,
  msg: '查询成功',
  data: [],
  status_code: 200,
  success: true,
};

/** PM 菜单树(「任务」是入口,看板不是菜单项) */
const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
  buttons: [
    {
      title: '更新任务',
      permission: 'module_pm_project:pm_task:update',
    },
  ],
};

/**
 * 装好受控页面,并返回**任务列表请求的记录**。
 *
 * ⚠️ 请求计数是「切视图零请求」那条用例的尺子。
 */
async function setupWorkspace(page: Page): Promise<string[]> {
  // ⭐ issue #539：首页（`/` → `/app/home`）就是 PM 工作台 ⇒ 它会发三个 list 请求
  //   ⇒ 打桩掉（⇒ 不 401 · 不会被踢回登录页）
  await mockPmWorkbenchLists(page);
  const requests = await setupModulePage(page, {
    menus: [taskMenu],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: TASK_LIST_URL,
    listBody: listResponse,
  });

  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: {
          items: [{ id: 1, name: '核心项目' }],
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

  /*
    字典:其余一律空壳(别打到真实后端 ⇒ 假 token 401 ⇒ 全局登出)。

    ⚠️ **顺序要紧**:Playwright 里**后注册的路由先匹配** ⇒ 兜底必须先注册,
    具体的「任务状态」字典后注册 ⇒ 它才能拿到真正的中文标签
    (状态列显示「待办」而不是线上码 `todo`)。
  */
  await page.route('**/api/v1/system/dict/data/info/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(emptyDictResponse),
    }),
  );

  await page.route(dictDataUrl('module_pm_task_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(statusDictResponse),
    }),
  );

  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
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

  // 更新接口(看板拖拽要写)
  await page.route(TASK_UPDATE_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: null,
        status_code: 200,
        success: true,
      }),
    }),
  );

  return requests;
}

/** 顶上的视图切换器(Segmented)里的某一项 */
function viewTab(page: Page, label: string) {
  return page.locator('.ant-segmented-item', { hasText: label }).first();
}

test.describe('任务工作台(列表/看板/甘特)', () => {
  test('切视图不重新取数：一个请求都不多发', async ({ page }) => {
    const requests = await setupWorkspace(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 首屏:取一次数
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    const afterEnter = requests.length;

    // 切到看板
    await viewTab(page, '看板').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=board$/);
    await expect(page.locator('[data-task-id="31"]')).toBeVisible();

    // 切到甘特
    await viewTab(page, '甘特').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=gantt$/);

    // 切回列表
    await viewTab(page, '列表').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=list$/);
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toBeVisible();

    // ⚠️ **一个请求都不该多发**
    expect(requests.length).toBe(afterEnter);
  });

  test('三个视图是同一份数据：看板拖完状态，列表里那一行也变了', async ({
    page,
  }) => {
    await setupWorkspace(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 列表里 31 号任务的状态是「待办」
    const row31 = page.locator('tr.ant-table-row', { hasText: '梳理需求清单' });
    await expect(row31).toContainText('待办');

    // 切到看板,把它拖进「已完成」列
    await viewTab(page, '看板').click();
    const card = page.locator('[data-task-id="31"]');
    await expect(card).toBeVisible();
    await card.dragTo(page.locator('[data-column-head="done"]'));

    // 切回列表 ⇒ 同一份数据 ⇒ 状态已经变了
    await viewTab(page, '列表').click();
    const rowAfter = page.locator('tr.ant-table-row', {
      hasText: '梳理需求清单',
    });
    await expect(rowAfter).toContainText('已完成');
    await expect(rowAfter).not.toContainText('待办');
  });

  /**
   * **三个视图高度一致**（issue #9）。
   *
   * ⚠️ 以前看板列高只有 276px（内容区的三分之一）⇒ 三个视图切过去「塌一下」。
   * ⇒ 现在三个视图都用同一套高度口径（`useContentHeight`）⇒ 容器等高。
   */
  test('三个视图高度一致：都吃满内容区，内容区不出现外层滚动条', async ({
    page,
  }) => {
    await setupWorkspace(page);
    await page.goto('/');
    await page.waitForTimeout(1000);

    const heights: number[] = [];

    for (const view of ['list', 'board', 'gantt']) {
      await gotoModulePage(page, `/pm/task?view=${view}`);
      await page.waitForTimeout(2000);

      const measured = await page.evaluate(() => {
        const content = document.querySelector(
          '.ant-pro-layout-content',
        ) as HTMLElement | null;
        // 视图容器 = 内容区里那个带 flex-col 的 div
        const viewRoot = content?.querySelector(':scope > div > div');
        return {
          viewHeight: viewRoot
            ? Math.round(viewRoot.getBoundingClientRect().height)
            : 0,
          // 内容区自己滚不滚（0 = 不滚，页面不出现外层滚动条）
          overflow: content ? content.scrollHeight - content.clientHeight : -1,
        };
      });

      heights.push(measured.viewHeight);
      // 内容区不该有溢出（页面自己滚了）
      expect(measured.overflow).toBeLessThanOrEqual(1);
      expect(measured.viewHeight).toBeGreaterThan(400);
    }

    // 三个视图的容器高度应该一致（允许 1px 取整误差）
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  });

  /**
   * **载入中要有提示**（issue #9），且**只能有一个**（issue #66）。
   *
   * ⚠️ 列表视图的 `request` 是**同步的本地切片** ⇒ 数据集没回来时
   *    它立即 resolve 空数组 ⇒ ProTable 以为「加载完了」⇒ 显示「暂无数据」
   *    ⇒ 用户看到「空列表 → 数据突然冒出来」。
   *
   * ⚠️ **以前是两个圈一起转**：自绘覆盖层（issue #9 的产物）+ ProTable 自带的遮罩
   *    ⇒ 现在只留 ProTable 自带的那一个（自绘覆盖层已删）。
   *
   * ⚠️ **断言放在接口拦截处**：那时页面已挂载、数据还没到 ⇒ 正是「载入中」的时刻。
   *    （在页面侧断言会抢时间：数据一回来，圈就没了。）
   */
  test('列表视图载入时显示 loading，不是空列表', async ({ page }) => {
    await setupWorkspace(page);

    let gateSeen = false;
    await page.route(TASK_LIST_URL, async (route) => {
      /*
       * ⭐ **issue #539**：首页（`/`）就是 **PM 工作台** ⇒ 它**也会请求任务列表**
       *   （取数用 `page_no=1&page_size=100`）⇒ ⇒ 那**不是**「任务页在载入」
       *   ⇒ ⇒ 直接放行（**不触发本用例的闸门**）⇒ 不然闸门会在首页上跑断言。
       *
       * ⚠️ **怎么区分**：任务页的 ProTable 请求**带 `order_by`**（默认按 id 倒序）
       *   ⇒ ⇒ 「带 order_by」= 任务页 ⇒ 走闸门；「不带」= 工作台 ⇒ 直接放行。
       *   （⚠️ 不能用 `page_size` 区分：任务页也是 `page_size=100`。）
       */
      if (!route.request().url().includes('order_by=')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            msg: 'ok',
            data: {
              items: [],
              total: 0,
              page_no: 1,
              page_size: 100,
              has_next: false,
            },
            status_code: 200,
            success: true,
          }),
        });
        return;
      }
      gateSeen = true;
      // ⚠️ **任何时刻最多一个载入指示**（issue #66）
      //    ⚠️ 用**尺寸**判定「看得见」（0×0 的节点不算）
      // ⚠️ **要等它出现**：拦截器触发的那一刻，ProTable 的请求可能还没开始
      //    ⇒ 立刻数会数到 0（假失败）。
      //    ⇒ 轮询等它出现；一旦出现，个数必须**正好是 1**（最多一个）。
      await expect
        .poll(
          async () =>
            page.evaluate(
              () =>
                Array.from(
                  document.querySelectorAll('.ant-spin-spinning'),
                ).filter((el) => {
                  const rect = el.getBoundingClientRect();
                  return rect.width > 0 && rect.height > 0;
                }).length,
            ),
          { timeout: 5000, intervals: [100, 100, 100, 100, 100] },
        )
        .toBe(1);
      // 旋转的圈圈也得在（antd Spin）
      await expect(
        page.locator('.ant-spin-dot').first(),
        '载入指示里要有转圈',
      ).toBeAttached({ timeout: 5000 });

      // ⚠️ **载入中不许露出「暂无数据」**（issue #9 的老症状）
      //    自绘覆盖层删掉以后，靠 `locale.emptyText` 置空来挡
      await expect(
        mainContent(page).getByText('暂无数据'),
        '载入中不该出现「暂无数据」',
      ).toHaveCount(0);

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(listResponse),
      });
    });

    await page.goto('/');
    await page.waitForTimeout(1000);
    await gotoModulePage(page, '/pm/task?view=list');

    // 接口确实被拦到了（否则上面的断言根本没跑 ⇒ 假通过）
    await expect.poll(() => gateSeen).toBe(true);

    // 数据到位后 ⇒ 行出现
    // ⚠️ 不能用 .ant-table-tbody tr 的 first：那是 antd 的**隐藏测量行**
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toBeVisible({
      timeout: 10_000,
    });

    // 数据到位后 ⇒ 圈没了（别一直转）
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            Array.from(document.querySelectorAll('.ant-spin-spinning')).filter(
              (el) => {
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              },
            ).length,
        ),
      )
      .toBe(0);
  });

  test('旧地址重定向到新界面', async ({ page }) => {
    await setupWorkspace(page);

    await gotoModulePage(page, '/pm/task/board', page.getByText('任务管理'));

    await expect(page).toHaveURL(/\/pm\/task\?view=board$/);
    await expect(page.locator('[data-task-id="31"]')).toBeVisible();
  });
});

/**
 * **「任务管理」标题的位置**（issue #272）。
 *
 * 标题从「工作台第一行的左上角」挪到了**表格上方那一行**：
 * 与搜索框 / 查询 / 筛选**同行、靠左** ⇒ 与里程碑页（`headerTitle`）同构。
 *
 * 钉死三件事：
 * 1. **列表视图**：标题在 ProTable 的工具栏行里（`-left` 那一半），
 *    搜索框在同一个工具栏行里（`-right` 那一半）⇒ 同一行、标题靠左；
 * 2. **看板 / 甘特**：这两个视图**不过 ProTable** ⇒ 各自补了同一个标题
 *    ⇒ 切过去**标题不许消失**；
 * 3. **工作台自己不再写标题** ⇒ 同一个标题只出现一次（出现两次 = 用户看到两个）。
 */
test.describe('任务页的「任务管理」标题', () => {
  test('列表视图：标题在表格上方那一行（与搜索框同行、靠左）', async ({
    page,
  }) => {
    await setupWorkspace(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 表格上方**只有一行**工具栏
    const toolbar = page.locator('.ant-pro-table-list-toolbar-container');
    await expect(toolbar).toHaveCount(1);

    // 标题在那行的**左半边**
    const title = toolbar.locator('.ant-pro-table-list-toolbar-title');
    await expect(title).toHaveText('任务管理');

    // 搜索框在**同一行**的右半边
    await expect(
      toolbar.locator('[data-testid="task-search-input"]'),
    ).toBeVisible();

    // ⚠️ **工作台那一行不再有标题** ⇒ 页面上只有一个「任务管理」
    //    （侧边栏菜单项不算：它在 .ant-menu 里）
    await expect(mainContent(page).getByText('任务管理')).toHaveCount(1);
  });

  test('看板与甘特：标题仍然可见（不许切过去就消失）', async ({ page }) => {
    await setupWorkspace(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 看板
    await viewTab(page, '看板').click();
    await expect(page.getByTestId('task-view-title')).toHaveText('任务管理');

    // 甘特
    await viewTab(page, '甘特').click();
    await expect(page.getByTestId('task-view-title')).toHaveText('任务管理');
  });
});

/**
 * **视图切换器（列表 / 看板 / 甘特）的位置**（issue #282 · **#661 改口径**）。
 *
 * 人 2026-12-04 的原话：「把列表 看板 甘特 的切换按钮放到查询/新增 按钮一行里面，放最右边」。
 * 人 2026-12-29 补充：「列表视图切换按钮在刷新的左边，看板和甘特视图在最右边，
 * 能不能把列表视图的视图切换按钮改到**刷新这三个按钮的右边**，这样就统一了。」
 *
 * 钉死三件事：
 * 1. **列表视图**：切换器在 ProTable 的**工具栏行**里（与搜索框 / 查询 / 筛选 / 新增**同一行**），
 *    且在**那三个默认图标（⟳ 刷新 · ⚙ 密度 · ⚙ 列设置）的右边** ⇒ **真正贴到最右**
 *    （⭐ issue #661：用 `optionsRender` 把切换器追加在 `defaultDom` 之后
 *    ⇒ **#358 的旧口径「齿轮左边」已作废**）；
 * 2. **看板 / 甘特**：切换器**仍然可见可点** ⇒ **切过去回得来**（不许出现「回不来」）；
 * 3. 页面上**只有一个**切换器（工作台那个已经搬走了 ⇒ 不许两个）。
 *
 * ⚠️ **断言用 DOM 顺序，不用像素坐标** —— 工具栏行在窄屏下会换行
 *    ⇒ 判「同一行」靠**同一个容器**（工具栏行的右半边）⇒ 不 flaky。
 */
test.describe('任务页的视图切换器（issue #282 · #661）', () => {
  test('列表视图：切换器在「查询/新增」那一行里，且在那三个默认图标的右边（真正最右）', async ({
    page,
  }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 表格上方只有一行工具栏（切换器不许自己占一行）
    const toolbar = page.locator('.ant-pro-table-list-toolbar-container');
    await expect(toolbar).toHaveCount(1);

    // 切换器在**工具栏行**里（不是页面顶上那一行）
    await expect(toolbar.locator('.ant-segmented')).toHaveCount(1);

    // **同一行**：切换器与搜索框都在工具栏行的**右半边**
    const right = toolbar.locator('.ant-pro-table-list-toolbar-right');
    await expect(right.locator('.ant-segmented')).toHaveCount(1);
    await expect(
      right.locator('[data-testid="task-search-input"]'),
    ).toBeVisible();

    // **最右**：切换器在「新增」按钮**之后**、且在三个默认图标的**右边**
    const order = await right.evaluate((element) => {
      const segmented = element.querySelector('.ant-segmented');
      const create = Array.from(element.querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === '新增',
      );
      // ⭐ 那三个默认图标各自被包在一个 `.setting-item` 里 ⇒ 取**第一个**（⟳ 刷新）
      const gear = element.querySelector(
        '.ant-pro-table-list-toolbar-setting-item',
      );
      const comesAfter = (
        a: Node | null | undefined,
        b: Node | null | undefined,
      ) => Boolean(a && b && a.compareDocumentPosition(b) & 4); // FOLLOWING
      return {
        hasSegmented: Boolean(segmented),
        hasCreate: Boolean(create),
        hasGear: Boolean(gear),
        segmentedAfterCreate: comesAfter(create, segmented),
        segmentedAfterGear: comesAfter(gear, segmented),
      };
    });
    expect(order.hasSegmented, '工具栏行里没有切换器').toBe(true);
    expect(order.hasCreate, '工具栏行里没有「新增」按钮').toBe(true);
    expect(order.hasGear, '工具栏行里没有默认图标（刷新/密度/列设置）').toBe(
      true,
    );
    expect(
      order.segmentedAfterCreate,
      '切换器不在「新增」之后 ⇒ 它不在最右',
    ).toBe(true);
    expect(
      order.segmentedAfterGear,
      '切换器不在那三个默认图标的右边 ⇒ 它又回到 #358 的旧位置（齿轮左边）',
    ).toBe(true);
  });

  test('看板 / 甘特：切换器仍然可见可点 ⇒ 切过去回得来', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 看板：切换器在卡片标题行右侧
    await viewTab(page, '看板').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=board$/);
    await expect(
      page.locator('.ant-pro-card-extra .ant-segmented'),
    ).toHaveCount(1);

    // ⚠️ **回得来**：在看板里点「列表」⇒ 回到列表视图
    await viewTab(page, '列表').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=list$/);
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toBeVisible();

    // 甘特：切换器也在卡片标题行右侧
    await viewTab(page, '甘特').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=gantt$/);
    await expect(
      page.locator('.ant-pro-card-extra .ant-segmented'),
    ).toHaveCount(1);

    // ⚠️ **回得来**：在甘特里点「看板」⇒ 回到看板
    await viewTab(page, '看板').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=board$/);
    await expect(page.locator('[data-task-id="31"]')).toBeVisible();
  });

  test('页面上只有一个切换器（工作台那个已经搬进视图了）', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect(mainContent(page).locator('.ant-segmented')).toHaveCount(1);
  });
});

/**
 * **三个视图的「新增」按钮**（issue #673）—— 人 2026-12-29 原话：「任务看板界面 少一个新增按钮」。
 *
 * 钉死两件事：
 * 1. **看板也有「新增」按钮**（以前压根没有写操作入口）；
 * 2. **三个视图的按钮文案统一为「新增」**（甘特以前写的是「新增任务」）。
 */
test.describe('三个视图的「新增」按钮（issue #673）', () => {
  test('列表 / 看板 / 甘特的按钮文案都是「新增」', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // ① 列表视图
    await expect(
      mainContent(page).getByRole('button', { name: '新增' }),
      '列表视图没有「新增」按钮',
    ).toHaveCount(1);

    // ② 看板视图（以前压根没有这个按钮）
    await viewTab(page, '看板').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=board$/);
    await expect(
      page.locator('[data-testid="task-board-create"]'),
      '看板没有「新增」按钮 ⇒ 人在看板里建不了任务',
    ).toHaveCount(1);
    await expect(
      page.locator('[data-testid="task-board-create"]'),
      '看板的按钮文案也要是「新增」',
    ).toHaveText('新增');

    // ③ 甘特视图（以前写的是「新增任务」⇒ 改成「新增」）
    await viewTab(page, '甘特').click();
    await expect(page).toHaveURL(/\/pm\/task\?view=gantt$/);
    await expect(
      mainContent(page).getByRole('button', { name: '新增' }),
      '甘特的按钮文案也要是「新增」（不是「新增任务」）',
    ).toHaveCount(1);
    await expect(
      mainContent(page).getByRole('button', { name: '新增任务' }),
      '甘特不该再有「新增任务」这个文案',
    ).toHaveCount(0);
  });
});

/**
 * **三个视图的顶部留白一致**（issue #682）—— **实测像素**。
 *
 * 人 2026-12-29 原话：「任务切换视图中，列表视图上面有一个间距……
 * 但是看板和甘特视图没有这个间距，请在看板和甘特也加上这个间距。」
 *
 * ⇒ 断言写成「**三视图切换器行的上边缘**之差 ≤ 4px」（**不写死绝对像素**）
 * ⇒ 基准 = 列表视图（人拍板「以列表视图为准」）。
 *
 * ⚠️ **独立页**（`/pm/task`）实测：三个视图本来就齐（76 / 76 / 76）
 * ⇒ ⇒ 这条守住「别把留白加两次」。
 */
test.describe('三个视图的顶部留白一致（issue #682）', () => {
  test('独立页：三个视图的切换器行上边缘之差 ≤ 4px', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    const tops: number[] = [];
    for (const view of ['列表', '看板', '甘特'] as const) {
      await viewTab(page, view).click();
      await expect(
        page.locator('.ant-segmented').first(),
        `${view} 视图里没有切换器`,
      ).toBeVisible();
      const top = await page
        .locator('.ant-segmented')
        .first()
        .evaluate((element) => element.getBoundingClientRect().top);
      tops.push(Math.round(top));
    }

    const spread = Math.max(...tops) - Math.min(...tops);
    expect(
      spread,
      `三个视图的切换器行上边缘：${tops.join(' / ')} ⇒ 差了 ${spread}px`,
    ).toBeLessThanOrEqual(4);
  });
});

/**
 * **「切换器贴右」的口径**（issue #358 · **#661 改成新口径**）—— **实测像素**。
 *
 * ## 为什么要有它
 *
 * issue #282 留在 `TaskListView.tsx` 里那句「视觉上就是那一行的**最右**」当时被当成**做不到**：
 * ProTable 工具栏行**最右固定是 3 个图标**
 * （⟳ 刷新 · ⚙ 表格密度 · ⚙ 列设置 ⇒ 合计约 **88px**）
 * ⇒ ⇒ #358 把「最右」钉成「**齿轮左边**」（≈ 88px 量级）。
 *
 * ⇒ ⇒ **#661 推翻了这条**：ProTable 的 **`optionsRender`** 口子可以把切换器
 * **追加在那三个默认图标之后** ⇒ ⇒ 「最右」现在是**真的最右**
 * ⇒ ⇒ 像素口径改成「切换器右边缘 → 工具栏行右边缘 **≤ 24px**」。
 *
 * ## 量法（**量像素**，不是看类名）
 *
 * | 量 | 含义 |
 * | -- | ---- |
 * | `gapToRowRight` | **切换器右边缘 → 工具栏行右边缘** = 新口径的核心（≤ 24px） |
 * | `gapToIcons` | **那三个图标的右边缘 → 切换器左边缘** = 中间的间隔（应当只有一点） |
 * | `iconsWidth` | **那 3 个图标自己的宽度**（⟳ + ⚙ + ⚙） |
 * | `switcherFlushRight` | **工具栏行右边缘 → 切换器右边缘** = 0 ⇒ 切换器真的贴着右边 |
 *
 * ⚠️ **断言写带容差的量级**：ProComponents 升级可能改那几个图标的尺寸
 *    ⇒ 变太多就红 ⇒ 那说明 ProTable 变了 ⇒ **要重新评估口径**（而不是默默放过）。
 */
test.describe('任务页的视图切换器「贴右」口径（issue #358 · #661 新口径）', () => {
  test('切换器真正贴右：它在三个默认图标的右边、离工具栏行右边缘 ≤ 24px', async ({
    page,
  }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row').first(),
    ).toBeVisible();

    const measure = await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>(
        '.ant-pro-table-list-toolbar',
      );
      const right = document.querySelector<HTMLElement>(
        '.ant-pro-table-list-toolbar-right',
      );
      const segmented = right?.querySelector<HTMLElement>('.ant-segmented');
      const icons = document.querySelector<HTMLElement>(
        '.ant-pro-table-list-toolbar-setting-items',
      );
      const allItems = document.querySelectorAll(
        '.ant-pro-table-list-toolbar-setting-item',
      );
      if (!row || !right || !segmented || !icons) {
        throw new Error(
          '量不到：工具栏行 / 右半边 / 切换器 / 最右那几个图标，有一个不在',
        );
      }

      const rowRight = row.getBoundingClientRect().right;
      const switcherRight = segmented.getBoundingClientRect().right;
      const switcherLeft = segmented.getBoundingClientRect().left;

      /*
        ⚠️ **切换器也在一个 `.setting-item` 里**（`optionsRender` 的每一项都被包一层）
        ⇒ ⇒ 「那三个默认图标」= **不含切换器**的那些 `.setting-item`
        ⇒ ⇒ 它们的跨度要**自己**算（不能直接量整个容器 ⇒ 容器里现在还有切换器）。
      */
      const iconItems = Array.from(allItems).filter(
        (item) => !item.querySelector('.ant-segmented'),
      );
      const iconRects = iconItems.map((item) => item.getBoundingClientRect());
      const iconsLeft = Math.min(...iconRects.map((rect) => rect.left));
      const iconsRight = Math.max(...iconRects.map((rect) => rect.right));

      return {
        iconCount: iconItems.length,
        /** 切换器右边缘 → 工具栏行右边缘 */
        gapToRowRight: Math.round(rowRight - switcherRight),
        /** 那三个图标的右边缘 → 切换器左边缘（中间只隔一点） */
        gapToIcons: Math.round(switcherLeft - iconsRight),
        /** 那 3 个图标自己的宽度 */
        iconsWidth: Math.round(iconsRight - iconsLeft),
        /** 工具栏行右边缘 → 切换器右边缘（= 0 ⇒ 切换器真的贴着右边） */
        switcherFlushRight: Math.round(rowRight - switcherRight),
      };
    });

    // 把实测数字打出来（PR 正文引的就是它）
    console.log(
      `[issue #661] 切换器右边：到工具栏行右边缘 ${measure.gapToRowRight}px` +
        ` · 与那 3 个图标间隔 ${measure.gapToIcons}px` +
        ` · 那 3 个图标自己 ${measure.iconsWidth}px` +
        ` · 切换器贴着右边（差 ${measure.switcherFlushRight}px）`,
    );

    // ① 那 3 个默认图标都在（⟳ 刷新 · ⚙ 表格密度 · ⚙ 列设置）
    //    ⇒ 「最右」的上限没被拆掉（有人改 ProTable 的 options ⇒ 这里会红）
    expect(
      measure.iconCount,
      '工具栏行最右的默认图标不是 3 个 ⇒ ProTable 的 options 被改了 ⇒ 口径要重新评估',
    ).toBe(3);

    // ② ⭐ **新口径**：切换器离工具栏行右边缘 **≤ 24px**（旧口径是 60~120px 的「88px 量级」）
    expect(
      measure.gapToRowRight,
      `切换器离工具栏行右边缘 ${measure.gapToRowRight}px ⇒ 不在「≤24px」上了` +
        '（要么切换器挪了位，要么最右那几个图标变了）',
    ).toBeLessThanOrEqual(24);
    expect(
      measure.gapToRowRight,
      `切换器离工具栏行右边缘 ${measure.gapToRowRight}px ⇒ 它跑到行外去了`,
    ).toBeGreaterThanOrEqual(-1);

    // ③ 那 3 个图标自己的宽度也在同一个量级（≈88px）
    expect(
      measure.iconsWidth,
      `那 3 个图标只有 ${measure.iconsWidth}px 宽 ⇒ 不是「约 88px」了`,
    ).toBeGreaterThanOrEqual(60);
    expect(
      measure.iconsWidth,
      `那 3 个图标有 ${measure.iconsWidth}px 宽 ⇒ 不是「约 88px」了`,
    ).toBeLessThanOrEqual(120);

    // ④ 切换器**紧挨着**那 3 个图标（中间只有一点间隔 ⇒ 它才是「贴右」）
    expect(
      measure.gapToIcons,
      `切换器与那 3 个图标间隔 ${measure.gapToIcons}px ⇒ 中间夹了别的东西 ⇒ 它不贴右`,
    ).toBeLessThanOrEqual(24);
    expect(
      measure.gapToIcons,
      `切换器与那 3 个图标间隔 ${measure.gapToIcons}px ⇒ 图标跑到切换器右边去了`,
    ).toBeGreaterThanOrEqual(-1);

    // ⑤ 切换器**是那一行最靠右的东西**（右边只剩容器自己的内边距 ⇒ ≤ 24px）
    expect(
      Math.abs(measure.switcherFlushRight),
      `切换器右边缘离工具栏行右边缘 ${measure.switcherFlushRight}px ⇒ 它不是最右`,
    ).toBeLessThanOrEqual(24);
  });
});

/**
 * **看板 / 甘特的白底卡片**（issue #277）。
 *
 * 人 2026-12-04 的原话：「看板和甘特这两个界面，我觉得应该像列表界面一样，有一个背景，
 * 现在这两个界面是没有白色背景的」。
 *
 * 钉死三件事：
 * 1. 看板 / 甘特各有一张 **`ProCard`**（`.ant-pro-card`）
 *    ⇒ 白底不是「页面灰底透出来」，而是真有一张卡；
 * 2. 那张卡的**背景色与圆角跟列表视图那张卡一样**
 *    ⇒ 「同款同源」（同一个组件提供的），不是手写 `bg-white` 模仿的；
 * 3. 白底**不透明**（`transparent` / `rgba(0, 0, 0, 0)` 都算没有白底）。
 */

/** 量一张卡片长什么样（背景色 / 圆角）；量不到 ⇒ null。 */
async function cardLook(
  page: Page,
  selector: string,
): Promise<{ background: string; radius: string } | null> {
  return page.evaluate((sel) => {
    const element = document.querySelector(sel) as HTMLElement | null;
    if (!element) return null;
    const style = window.getComputedStyle(element);
    return {
      background: style.backgroundColor,
      radius: style.borderTopLeftRadius,
    };
  }, selector);
}

/** 「透明」= 没有白底（灰底直接透出来）。 */
function isTransparent(background: string): boolean {
  return (
    background === 'transparent' ||
    background === 'rgba(0, 0, 0, 0)' ||
    background === ''
  );
}

test.describe('看板 / 甘特的白底卡片（issue #277）', () => {
  test('看板：有一张与列表视图同款的白底卡片', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 列表视图那张卡（ProTable 内部的 ProCard）—— 当尺子
    const listLook = await cardLook(page, '.ant-pro-table .ant-pro-card');
    expect(listLook).not.toBeNull();
    expect(isTransparent(listLook?.background ?? '')).toBe(false);

    // 切到看板
    await viewTab(page, '看板').click();

    // 有一张 ProCard（白底是 ProCard 给的，不是页面底色透出来）
    const card = page.getByTestId('task-view-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/ant-pro-card/);

    const boardLook = await cardLook(page, '[data-testid="task-view-card"]');
    expect(boardLook).not.toBeNull();
    // 白底不透明
    expect(isTransparent(boardLook?.background ?? '')).toBe(false);
    // 与列表视图**同一张卡的观感**（同款同源 ⇒ 背景色与圆角都一致）
    expect(boardLook?.background).toBe(listLook?.background);
    expect(boardLook?.radius).toBe(listLook?.radius);
  });

  test('甘特：有一张与列表视图同款的白底卡片（图表没被挤坏）', async ({
    page,
  }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    const listLook = await cardLook(page, '.ant-pro-table .ant-pro-card');
    expect(listLook).not.toBeNull();

    // 切到甘特
    await viewTab(page, '甘特').click();

    const card = page.getByTestId('task-view-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/ant-pro-card/);

    const ganttLook = await cardLook(page, '[data-testid="task-view-card"]');
    expect(ganttLook).not.toBeNull();
    expect(isTransparent(ganttLook?.background ?? '')).toBe(false);
    expect(ganttLook?.background).toBe(listLook?.background);
    expect(ganttLook?.radius).toBe(listLook?.radius);

    // ⚠️ **甘特图本身要能铺开**（卡的内边距不许把图表挤坏）
    //    —— 没有可排期任务时甘特图不挂载 ⇒ 这条只在有数据时断言
    const chartBox = page.locator('[data-testid="pm-gantt-box"]');
    if ((await chartBox.count()) > 0) {
      await expect(chartBox).toBeVisible();
      const chartHeight = await chartBox.evaluate(
        (element) => element.clientHeight,
      );
      expect(chartHeight).toBeGreaterThan(100);
    }
  });
});


/**
 * **三个视图的切换器横向位置一致**（issue #693）—— **实测像素**。
 *
 * 人 2026-12-29 原话：「现在列表视图每次切换到甘特和看板，都会向右移动1-2个px，
 * 应该是看板和甘特视图的按钮距离右边有很小的空隙。」
 *
 * ## 根因（实测）
 *
 * 列表视图的切换器被 ProComponents 包在 `.ant-pro-table-list-toolbar-setting-item` 里
 * ⇒ 那个 class 有 **`marginInline: 4px`** ⇒ 切换器离右边缘**多 4px**；
 * 看板 / 甘特的切换器（`ProCard` 的 `extra` / 自己的标题行）**没有**这层包裹
 * ⇒ 右边距 0 ⇒ ⇒ 切视图时按钮**往右跳 4px**（肉眼约 1~2px）。
 *
 * ⇒ 人拍板 **方案 A**：**给看板 / 甘特补 4px**（以列表为基准）⇒ 现在三者**完全重合**。
 *
 * ⚠️ 断言写成「**三视图切换器右边缘 x 坐标之差 ≤ 1px**」（**不写死绝对像素**）。
 */
test.describe('三个视图的切换器横向一致（issue #693）', () => {
  test('独立页：三个视图的切换器右边缘之差 ≤ 1px', async ({ page }) => {
    await setupWorkspace(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    const rights: number[] = [];
    for (const view of ['列表', '看板', '甘特'] as const) {
      await viewTab(page, view).click();
      await expect(
        page.locator('.ant-segmented').first(),
        `${view} 视图里没有切换器`,
      ).toBeVisible();
      const right = await page
        .locator('.ant-segmented')
        .first()
        .evaluate((element) => element.getBoundingClientRect().right);
      rights.push(Math.round(right));
    }

    const spread = Math.max(...rights) - Math.min(...rights);
    expect(
      spread,
      `三个视图的切换器右边缘：${rights.join(' / ')} ⇒ 差了 ${spread}px`,
    ).toBeLessThanOrEqual(1);
  });
});
