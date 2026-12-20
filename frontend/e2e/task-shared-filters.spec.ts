import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  mainContent,
  setupModulePage,
} from './helpers';

/**
 * **搜索与筛选跨视图共享**（issue #418）的前端闭环，接口全部拦截。
 *
 * 覆盖验收标准逐条：
 * 1. 列表里搜一句话 ⇒ 切到甘特，**搜索框里那句话还在**，且甘特只画这批；
 * 2. 列表里按状态筛 ⇒ 切到甘特，**筛选面板里「状态=进行中」还在**，且甘特只画这批；
 * 3. 甘特能直接搜标题 / 按 状态·优先级·任务类型·所属项目·处理人 筛选
 *    ⇒ 用的是**与列表同一个**筛选面板（同一个组件、同一份状态）；
 * 4. **列表里的行集合 == 甘特里的条形集合**（同一份 `filterTasks` 结果）；
 * 5. 甘特工具栏原来的「按项目筛选」下拉**没有了**（能力并进面板的「所属项目」）；
 * 6. 甘特 → 列表 → 看板来回切，筛选条件始终保留；
 * 7. **刷新页面后条件仍在**（落在 URL 上）。
 */

const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';
/** 列表页「负责人」的远程搜索用（不拦 ⇒ 打到真实后端 ⇒ 401 ⇒ 登出） */
const USER_LIST_URL = '**/api/v1/system/user/list**';

const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
  buttons: [],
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

const taskStatusDictResponse = dictDataResponse([
  { dict_label: '待规划', dict_value: 'backlog', list_class: 'default' },
  { dict_label: '待办', dict_value: 'todo', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '阻塞', dict_value: 'blocked', list_class: 'warning' },
  { dict_label: '评审', dict_value: 'review', list_class: 'primary' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
]);

const taskTypeDictResponse = dictDataResponse([
  { dict_label: '功能', dict_value: 'feature', list_class: 'primary' },
]);

const priorityDictResponse = dictDataResponse([
  { dict_label: '紧急', dict_value: 'P0', list_class: 'danger' },
  { dict_label: '普通', dict_value: 'P1', list_class: 'default' },
]);

/** 一条任务的数据（形状对齐后端的 TaskOut） */
function taskRow(row: {
  id: number;
  title: string;
  status_code: string;
  project_id?: number;
  priority_code?: string;
  type_code?: string;
  start_date?: string | null;
  due_date?: string | null;
}): Record<string, unknown> {
  return {
    id: row.id,
    project_id: row.project_id ?? 1,
    milestone_id: 11,
    parent_id: null,
    title: row.title,
    description: '需求评审通过后交付',
    type_code: row.type_code ?? 'feature',
    status_code: row.status_code,
    priority_code: row.priority_code ?? 'P1',
    estimate_hours: 8,
    actual_hours: null,
    assignee_id: 1,
    reporter_id: 2,
    reviewers: null,
    labels: null,
    start_date: row.start_date ?? null,
    due_date: row.due_date ?? null,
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
 * 四条任务：**全部带计划起止日期** ⇒ 四条都能画进甘特。
 *
 * ⚠️ 「全部有日期」是刻意的：验收标准第 4 条要比较
 *    「列表里的行集合 == 甘特里的条形集合」⇒ 缺日期的任务画不出条形
 *    ⇒ 会让两个集合天然不等（那是「画不出来」，不是「筛掉了」）。
 */
const TASKS = [
  taskRow({
    id: 31,
    title: '梳理需求清单',
    status_code: 'in_progress',
    priority_code: 'P0',
    start_date: '2026-11-02',
    due_date: '2026-11-06',
  }),
  taskRow({
    id: 32,
    title: '搭建脚手架',
    status_code: 'in_progress',
    priority_code: 'P1',
    start_date: '2026-11-05',
    due_date: '2026-11-16',
  }),
  taskRow({
    id: 33,
    title: '输出需求规格说明书',
    status_code: 'todo',
    priority_code: 'P0',
    start_date: '2026-11-10',
    due_date: '2026-11-20',
  }),
  taskRow({
    id: 34,
    title: '初始化仓库',
    status_code: 'done',
    project_id: 2,
    start_date: '2026-11-11',
    due_date: '2026-11-18',
  }),
];

const listEnvelope = {
  code: 0,
  msg: '查询成功',
  data: {
    items: TASKS,
    total: TASKS.length,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 装好受控页面（登录态 + 菜单 + 任务/项目/里程碑列表 + 字典） */
async function setupTaskPage(page: Page): Promise<void> {
  await setupModulePage(page, {
    menus: [taskMenu],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: TASK_LIST_URL,
    listBody: listEnvelope,
  });

  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: {
          items: [
            { id: 1, name: 'AIPM 核心项目' },
            { id: 2, name: '第二个项目' },
          ],
          total: 2,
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
      body: JSON.stringify({
        code: 0,
        msg: 'ok',
        data: {
          items: [{ id: 11, name: 'M1 需求' }],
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

  /*
    字典：兜底先注册、具体的后注册（Playwright 里**后注册的先匹配**）
    ⇒ 状态字典拿到真正的中文标签。
  */
  await page.route(DICT_DATA_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(dictDataResponse([])),
    }),
  );
  await page.route('**/api/v1/system/dict/data/info/module_pm_task_status**', (
    route,
  ) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskStatusDictResponse),
    }),
  );
  await page.route('**/api/v1/system/dict/data/info/module_pm_task_type**', (
    route,
  ) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskTypeDictResponse),
    }),
  );
  await page.route('**/api/v1/system/dict/data/info/module_pm_priority**', (
    route,
  ) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(priorityDictResponse),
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

/** 视图切换器（Segmented）里的某一项 */
function viewTab(page: Page, label: string): Locator {
  return page.locator('.ant-segmented-item', { hasText: label }).first();
}

/** 搜索框里的文本（当前视图的那个） */
function searchInput(page: Page): Locator {
  return page.getByTestId('task-search-input').locator('input');
}

/** 甘特上的某条任务条（叶子行） */
function ganttBar(page: Page, taskId: number): Locator {
  return page.locator(`.gantt_task_line[data-task-id="t-${taskId}"]`);
}

/**
 * 列表里当前可见的任务标题。
 *
 * ⚠️ **取第 2 列**（第 1 列是「ID」⇒ 拿到的是 `31` 而不是标题）。
 *
 * ⚠️ **在页面里一次取完**（`evaluate`）——
 *    分成「先 count 再逐个读」的话，中间表格可能刚好重渲染
 *    （筛完只剩 2 行、但 count 拿到的是 4）⇒ 读到第 3 行时会**一直等**
 *    ⇒ 整条用例超时。
 */
async function listRowTitles(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
    ).map((row) => {
      /*
        ⚠️ **要把勾选列排除掉**（issue #472）：任务列表现在有多选
        ⇒ 第一格是 `.ant-table-selection-column`（勾选框）
        ⇒ 不排除的话「按列序号取标题」会取到 **ID 列**。
        ⇒ 只按「不是勾选列」过滤，列的相对顺序不变。
      */
      const cells = Array.from(row.querySelectorAll('td')).filter(
        (cell) => !cell.classList.contains('ant-table-selection-column'),
      );
      const cell = cells[1];
      return (cell?.textContent ?? '').trim();
    }),
  );
}

/**
 * 甘特上画出来的任务条标题。
 *
 * ⚠️ **只认时间轴上的任务条**（`.gantt_bars_area` 里 `data-task-id` 以
 *    `t-` 开头的那些）——
 *    dhtmlx 也会给「项目分组 / 里程碑分组」画条（`p-` / `m-` 开头）
 *    ⇒ 不筛掉它们的话，集合里会混进「AIPM 核心项目」这种分组名。
 *
 * ⚠️ **在页面里一次取完**（理由同 `listRowTitles`）。
 */
async function ganttBarTitles(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '.gantt_bars_area .gantt_task_line[data-task-id^="t-"]',
      ),
    ).map((bar) => (bar.textContent ?? '').trim()),
  );
}

