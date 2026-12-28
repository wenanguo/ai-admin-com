import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage } from './helpers';

/**
 * **任务列表横向滚动时「ID」与「任务标题」两列固定在左侧**（issue #628）。
 *
 * 人 2026-12-24 的原话：
 * 「任务列表中 向右滑动，固定ID 和 任务标题 两列不滑动」
 *
 * ⇒ 钉死**行为**（不是「代码里写了 fixed」）：
 *
 * 1. 横向滚到最右，「ID」与「任务标题」两列**仍在视口左缘**（钉住了）；
 * 2. 滚动前后的**位置一样**（⇒ 真的固定，不是「恰好在左边」）；
 * 3. 其余列**照旧跟着滑**（⇒ 只固定了这两列，不是整张表都钉住）。
 *
 * ⚠️ **视口故意弄窄**：表格撑得比容器宽 ⇒ 才会真的横向滚动
 *    （不窄的话表格放得下，就没有「滚」这回事，测不到东西）。
 *
 * ⚠️ **antd 的 `fixed` 列必须配 `scroll.x` 才有粘性效果** ⇒ 表格的
 *    `scroll={{ x: 'max-content' }}` 是前提（见 `TaskListView`）。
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

/** 一条任务（形状对齐后端的 TaskOut） */
function taskRow(id: number, title: string): Record<string, unknown> {
  return {
    id,
    project_id: 1,
    milestone_id: null,
    parent_id: null,
    title,
    description: '',
    type_code: 'feature',
    status_code: 'todo',
    priority_code: 'P1',
    estimate_hours: 3,
    actual_hours: null,
    assignee_id: 1,
    reporter_id: 2,
    start_date: null,
    due_date: null,
    sort_order: 0,
    created_via_code: 'manual',
    assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
    reporter_by: { id: 2, name: '李四', username: 'lisi' },
  };
}

const listEnvelope = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      taskRow(1, '部署服务'),
      taskRow(2, '写文档'),
      taskRow(3, '部署脚本'),
    ],
    total: 3,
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
          items: [{ id: 1, name: 'AIPM 核心项目' }],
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

/** 横向滚动的容器（表格里那个能横向滚的元素）。 */
async function scrollTableToRight(page: Page): Promise<{
  scrollWidth: number;
  clientWidth: number;
  scrollLeft: number;
} | null> {
  return page.evaluate(() => {
    const table = document.querySelector('.ant-table');
    const scroller = table
      ? [
          ...table.querySelectorAll('*'),
        ].find((element) => element.scrollWidth > element.clientWidth + 10)
      : undefined;
    if (!scroller) return null;
    scroller.scrollLeft = scroller.scrollWidth;
    return {
      scrollWidth: scroller.scrollWidth,
      clientWidth: scroller.clientWidth,
      scrollLeft: scroller.scrollLeft,
    };
  });
}

/** 滚回最左。 */
async function scrollTableToLeft(page: Page): Promise<void> {
  await page.evaluate(() => {
    const table = document.querySelector('.ant-table');
    const scroller = table
      ? [
          ...table.querySelectorAll('*'),
        ].find((element) => element.scrollWidth > element.clientWidth + 10)
      : undefined;
    if (scroller) scroller.scrollLeft = 0;
  });
  await page.waitForTimeout(300);
}

/** 表头「ID」那一格（固定列 ⇒ antd 会单独渲染一份）。 */
function idHeader(page: Page) {
  return page.locator('.ant-table-thead th', { hasText: 'ID' }).first();
}

/** 表头「任务标题」那一格。 */
function titleHeader(page: Page) {
  return page.locator('.ant-table-thead th', { hasText: '任务标题' }).first();
}

