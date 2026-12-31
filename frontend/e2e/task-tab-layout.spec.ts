import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  type ContentOverflowJudgement,
  judgeContentOverflow,
} from '../src/utils/heightStability';
import {
  type ContentOverflowMeasurement,
  waitForStableHeight,
} from './height-stability';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * ⚠️ **本文件里「内容区自己滚了多少」那条断言的阈值 = 0**（口径 C）。
 *
 * - 阈值**一行都不动** ⇒ 仍然是 `toBe(0)`；
 * - 「等稳」用的阈值也必须是 **0** ⇒ **判定口径与断言口径不许一个 0 一个 1**。
 */
const CONTENT_OVERFLOW_THRESHOLD_PX = 0;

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
 *
 * ## issue #336 追加的：**按场景区分**（详情页 vs 独立页）
 *
 * 人 2026-12-11 的原话（项目详情页 `/pm/project/:id` 的页签）：
 * 「里面应该是内嵌的页面，但是四周的宽度都特别大，导致页面显示很小」
 * ⇒ 人拍板**方案「乙」**：
 *   - **详情页**：外层 `Card` 的 body padding 24 → 12（四边**一起**），
 *     且页签里的表格**不再套白卡** ⇒ **三个视图一致**；
 *   - **独立页**（`/pm/task` 等）：**保持现状**（**仍有白卡**）。
 *
 * ⇒ 「有没有白卡」这件事**分两种场景** ⇒ 断言也**按场景**写
 *   （**改断言，不许删断言**）：
 *   - 详情页：**没有白卡**（列表 `cardProps={false}` + 看板/甘特去掉 `ProCard`）；
 *   - 独立页：**仍有白卡**（#277 的成果不许丢）。
 *
 * ⇒ 留白**量像素**（`getBoundingClientRect`），不是看类名
 *   （类名对了但 padding 叠了三层，照样很宽）。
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

/**
 * 页面/内容区**自己滚了多少** ⇒ 判定「有没有多出一条滚动条」。
 *
 * ## ⚠️ 这条判定在 CI 上曾**时绿时红**（issue #447）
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
 * - ⇒ ⇒ **阈值一行都不动**（本文件仍然是 `toBe(0)`）⇒ **不是**「放宽到永远绿」。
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
async function pageOverflow(page: Page): Promise<ContentOverflowJudgement> {
  const measurement = await waitForStableHeight(page, {
    maxOverflowPx: CONTENT_OVERFLOW_THRESHOLD_PX,
  });
  return judgeContentOverflow({
    overflowPx: measurement.overflowPx,
    maxOverflowPx: CONTENT_OVERFLOW_THRESHOLD_PX,
    label: '任务页',
  });
}

/**
 * 等布局稳定下来（高度是量出来的 ⇒ 要等它量完）。
 *
 * ⚠️ **issue #447**：原来是「固定睡 600ms」⇒ 睡醒时**不动点迭代不一定收敛**
 *   ⇒ 正好踩在瞬态上 ⇒ 现在改成「**等到稳**」。
 */