test.describe('搜索与筛选跨视图共享（issue #418）', () => {
  test('列表里搜一句话 ⇒ 切到甘特，那句话还在且甘特只画这批', async ({
    page,
  }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 在列表里搜「需求」
    await searchInput(page).fill('需求');
    await page.getByTestId('task-search-button').click();

    // 列表只剩命中的两条
    await expect
      .poll(async () => (await listRowTitles(page)).sort())
      .toEqual(['梳理需求清单', '输出需求规格说明书']);

    // 切到甘特
    await viewTab(page, '甘特').click();
    await expect(page.locator('.gantt_container')).toBeVisible();

    // ⚠️ **搜索框里那句话还在**（验收标准第 1 条）
    await expect(searchInput(page)).toHaveValue('需求');

    // ⚠️ 甘特只画这批（不是全部）
    //    ⚠️ **用 poll 等**（不是读一次就比）——甘特重画条形要时间
    //    ⇒ CI 慢的时候「读一次」会读到**旧的一批**（甚至一条都没画）
    await expect
      .poll(async () => (await ganttBarTitles(page)).sort())
      .toEqual(['梳理需求清单', '输出需求规格说明书']);
  });

  test('列表里按状态筛 ⇒ 切到甘特，面板里「状态=进行中」还在且甘特只画这批', async ({
    page,
  }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 打开筛选面板 ⇒ 选状态「进行中」⇒ 确定
    await page.getByTestId('task-filter-button').click();
    await page.getByTestId('filter-status').locator('.ant-select').click();
    await page.locator('.ant-select-item-option', { hasText: '进行中' }).click();
    await page.getByTestId('filter-apply').click();

    // 列表只剩两条「进行中」
    await expect
      .poll(async () => (await listRowTitles(page)).sort())
      .toEqual(['搭建脚手架', '梳理需求清单']);

    // 切到甘特
    await viewTab(page, '甘特').click();
    await expect(page.locator('.gantt_container')).toBeVisible();

    // ⚠️ **筛选面板里「状态=进行中」还在**（验收标准第 2 条）
    await page.getByTestId('task-filter-button').click();
    await expect(page.getByTestId('filter-status')).toContainText('进行中');
    await page.keyboard.press('Escape');

    // ⚠️ 甘特只画这批（⚠️ **用 poll 等**重画完 —— 见上面那条的注释）
    await expect
      .poll(async () => (await ganttBarTitles(page)).sort())
      .toEqual(['搭建脚手架', '梳理需求清单']);
  });

  test('甘特工具栏有同款搜索 + 筛选面板，且没有「按项目筛选」下拉', async ({
    page,
  }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task?view=gantt', page.locator('.gantt_container'));

    // ⚠️ **与列表同一个**工具栏（同一个组件 ⇒ 同样的 testid）
    await expect(page.getByTestId('task-search-input')).toHaveCount(1);
    await expect(page.getByTestId('task-search-button')).toHaveCount(1);
    await expect(page.getByTestId('task-filter-button')).toHaveCount(1);

    // 筛选面板的五个字段都在（与列表同一个面板）
    await page.getByTestId('task-filter-button').click();
    for (const field of [
      'filter-status',
      'filter-priority',
      'filter-type',
      'filter-project',
      'filter-assignee',
    ]) {
      await expect(page.getByTestId(field)).toBeVisible();
    }

    // ⚠️ **「按项目筛选」下拉没有了**（验收标准第 5 条）
    //    ⇒ 那个能力并进了面板里的「所属项目」
    await expect(
      mainContent(page).getByPlaceholder('按项目筛选'),
    ).toHaveCount(0);
  });

  test('列表里看到的行集合 == 甘特里画出来的条形集合（同一份过滤结果）', async ({
    page,
  }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    // 按状态筛「进行中」
    await page.getByTestId('task-filter-button').click();
    await page.getByTestId('filter-status').locator('.ant-select').click();
    await page.locator('.ant-select-item-option', { hasText: '进行中' }).click();
    await page.getByTestId('filter-apply').click();

    // ⚠️ **先等列表筛完**（点完「确定」之后表格要重渲染）
    //    ⇒ 读一次就比会拿到**旧数据**（CI 慢 ⇒ 必红）
    await expect
      .poll(async () => (await listRowTitles(page)).sort())
      .toEqual(['搭建脚手架', '梳理需求清单']);
    const listTitles = (await listRowTitles(page)).sort();

    await viewTab(page, '甘特').click();
    await expect(page.locator('.gantt_container')).toBeVisible();
    // ⚠️ **同样用 poll 等**甘特把条形画完
    await expect
      .poll(async () => (await ganttBarTitles(page)).sort())
      .toEqual(listTitles);
  });

  test('甘特 → 列表 → 看板来回切，筛选条件始终保留', async ({ page }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task?view=gantt', page.locator('.gantt_container'));

    // 在**甘特**里搜一句话
    await searchInput(page).fill('脚手架');
    await page.getByTestId('task-search-button').click();
    await expect
      .poll(async () => ganttBarTitles(page))
      .toEqual(['搭建脚手架']);

    // 切到列表
    await viewTab(page, '列表').click();
    await expect(searchInput(page)).toHaveValue('脚手架');
    await expect
      .poll(async () => (await listRowTitles(page)).sort())
      .toEqual(['搭建脚手架']);

    // 切到看板
    await viewTab(page, '看板').click();
    await expect(searchInput(page)).toHaveValue('脚手架');
    await expect(page.locator('[data-task-id="32"]')).toBeVisible();
    // 只剩这一张卡片
    await expect(page.locator('[data-task-id]')).toHaveCount(1);

    // 再切回甘特 ⇒ 条件仍在
    await viewTab(page, '甘特').click();
    await expect(searchInput(page)).toHaveValue('脚手架');
  });

  test('刷新页面后条件仍在（落在 URL 上）', async ({ page }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await searchInput(page).fill('需求');
    await page.getByTestId('task-search-button').click();

    // ⚠️ 条件落在 URL 上
    await expect.poll(() => new URL(page.url()).searchParams.get('title')).toBe(
      '需求',
    );

    // 刷新
    await page.reload();
    await expect(page.locator('.ant-table-tbody tr.ant-table-row').first()).toBeVisible();

    // ⚠️ **刷新后条件仍在**（验收标准第 7 条）
    await expect(searchInput(page)).toHaveValue('需求');
    await expect
      .poll(async () => (await listRowTitles(page)).sort())
      .toEqual(['梳理需求清单', '输出需求规格说明书']);
  });

  test('切视图时 URL 上的 view 与筛选参数都在', async ({ page }) => {
    await setupTaskPage(page);
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await searchInput(page).fill('需求');
    await page.getByTestId('task-search-button').click();

    await viewTab(page, '甘特').click();

    // ⚠️ **写回筛选条件时必须保留 view**（不然切视图就把条件弄丢了）
    await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe(
      'gantt',
    );
    await expect.poll(() => new URL(page.url()).searchParams.get('title')).toBe(
      '需求',
    );
  });
});