test.describe('任务列表固定「ID」与「任务标题」两列（issue #628）', () => {
  test.beforeEach(async ({ page }) => {
    await setupTaskPage(page);
    // ⚠️ 视口**故意弄窄**：表格撑得比容器宽 ⇒ 才会真的横向滚动
    await page.setViewportSize({ width: 900, height: 900 });
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));
    await expect(
      page.locator('.ant-table-tbody tr.ant-table-row'),
    ).toHaveCount(3);
  });

  test('横向滚到最右：ID 与任务标题仍钉在左缘，位置不动', async ({ page }) => {
    // 确认表格**真的**能横向滚（否则下面就没意义了）
    const scrolled = await scrollTableToRight(page);
    expect(scrolled, '表格应该能横向滚动（视口故意弄窄了）').not.toBeNull();
    if (!scrolled) throw new Error('表格应该能横向滚动');
    expect(scrolled.scrollWidth).toBeGreaterThan(scrolled.clientWidth);
    expect(scrolled.scrollLeft).toBeGreaterThan(0);

    /*
      ⚠️ **基准是「表格容器的左缘」，不是视口的 0**：
      页面有左侧菜单 ⇒ 表格的左缘在 x ≈ 242；
      而且 antd 的行**选择列**（左侧那个勾选框）**也是固定列** ⇒
      「ID」列排在它右边 ⇒ 它的 x = 表格左缘 + 选择列宽度。
      ⇒ 基准取**选择列**的 x（它在最左 ⇒ 它的位置就是表格左缘）。
    */
    const anchorHeader = page
      .locator('.ant-table-thead th.ant-table-selection-column')
      .first();
    const anchorBox = await anchorHeader.boundingBox();
    expect(anchorBox, '表头要有行选择列（固定列的最左一列）').not.toBeNull();
    if (!anchorBox) throw new Error('表头没有行选择列');
    const tableLeft = anchorBox.x;

    const idBox = await idHeader(page).boundingBox();
    const titleBox = await titleHeader(page).boundingBox();
    expect(idBox, '「ID」列要有布局盒').not.toBeNull();
    expect(titleBox, '「任务标题」列要有布局盒').not.toBeNull();
    if (!idBox || !titleBox) throw new Error('固定列没有布局盒');

    // 两列都在**表格左缘附近**（ID 在选择列右边 ⇒ 容差放宽到「紧邻左缘」）
    expect(
      idBox.x,
      '「ID」列要钉在表格左缘（横向滚到底后仍在那儿）',
    ).toBeLessThan(tableLeft + 120);
    expect(
      titleBox.x,
      '「任务标题」列要钉在表格左缘（横向滚到底后仍在那儿）',
    ).toBeLessThan(tableLeft + 320);

    // 滚回最左 ⇒ 两列**位置一样**（⇒ 真的固定，不是「恰好在左边」）
    await scrollTableToLeft(page);
    const idBoxAfter = await idHeader(page).boundingBox();
    const titleBoxAfter = await titleHeader(page).boundingBox();
    expect(idBoxAfter, '「ID」列要有布局盒').not.toBeNull();
    expect(titleBoxAfter, '「任务标题」列要有布局盒').not.toBeNull();
    if (!idBoxAfter || !titleBoxAfter) throw new Error('固定列没有布局盒');
    expect(idBoxAfter.x).toBeCloseTo(idBox.x, 0);
    expect(titleBoxAfter.x).toBeCloseTo(titleBox.x, 0);
  });

  test('其余列照旧跟着滑（不是整张表都钉住）', async ({ page }) => {
    // 找一个**不固定**的列（「所属项目」/「状态」……）
    const otherHeader = page
      .locator('.ant-table-thead th', { hasText: '负责人' })
      .first();
    const before = await otherHeader.boundingBox();
    expect(before, '「负责人」列要有布局盒').not.toBeNull();

    await scrollTableToRight(page);
    await page.waitForTimeout(300);

    const after = await otherHeader.boundingBox();
    expect(after, '「负责人」列要有布局盒').not.toBeNull();
    if (!before || !after) throw new Error('列没有布局盒');
    // 横向滚动 ⇒ 它的 x 变了（跟着滑走了）
    expect(
      Math.abs(after.x - before.x),
      '「负责人」列应该跟着横向滚动走（只固定 ID / 任务标题两列）',
    ).toBeGreaterThan(20);
  });
});
