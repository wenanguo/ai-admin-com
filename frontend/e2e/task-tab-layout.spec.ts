import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * **任务页的布局守卫**（issue #306）—— 「只有一个滚动容器」+「白底包含关系」。
 *
 * 人 2026-12-05 的反馈（项目详情页 `/pm/project/:id` 的「任务」页签，1600×900）：
 *
 * 1. 底部有两个白色背景框**错位**（外层 `Card` 的白底没包住内层 ProTable 的 `ProCard`）；
 * 2. 有**两条滚动条**（表格体一条 · 页面/内容区又一条）⇒ 应该只有表格体那条。
 *
 * ## 实测数字（1600×900，改前 → 改后）
 *
 * | 量 | 改之前 | 改之后 |
 * | -- | ------ | ------ |
 * | 内容区（`app-content`）`scrollHeight - clientHeight` | **25px**（页面自己滚 ⇒ 第二条滚动条） | **0** |
 * | 视图容器（列表视图根 div）`scrollHeight - clientHeight` | **49px**（表格体撑破它） | **0** |
 * | 内层 `ProCard` 的下边 vs 外层 `Card` 的下边 | **859 vs 835**（内层溢出外层 24px ⇒ 白底错位） | **785 vs 810**（内层落在外层之内） |
 * | 整页里会滚的元素 | 1 个 —— **内容区**（错的那个） | 1 个 —— **表格体**（对的那个） |
 * | 看板页签：内容区 `scrollHeight - clientHeight` | **374px**（列区把卡片撑破） | **0** |
 *
 * ⚠️ **两个入口都要过**（祖先链不同 ⇒ 高度算法可能只在一个入口上对）：
 * - `/pm/task` —— 独立任务页；
 * - `/pm/project/1` 的「任务」页签 —— 外面还套着一层 antd `Card`。
 */

/** 整页里**会滚**的容器（`overflowY` 是 auto/scroll 且内容比可视区高）。 */
async function scrollingContainers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    document.querySelectorAll('*').forEach((element) => {
      const style = window.getComputedStyle(element);
      if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') {
        return;
      }
      if (element.scrollHeight - element.clientHeight > 1) {
        found.push(
          `${element.tagName}.${String(element.className).slice(0, 40)}`,
        );
      }
    });
    return found;
  });
}

/** 页面/内容区**自己滚了多少**（0 = 不滚 ⇒ 没有第二条滚动条）。 */
async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const content = document.querySelector('[data-testid="app-content"]');
    const contentOverflow = content
      ? content.scrollHeight - content.clientHeight
      : 0;
    const documentOverflow =
      document.documentElement.scrollHeight - window.innerHeight;
    return Math.max(contentOverflow, documentOverflow);
  });
}

/** 等布局稳定下来（高度是量出来的 ⇒ 要等它量完）。 */
async function waitForStableLayout(page: Page): Promise<void> {
  await page.waitForTimeout(600);
}

/** 项目详情页外层那张白底（`Card`）—— 用 `:has(.ant-tabs)` 认准它。 */
function outerCard(page: Page): Locator {
  return page.locator('.ant-card:has(.ant-tabs)');
}

/** 一个元素的四条边（`boundingBox` 给的是 x/y/width/height ⇒ 这里换算成边）。 */
async function edges(locator: Locator): Promise<{
  left: number;
  right: number;
  top: number;
  bottom: number;
}> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('元素不可见，量不到边界');
  }
  return {
    left: box.x,
    right: box.x + box.width,
    top: box.y,
    bottom: box.y + box.height,
  };
}

test.describe('任务页的布局（issue #306）', () => {
  test('项目详情页的「任务」页签：只有表格体一条滚动条 + 白底不错位', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await waitForStableLayout(page);

    // ① 页面/内容区**自己不滚**（改之前这里多出 25px ⇒ 第二条滚动条）
    expect(await pageOverflow(page)).toBe(0);

    // ② 整页**只有一条**滚动条 ⇒ 而且必须是**表格体**那条
    const scrollers = await scrollingContainers(page);
    expect(scrollers).toHaveLength(1);
    expect(scrollers[0]).toContain('ant-table-body');

    // ③ 白底不错位：内层 `ProCard` **完整落在**外层 `Card` 之内
    const inner = await edges(page.locator('.ant-pro-table .ant-pro-card'));
    const outer = await edges(outerCard(page));
    // 左 / 右 / 下都不许溢出
    expect(inner.left).toBeGreaterThanOrEqual(outer.left);
    expect(inner.right).toBeLessThanOrEqual(outer.right);
    expect(inner.bottom).toBeLessThanOrEqual(outer.bottom);

    // ④ 表格体**自己滚**（表头固定、内容比可视区高）
    const tableBody = await page
      .locator('.ant-table-body')
      .evaluate((element) => ({
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
    expect(tableBody.scrollHeight).toBeGreaterThan(tableBody.clientHeight);
  });

  test('独立任务页（/pm/task）：页面不滚，滚动只可能来自表格体', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await waitForStableLayout(page);

    // ① 页面/内容区**自己不滚**
    expect(await pageOverflow(page)).toBe(0);

    // ② 会滚的元素**最多一个**，而且只能是表格体
    //    （独立页没有外层 `Card` ⇒ 白底不会错位）
    const scrollers = await scrollingContainers(page);
    expect(scrollers.length).toBeLessThanOrEqual(1);
    for (const scroller of scrollers) {
      expect(scroller).toContain('ant-table-body');
    }
  });

  test('看板 / 甘特页签：同样不撑破页面（白底也落在外层 `Card` 之内）', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
    await page.getByRole('tab', { name: '任务' }).click();

    for (const view of ['看板', '甘特'] as const) {
      await page
        .locator('.ant-segmented-item', { hasText: view })
        .first()
        .click();
      await expect(page.getByTestId('task-view-card')).toBeVisible();
      await waitForStableLayout(page);

      // 页面/内容区不滚（改之前看板这里多出 374px ⇒ 界面自己滚）
      expect(await pageOverflow(page)).toBe(0);

      // 白底落在外层 `Card` 之内
      const inner = await edges(page.getByTestId('task-view-card'));
      const outer = await edges(outerCard(page));
      expect(inner.left).toBeGreaterThanOrEqual(outer.left);
      expect(inner.right).toBeLessThanOrEqual(outer.right);
      expect(inner.bottom).toBeLessThanOrEqual(outer.bottom);
    }
  });
});