async function waitForStableLayout(
  page: Page,
): Promise<ContentOverflowMeasurement> {
  return waitForStableHeight(page, {
    maxOverflowPx: CONTENT_OVERFLOW_THRESHOLD_PX,
  });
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

/**
 * **页签内容区四周的留白**（像素）。
 *
 * ⚠️ **从内容区（`app-content`）的边框量起** ⇒ 量到的是**人眼看到的总留白**
 *    （= ProLayout 的 18px + 外层 `Card` 的边框与 body padding + 内层那张卡的 padding）。
 *    ⚠️ **不含** ProLayout 那 18px（那是全站统一的，不许动）—— 但**量的时候要含**，
 *       因为人看到的留白就是「内容区边缘到表格边缘」那一段。
 */
async function measureGaps(
  page: Page,
): Promise<{ left: number; right: number; bottom: number }> {
  return page.evaluate(() => {
    const content = document.querySelector('[data-testid="app-content"]');
    /*
      ⚠️ **限定在「当前那个页签」里**：antd 的 Tabs 不销毁切走的面板
      ⇒ 页面里同时躺着好几个页签的表格 ⇒ 不限定就会量到**上一个页签**的。
      ⚠️ **antd 6 的当前面板类名是 `ant-tabs-content-active`**（见上面那条）。
      （独立页没有 Tabs ⇒ 退回整篇文档。）
    */
    const scope =
      document.querySelector('.ant-tabs-content-active') ?? document.body;
    const table = scope.querySelector('.ant-table-wrapper');
    if (!(content instanceof HTMLElement) || !(table instanceof HTMLElement)) {
      throw new Error('量不到：内容区或表格不在');
    }
    const c = content.getBoundingClientRect();
    const t = table.getBoundingClientRect();
    return {
      left: Math.round(t.left - c.left),
      right: Math.round(c.right - t.right),
      bottom: Math.round(c.bottom - t.bottom),
    };
  });
}

test.describe('任务页的布局（issue #306）', () => {
  test('项目详情页的「任务」页签：只有表格体一条滚动条 + 白底不错位', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await waitForStableLayout(page);

    // ① 页面/内容区**自己不滚**（改之前这里多出 25px ⇒ 第二条滚动条）
    //    ⚠️ **阈值一行不动**：仍然是 `toBe(0)`（issue #447：等稳，不是放宽）
    const overflow = await pageOverflow(page);
    expect(overflow.overflowPx, overflow.reason).toBe(0);

    // ② 整页**只有一条**滚动条 ⇒ 而且必须是**表格体**那条
    const scrollers = await scrollingContainers(page);
    expect(scrollers).toHaveLength(1);
    expect(scrollers[0]).toContain('ant-table-body');

    /*
      ③ ⚠️ **这条断言在 #336 同步改过**（改断言，不许删断言）：
      以前是「内层 `ProCard` 完整落在外层 `Card` 之内」
      ⇒ 现在详情页里**故意没有内层那张白卡**（人拍板的方案「乙」）
      ⇒ ⇒ 改成两条：
         - **没有白卡**（`.ant-pro-card` 一个都没有）；
         - 表格**直接**落在外层 `Card` 之内（不许溢出）。
    */
    expect(
      await page.locator('.ant-pro-card').count(),
      '详情页的页签里不该有白卡（三个视图要一致）',
    ).toBe(0);

    const inner = await edges(page.locator('.ant-table-wrapper').first());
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
    //    ⚠️ **阈值一行不动**：仍然是 `toBe(0)`（issue #447：等稳，不是放宽）
    const overflow = await pageOverflow(page);
    expect(overflow.overflowPx, overflow.reason).toBe(0);

    // ② 会滚的元素**最多一个**，而且只能是表格体
    //    （独立页没有外层 `Card` ⇒ 白底不会错位）
    const scrollers = await scrollingContainers(page);
    expect(scrollers.length).toBeLessThanOrEqual(1);
    for (const scroller of scrollers) {
      expect(scroller).toContain('ant-table-body');
    }

    /*
      ③ ⚠️ **#336 追加**：独立页**保持现状** ⇒ **仍有白卡**
      （#277 的成果不许被这次改动顺手带走）。
    */
    expect(
      await page.locator('.ant-pro-table .ant-pro-card').count(),
      '独立页的白底被这次改动波及了',
    ).toBe(1);
  });

  test('看板 / 甘特页签：同样不撑破页面（内容也落在外层 `Card` 之内）', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();

    for (const view of ['看板', '甘特'] as const) {
      await page
        .locator('.ant-segmented-item', { hasText: view })
        .first()
        .click();
      /*
        ⚠️ **#336 之后详情页里没有那张白卡了** ⇒ 用「容器」而不是「白卡」定位
        （`task-view-container` 是视图的根容器 ⇒ 两种场景都在）。
      */
      await expect(page.getByTestId('task-view-container')).toBeVisible();
      await waitForStableLayout(page);

      // 页面/内容区不滚（改之前看板这里多出 374px ⇒ 界面自己滚）
      // ⚠️ **阈值一行不动**：仍然是 `toBe(0)`（issue #447：等稳，不是放宽）
      const overflow = await pageOverflow(page);
      expect(overflow.overflowPx, overflow.reason).toBe(0);

      // 详情页里不该有白卡（三个视图一致）
      expect(
        await page.locator('.ant-pro-card').count(),
        `${view} 视图在详情页里不该有白卡`,
      ).toBe(0);

      // 内容落在外层 `Card` 之内
      const inner = await edges(page.getByTestId('task-view-container'));
      const outer = await edges(outerCard(page));
      expect(inner.left).toBeGreaterThanOrEqual(outer.left);
      expect(inner.right).toBeLessThanOrEqual(outer.right);
      expect(inner.bottom).toBeLessThanOrEqual(outer.bottom);
    }
  });
});

