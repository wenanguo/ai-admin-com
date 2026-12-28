import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage } from './helpers';

/**
 * **任务列表 = 树形表格**（issue #562）的前端闭环，接口全部拦截。
 *
 * 第 4 个「树视图」**没了** ⇒ 树结构**并进列表视图** ⇒ 这里钉死：
 *
 * 1. 列表视图按 `parent_id` **分层渲染**（子任务缩进挂在父任务行下面，**默认全部展开**）；
 * 2. **点箭头可收起 / 展开**；
 * 3. **切换器只有三个选项**（列表 / 看板 / 甘特 ⇒ **没有「树」**）；
 * 4. 旧深链接 **`?view=tree` 兜底落「列表」**（不报错、不白屏）；
 * 5. **树形表格不分页**（分页器只数根节点却渲染整棵树 ⇒ 会数错）；
 * 6. **孤儿任务有提示**（不静默）。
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
function taskRow(
  id: number,
  title: string,
  parentId: number | null,
): Record<string, unknown> {
  return {
    id,
    project_id: 1,
    milestone_id: null,
    parent_id: parentId,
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

/**
 * 四条任务：**根 → 子 → 孙**（三层）+ 一个**孤儿**（父任务不存在）。
 *
 * ⚠️ 孤儿用 `parent_id = 999` ⇒ 它**当根**显示 + **有提示**（不静默）。
 */
const TASKS = [
  taskRow(1, '根任务', null),
  taskRow(2, '子任务', 1),
  taskRow(3, '孙任务', 2),
  taskRow(4, '孤儿任务', 999),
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

/** 列表里的任务行（树形表格的行） */
function treeRows(page: Page): Locator {
  return page.locator('.ant-table-tbody tr.ant-table-row');
}

/** 每一行的标题（按 DOM 顺序） */
async function rowTitles(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
    ).map(
      (row) =>
        row
          .querySelector('[data-role="task-tree-title"]')
          ?.textContent?.trim() ?? '',
    ),
  );
}

test.describe('任务列表的树形结构（issue #562）', () => {
  test.beforeEach(async ({ page }) => {
    await setupTaskPage(page);
  });

  test('列表按父子层级渲染：子任务缩进挂在父任务行下面，默认全部展开', async ({
    page,
  }) => {
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect
      .poll(async () => (await rowTitles(page)).join('|'))
      .toBe('根任务|子任务|孙任务|孤儿任务');

    // 渲染层级：根 = 1 · 子 = 2 · 孙 = 3 · 孤儿（当根）= 1
    await expect
      .poll(async () =>
        page.evaluate(() =>
          Array.from(
            document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
          ).map((row) => row.getAttribute('data-level')),
        ),
      )
      .toEqual(['1', '2', '3', '1']);

    // 缩进：子任务比父任务多缩进一层（标题列里的缩进占位）
    const indents = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.ant-table-tbody tr.ant-table-row')).map(
        (row) =>
          row
            .querySelector('[data-role="task-tree-indent"]')
            ?.getAttribute('style') ?? '',
      ),
    );
    expect(indents[0]).toContain('width: 0px');
    expect(indents[1]).toContain('width: 24px');
    expect(indents[2]).toContain('width: 48px');
  });

  test('点箭头 ⇒ 收起 / 展开子任务', async ({ page }) => {
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect.poll(async () => (await rowTitles(page)).length).toBe(4);

    // 根任务那一行的箭头 ⇒ 收起 ⇒ 它的后代都收起来
    // ⚠️ 图标与里程碑列表同款（issue #609）：展开 = `-` 方框 · 收起 = `+` 方框
    const toggleIcon = () =>
      page
        .locator('[data-role="task-tree-toggle-icon"] .anticon')
        .first()
        .getAttribute('aria-label');
    await expect.poll(toggleIcon).toBe('minus-square');
    await page.locator('[data-testid="task-tree-toggle"]').first().click();

    await expect
      .poll(async () => (await rowTitles(page)).join('|'))
      .toBe('根任务|孤儿任务');
    await expect.poll(toggleIcon).toBe('plus-square');

    // 再点一下 ⇒ 展开回来
    await page.locator('[data-testid="task-tree-toggle"]').first().click();
    await expect
      .poll(async () => (await rowTitles(page)).join('|'))
      .toBe('根任务|子任务|孙任务|孤儿任务');
    await expect.poll(toggleIcon).toBe('minus-square');
  });

  test('切换器只有三个选项（列表 / 看板 / 甘特）—— 没有「树」', async ({
    page,
  }) => {
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    const labels = await page
      .locator('.ant-segmented-item')
      .allTextContents();
    expect(labels.map((label) => label.trim())).toEqual([
      '列表',
      '看板',
      '甘特',
    ]);
  });

  test('旧深链接 ?view=tree ⇒ 兜底落「列表」（不报错、不白屏）', async ({
    page,
  }) => {
    await gotoModulePage(page, '/pm/task?view=tree', page.getByText('任务管理'));

    // 表格照旧渲染（树形列表）
    await expect
      .poll(async () => (await rowTitles(page)).join('|'))
      .toBe('根任务|子任务|孙任务|孤儿任务');
    // 选中项 = 列表
    await expect(
      page.locator('.ant-segmented-item-selected'),
    ).toHaveText('列表');
  });

  test('树形表格不分页（没有分页器）', async ({ page }) => {
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect.poll(async () => treeRows(page).count()).toBe(4);
    await expect(page.locator('.ant-pagination')).toHaveCount(0);
  });

  test('孤儿任务当根显示 + 有提示（不静默）', async ({ page }) => {
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect(page.getByTestId('task-tree-orphan-warning')).toBeVisible();
  });

  test('横向滚动后：标题列（固定列）里的展开/收起按钮仍能点', async ({
    page,
  }) => {
    /*
      ⚠️ **issue #628**：「ID」与「任务标题」两列固定在左侧 ⇒
      「任务标题」列里的**展开 / 收起按钮**落在**固定列**里 ⇒
      ⇒ 横向滚动之后它还得**看得见、点得动**（不是被盖住 / 不是点不到）。

      ⇒ 视口故意弄窄（表格撑得比容器宽 ⇒ 真的会横向滚）。
    */
    await page.setViewportSize({ width: 900, height: 900 });
    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));

    await expect.poll(async () => (await rowTitles(page)).length).toBe(4);

    // 滚到最右
    const scrolled = await page.evaluate(() => {
      const table = document.querySelector('.ant-table');
      const scroller = table
        ? [
            ...table.querySelectorAll('*'),
          ].find((element) => element.scrollWidth > element.clientWidth + 10)
        : undefined;
      if (!scroller) return null;
      scroller.scrollLeft = scroller.scrollWidth;
      return { scrollLeft: scroller.scrollLeft };
    });
    expect(scrolled, '表格应该能横向滚动').not.toBeNull();

    // 固定列里的展开 / 收起按钮**还在**（固定列跟着滚动容器走 ⇒ 位置不变）
    const toggle = page.locator('[data-testid="task-tree-toggle"]').first();
    await expect(toggle).toBeVisible();

    // 且**点得动**（点完子任务收起来）
    await toggle.click();
    await expect
      .poll(async () => (await rowTitles(page)).join('|'))
      .toBe('根任务|孤儿任务');
  });
});
