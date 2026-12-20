import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { judgeContentOverflow } from '../src/utils/heightStability';
import { waitForStableHeight } from './height-stability';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * ⚠️ **本文件里「内容区自己滚了多少」那条断言的阈值 = 1**（口径 C）。
 *
 * - 阈值**一行都不动** ⇒ 仍然是 `toBeLessThanOrEqual(1)`；
 * - 「等稳」用的阈值也必须是 **1** ⇒ **判定口径与断言口径不许一个 0 一个 1**。
 */
const CONTENT_OVERFLOW_THRESHOLD_PX = 1;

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
    const pane = document.querySelector<HTMLElement>(
      '.ant-tabs-content-active',
    );
    const activeTab = document.querySelector<HTMLElement>(
      '.ant-tabs-tab-active',
    );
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

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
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
      expect(
        gap.band,
        `${tab} 页签的空白带还是 ${gap.band}px`,
      ).toBeLessThanOrEqual(2);
      // ③ 净效果**不为负**（内容不许顶到页签文字上）
      expect(
        gap.textGap,
        `${tab} 页签的内容顶到页签文字上了`,
      ).toBeGreaterThanOrEqual(0);
    }
  });

  /**
   * **收掉空白带不许把高度算法带坏**（issue #346 验收标准 4）。
   *
   * ⇒ 详情页的「任务」页签里仍然**只有表格体一条滚动条**
   *   （内容区自己滚 ⇒ 页面多出一条滚动条 ⇒ 那是 #306 钉过的东西，不许回退）。
   *
   * ## ⚠️ 这条断言在 CI 上曾**时绿时红**（issue #447）
   *
   * ### ① Linux CI 上的实测采样（run `50572935141`）
   *
   * ```
   * 0:0,102:0,206:6,306:6,406:6,507:6,607:6,707:6,807:6,907:6,1008:6,…,14952:6
   * ```
   *
   * ⇒ **从 206ms 起恒为 6，150 个采样点、15 秒，一个点都没回 0**
   * ⇒ ⇒ **6px 是「稳定态」，不是「瞬态」**（Linux 上 **0 与 6 都是合法不动点**）。
   *
   * ### ② 为什么用「等稳定」而不是「放宽阈值」
   *
   * - 根因是「**不动点迭代收敛到哪个不动点**」：`useContentHeight` / `useTableBodyHeight`
   *   用「测量 → 回填 → 再测量」算高度 ⇒ 字体度量一变就要重算一两轮
   *   ⇒ 同一份 app 代码，一次收敛到 0、一次收敛到 6（两次诊断之间 `frontend/src` **零改动**）
   *   ⇒ 两个 nudge（`resize` 事件 / 表格重挂）都是 **before:6 → after:6**
   *   ⇒ ⇒ **收敛了，但收敛在 6**；
   * - 老的写法是「**固定睡 600ms 就量**」⇒ 睡醒时迭代**不一定收敛**
   *   ⇒ 读数落在**瞬态**上；
   * - ⇒ **修法 = 等布局稳下来再量**（`waitForStableHeight`：字体到位 +
   *   读数连续 1s 不变 + **落回阈值内**才用这个读数）；
   * - ⇒ ⇒ **阈值一行都不动**（本条仍然是 `toBeLessThanOrEqual(1)`）⇒ **不是**「放宽到永远绿」。
   *
   * ### ③ 各平台稳定后的实测值（**稳定之后重取的那个数**）
   *
   * | 平台 | 稳定后溢出（px） | 说明 |
   * | ---- | ---------------- | ---- |
   * | **Windows（本地）** | **0** | 本机实测（2026-12-20） |
   * | **Linux（CI · ubuntu-latest）** | **6** | 实测（run `50572935141`）⇒ **CI 上本用例会红（已知 · 按设计）** |
   * | **macOS** | **未测** | ⚠️ **本机无 macOS 环境，未测**（不许编造） |
   *
   * ### ④ 「另开真 bug 单」**已触发**
   *
   * 6px 在 Linux 上是**真实的、稳定的溢出**（内容区真的多出一条 6px 的滚动条）
   * ⇒ ⇒ **功能修复另开单**（根因在 `useContentHeight` / `useTableBodyHeight` 的**取整口径**）
   * ⇒ ⇒ 本单**刻意不给 6px 容差** ⇒ 那几条用例在 CI 上就是红的 ⇒ **那是 bug 的现场**。
   *
   * ### ⑤ 历史上的现场证据
   *
   * **#455（PR #449 · 移动端侧栏抽屉遮罩层）合并前，第一次 rerun 又红（还是 6px）· 第二次才绿**
   * ⇒ 又一次印证：**同一份代码**的结果取决于**迭代收敛到哪个不动点**。
   *
   * ### 铁证：不是任何提交引入的回归
   *
   * `git diff --stat e380cc9b 6cf68d04 -- frontend/` **零差异**
   * ⇒ **同一份代码**一次绿一次红 ⇒ 与代码无关 ⇒ 是**时序**问题。
   */
  test('收掉空白带后：内容区不滚、滚动条仍然只有表格体那条', async ({
    page,
  }) => {
    await setupDetailPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();

    // ⚠️ **等布局稳下来再量**（issue #447）—— 原来这里是固定睡 600ms
    //    ⚠️ **阈值一行不动**：仍然是 `toBeLessThanOrEqual(1)`
    //    （「等稳」用的阈值也必须是 1 ⇒ 判定口径与断言口径不许一个 0 一个 1）
    const measurement = await waitForStableHeight(page, {
      maxOverflowPx: CONTENT_OVERFLOW_THRESHOLD_PX,
    });
    const verdict = judgeContentOverflow({
      overflowPx: measurement.overflowPx,
      maxOverflowPx: CONTENT_OVERFLOW_THRESHOLD_PX,
      label: '项目详情页「任务」页签',
    });
    expect(measurement.overflowPx, verdict.reason).toBeLessThanOrEqual(
      CONTENT_OVERFLOW_THRESHOLD_PX,
    );
  });
});