/**
 * **项目详情页的页签留白**（issue #336 · 人拍板的方案「乙」）。
 *
 * 验收口径（issue 正文）：
 * - **左右留白 ≤ 32px**（人 2026-12-11 抱怨的就是这个）；
 * - **底部留白**同样收窄；
 * - **三个视图一致**（都不套白卡）；
 * - **独立页保持现状**（仍有白卡）。
 *
 * ⚠️ **量的是像素**（`getBoundingClientRect`）⇒ 改坏了数字会变 ⇒ 守卫会响。
 */
test.describe('项目详情页的页签留白（issue #336）', () => {
  test('详情页：左右留白 ≤ 32px、底部留白也收窄', async ({ page }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await waitForStableLayout(page);

    const gaps = await measureGaps(page);
    // 把实测数字打出来（PR 正文引的就是它）
    console.log(
      `[issue #336] 详情页留白：左 ${gaps.left}px · 右 ${gaps.right}px · 下 ${gaps.bottom}px`,
    );

    // ① 左右留白 ≤ 32px（改之前是 18 + 24 + 24 = 66px）
    expect(gaps.left).toBeLessThanOrEqual(32);
    expect(gaps.right).toBeLessThanOrEqual(32);
    // ② 底部留白也收窄（改之前 16 + 1 + 24 = 41px）
    expect(gaps.bottom).toBeLessThanOrEqual(32);
  });

  test('详情页：三个视图都不套白卡（三个视图一致）', async ({ page }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );

    /*
      ⚠️ **断言要限定在「当前那个页签」里**：
      antd 的 Tabs **不销毁**切走的面板 ⇒ 页面里同时躺着好几个页签的内容
      ⇒ `page.locator('.ant-table-thead').first()` 命中的可能是**上一个页签**的
      （切走后它 `display:none` ⇒ `toBeVisible()` 永远等不到 ⇒ 超时）。
      ⚠️ **antd 6 里「当前那个面板」的类名是 `ant-tabs-content-active`**
      （不是 antd 5 的 `ant-tabs-tabpane-active` ⇒ 那个选择器在本仓**一个都选不到**）。
    */
    const active = page.locator('.ant-tabs-content-active');

    // ① 里程碑页签
    //    ⚠️ **里程碑不是表格，是竖排时间线** ⇒ 用工具栏的搜索框当「加载好了」的锚点
    await page.getByRole('tab', { name: '里程碑' }).click();
    await expect(active.getByTestId('milestone-search-input')).toBeVisible();
    expect(
      await active.locator('.ant-pro-card').count(),
      '里程碑页签不该有白卡',
    ).toBe(0);

    // ② 任务页签（列表 / 看板 / 甘特）
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(active.locator('.ant-table-body')).toBeVisible();
    expect(
      await active.locator('.ant-pro-card').count(),
      '列表不该有白卡',
    ).toBe(0);

    for (const view of ['看板', '甘特'] as const) {
      await active
        .locator('.ant-segmented-item', { hasText: view })
        .first()
        .click();
      await expect(active.getByTestId('task-view-container')).toBeVisible();
      expect(
        await active.locator('.ant-pro-card').count(),
        `${view} 不该有白卡`,
      ).toBe(0);
      // 标题与切换器都还在（切过去回得来）
      await expect(active.getByTestId('task-view-title')).toBeVisible();
      await expect(
        active.locator('.ant-segmented-item', { hasText: '列表' }).first(),
      ).toBeVisible();
    }

    // ③ 风险页签
    await page.getByRole('tab', { name: '风险' }).click();
    await expect(active.getByTestId('risk-filter-button')).toBeVisible();
    expect(
      await active.locator('.ant-pro-card').count(),
      '风险页签不该有白卡',
    ).toBe(0);
  });

  test('独立页：留白没变（仍有白卡 · 不许被这次改动波及）', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(page, '/pm/task', page.getByText('任务管理'));
    await expect(page.locator('.ant-table-body')).toBeVisible();
    await waitForStableLayout(page);

    const gaps = await measureGaps(page);
    console.log(
      `[issue #336] 独立页留白：左 ${gaps.left}px · 右 ${gaps.right}px · 下 ${gaps.bottom}px`,
    );

    // ① 仍有白卡（#277 的成果不许被这次改动顺手带走）
    expect(
      await page.locator('.ant-pro-table .ant-pro-card').count(),
      '独立页的白底被这次改动波及了',
    ).toBe(1);
    // ② 留白**没有被收窄**（独立页保持现状）
    expect(gaps.left).toBeGreaterThan(32);
    expect(gaps.right).toBeGreaterThan(32);
  });
});

