import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * **项目详情页：页签栏与内容之间那条空白带**（issue #346）。
 *
 * 人 2026-12-14 的原话（带截图）：「我标红的这个部分还是有很多空白，请把这个空白缩小」
 * ⇒ 标红的是**页签栏（概览 / 里程碑 / 任务 / 风险 / 成员）**与**其下方内容**之间的
 *    一条**横向空白带**。
 *
 * ## 根因（读 antd 6 源码，不是猜）
 *
 * - `.ant-tabs-nav`（页签栏）自带 `margin: var(--ant-tabs-horizontal-margin)`
 *   ⇒ `horizontalMargin = '0 0 16px 0'` ⇒ **页签栏自己就有 16px 的下边距**；
 * - antd 给「Card 里的 Tabs」还有一层 `--ant-card-tabs-margin-bottom`（负值）
 *   ⇒ **两层 margin 会叠加**（Tabs 是 flex 列容器 ⇒ 子项 margin 不折叠）
 *   ⇒ ⇒ 改的时候必须**一起看净效果**（别把间距改成负的、也别反而更大）。
 *
 * ## 改法
 *
 * 用 antd 6 的**语义化样式 prop** `styles={{ header: { marginBottom: 0 } }}`
 * （`header` = 页签栏那块）**精确收掉这一条**
 * ⇒ **不写全局 CSS 覆盖 `.ant-tabs-nav`**（那会影响全站所有页面的 Tabs）。
 *
 * ## 量法（**实测像素**，不是看类名）
 *
 * | 量 | 含义 |
 * | -- | ---- |
 * | `band` | **页签栏下沿 → 面板内容顶边** = 人眼看到的那条空白带 |
 * | `textGap` | **页签文字底边 → 面板内容顶边** = 净效果（不许为负 ⇒ 内容不许顶到文字上） |
 *
 * ⚠️ **页签栏下沿**含 antd 那条下划线（ink bar）⇒ `band` 收成 0 时，
 *    内容是**紧贴下划线**的（不是紧贴文字）⇒ `textGap` 仍是正的（页签文字自己带 12px 下内边距）。
 */
const MEMBERS_URL = '**/api/v1/pm_project/pm_project/members/**';

/** 装好受控页面（成员页签的接口也得拦 ⇒ 否则 401 ⇒ 全局登出 ⇒ 页面跳登录）。 */
async function setupDetailPage(page: Page): Promise<void> {
  await setupTaskPage(page);
  await page.route(MEMBERS_URL, (route) =>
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
}

/** 量一条空白带（像素）。 */
async function measureTabGap(page: Page): Promise<{
  band: number;
  textGap: number;
  navMarginBottom: number;
}> {
  return page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('.ant-tabs-nav');
    const pane = document.querySelector<HTMLElement>('.ant-tabs-content-active');
    const activeTab = document.querySelector<HTMLElement>('.ant-tabs-tab-active');
    if (!nav || !pane || !activeTab) {
      throw new Error('量不到：页签栏 / 当前面板 / 当前页签有一个不在');
    }

    // 页签**文字**的底边（页签元素本身还带 12px 的下内边距 ⇒ 不能拿元素的底边当文字底边）
    let textBottom = activeTab.getBoundingClientRect().bottom;
    const range = document.createRange();
    range.selectNodeContents(activeTab);
    const rects = Array.from(range.getClientRects());
    if (rects.length > 0) {
      textBottom = Math.max(...rects.map((rect) => rect.bottom));
    }

    const navBottom = nav.getBoundingClientRect().bottom;
    const paneTop = pane.getBoundingClientRect().top;

    return {
      band: Math.round(paneTop - navBottom),
      textGap: Math.round(paneTop - textBottom),
      navMarginBottom: Math.round(
        Number.parseFloat(window.getComputedStyle(nav).marginBottom) || 0,
      ),
    };
  });
}

test.describe('项目详情页的页签栏空白带（issue #346）', () => {
  test('页签栏与内容之间那条空白带 ≤ 2px（人拍板的方案「甲」= 0）', async ({
    page,
  }) => {
    await setupDetailPage(page);

    await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
    await page.waitForTimeout(600);

    // ⚠️ **五个页签都要量**（它们共用这一个 Tabs ⇒ 应当一致）
    for (const tab of ['概览', '里程碑', '任务', '风险', '成员'] as const) {
      await page.getByRole('tab', { name: tab }).click();
      await page.waitForTimeout(300);

      const gap = await measureTabGap(page);
      console.log(
        `[issue #346] ${tab} 页签：空白带 ${gap.band}px · 文字→内容 ${gap.textGap}px · 页签栏下外边距 ${gap.navMarginBottom}px`,
      );

      // ① 页签栏自己的下外边距收成 0（antd 默认 16px）
      expect(gap.navMarginBottom, `${tab} 页签的页签栏还有下外边距`).toBe(0);
      // ② 空白带 ≤ 2px（人拍板的「甲」= 0 ⇒ 留 2px 的余量给取整）
      expect(gap.band, `${tab} 页签的空白带还是 ${gap.band}px`).toBeLessThanOrEqual(
        2,
      );
      // ③ 净效果**不为负**（内容不许顶到页签文字上）
      expect(gap.textGap, `${tab} 页签的内容顶到页签文字上了`).toBeGreaterThanOrEqual(
        0,
      );
    }
  });

  /**
   * **收掉空白带不许把高度算法带坏**（issue #346 验收标准 4）。
   *
   * ⇒ 详情页的「任务」页签里仍然**只有表格体一条滚动条**
   *   （内容区自己滚 ⇒ 页面多出一条滚动条 ⇒ 那是 #306 钉过的东西，不许回退）。
   */
  test('收掉空白带后：内容区不滚、滚动条仍然只有表格体那条', async ({
    page,
  }) => {
    await setupDetailPage(page);

    await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await page.waitForTimeout(600);

    const overflow = await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>(
        '[data-testid="app-content"]',
      );
      const documentOverflow =
        document.documentElement.scrollHeight - window.innerHeight;
      return {
        content: content ? content.scrollHeight - content.clientHeight : -1,
        document: documentOverflow,
      };
    });

    expect(
      Math.max(overflow.content, overflow.document),
      '内容区自己滚了 ⇒ 页面多出一条滚动条',
    ).toBeLessThanOrEqual(1);
  });
});