/**
 * **三个视图的顶部留白一致**（issue #682）—— **实测像素**。
 *
 * 人 2026-12-29 原话：「列表视图上面有一个间距……但是看板和甘特视图没有这个间距，
 * 请在看板和甘特也加上这个间距。」
 *
 * ⚠️ **这里才是要修的场景**：项目详情页的页签里，列表那一行的留白来自
 * ProTable 工具栏容器的 `paddingBlock: 16px`，而看板 / 甘特那一行是**裸 div**
 * ⇒ **实测改前：列表 190 / 看板 174 / 甘特 174（差 16px）**
 * ⇒ ⇒ 改后：三个都是 190（差 0px）。
 *
 * ⇒ 断言写成「**三视图切换器行的上边缘**之差 ≤ 4px」（**不写死绝对像素**）。
 */
test.describe('三个视图的顶部留白一致（issue #682）', () => {
  test('项目详情页的「任务」页签：三个视图的切换器行上边缘之差 ≤ 4px', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();

    const tops: number[] = [];
    for (const view of ['列表', '看板', '甘特'] as const) {
      await page
        .locator('.ant-segmented-item', { hasText: view })
        .first()
        .click();
      await expect(
        page.locator('.ant-segmented').first(),
        `${view} 视图里没有切换器`,
      ).toBeVisible();
      await waitForStableLayout(page);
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
 * **三个视图的切换器横向位置一致**（issue #693）—— **实测像素**。
 *
 * 列表的切换器被 ProComponents 的 `.ant-pro-table-list-toolbar-setting-item`
 * 包着（那个 class 有 `marginInline: 4px`）⇒ 离右边缘多 4px；
 * 看板 / 甘特没有这层包裹 ⇒ 右边距 0 ⇒ 切视图时按钮**往右跳 4px**。
 *
 * ⇒ 方案 A：给看板 / 甘特补 4px ⇒ 现在三者**完全重合**（改前 1565 / 1569 / 1569）。
 */
test.describe('三个视图的切换器横向一致（issue #693）', () => {
  test('项目详情页的「任务」页签：三个视图的切换器右边缘之差 ≤ 1px', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();

    const rights: number[] = [];
    for (const view of ['列表', '看板', '甘特'] as const) {
      await page
        .locator('.ant-segmented-item', { hasText: view })
        .first()
        .click();
      await expect(
        page.locator('.ant-segmented').first(),
        `${view} 视图里没有切换器`,
      ).toBeVisible();
      await waitForStableLayout(page);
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
