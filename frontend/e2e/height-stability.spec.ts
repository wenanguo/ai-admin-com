/**
 * **「内容区溢出判定」的反向控制**（issue #447）。
 *
 * ## 这个文件是干什么的
 *
 * 口径 C（需求人员 2026-12-20 拍板）：**阈值一行都不动**
 * （`toBe(0)` 仍与 0 比 · `toBeLessThanOrEqual(1)` 仍与 1 比）
 * ⇒ 必须能证明 **「阈值没被放宽、仍然能抓住真问题」**
 * ⇒ 这里**人为让内容区真的多出 2px**（= **超过 1px 阈值的最小真溢出**）
 * 与 **+6px** / **+300px**，让**同一个判定**在**两种阈值**下必须判「不通过」。
 *
 * ⚠️ **不许把它写成「永远通过」**：这个用例的**红**就是证据。
 *   （判定口径本身在 `src/utils/heightStability.ts`，
 *     它的单测在 `src/utils/heightStability.test.ts`。）
 *
 * ## 为什么最小真溢出是 **+2px**（而不是历史上那个 6px）
 *
 * - 阈值 = **1px**（取整余量）⇒ **超过阈值的最小整数就是 2px**；
 * - 历史上 CI 失败时收到的那个 **6px**，在 Linux 上是**真实的、稳定的溢出**
 *   （实测：150 个采样点、15 秒不回 0）⇒ 它是**要被抓住的**，不是阈值依据
 *   ⇒ 拿它反推阈值 = **用一个症状定阈值** ⇒ 不成立
 *   ⇒ ⇒ 反证用 **+2px**（最小真溢出）+ **+6px**（历史读数）+ **+300px**（大溢出）。
 */

import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { judgeContentOverflow } from '../src/utils/heightStability';
import {
  type ContentOverflowMeasurement,
  measureContentOverflow,
  waitForStableHeight,
} from './height-stability';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * 人为在内容区底部塞一个多高的占位块（px）。
 *
 * ⚠️ **2px 是关键的那个值**：它是**超过 1px 阈值的最小真溢出**
 * ⇒ 判定若把 2px 也放过 ⇒ 阈值就被放宽了 ⇒ 判定就废了。
 */
const FAKE_OVERFLOW_PX = 2;

/** 历史读数（CI 上失败时收到的那个值）—— 也必须抓住。 */
const HISTORICAL_FAKE_OVERFLOW_PX = 6;

/** 更大的那个（几百 px 的真实溢出）。 */
const BIG_FAKE_OVERFLOW_PX = 300;

/** 两种阈值：默认（1px 取整余量）与最严（0px）。 */
const THRESHOLDS: { label: string; maxOverflowPx: number | undefined }[] = [
  { label: '默认阈值（1px）', maxOverflowPx: undefined },
  { label: '最严阈值（maxOverflowPx: 0）', maxOverflowPx: 0 },
];

/** 在内容区底部塞一个占位块（撑高内容区）。 */
async function injectOverflow(page: Page, height: number) {
  await page.evaluate((h) => {
    const content = document.querySelector<HTMLElement>(
      '[data-testid="app-content"]',
    );
    if (!content) {
      throw new Error('量不到内容区');
    }
    const spacer = document.createElement('div');
    spacer.setAttribute('data-testid', 'fake-overflow-spacer');
    spacer.style.height = `${h}px`;
    // ⚠️ 内容区是 flex 列 ⇒ 不写 flex-shrink: 0 的话占位块会被压扁
    spacer.style.flex = '0 0 auto';
    spacer.style.minHeight = `${h}px`;
    content.appendChild(spacer);
  }, height);
}

/**
 * 量到「读数连续两次一样」为止（**不要求落回阈值内** —— 这里要的就是超阈值的读数）。
 *
 * ⚠️ 与 `waitForStableHeight` 的区别：那个是「等稳**且**落回阈值内」
 *   ⇒ 真溢出时它会一直等到超时 ⇒ 这里单独提供一个「只等稳」的量法。
 */
async function measureUntilStable(
  page: Page,
): Promise<ContentOverflowMeasurement> {
  let previous = await measureContentOverflow(page);
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(100);
    const current = await measureContentOverflow(page);
    if (
      current.contentOverflowPx === previous.contentOverflowPx &&
      current.documentOverflowPx === previous.documentOverflowPx
    ) {
      return current;
    }
    previous = current;
  }
  return previous;
}

/** 打开详情页的「任务」页签（被测场景）。 */
async function openTaskTab(page: Page) {
  await setupTaskPage(page);
  await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
  await page.getByRole('tab', { name: '任务' }).click();
  await expect(page.locator('.ant-table-body')).toBeVisible();
}

test.describe('内容区溢出判定的反向控制（issue #447）', () => {
  test('正常页面 ⇒ 判定通过（两种阈值下都通过）', async ({ page }) => {
    await openTaskTab(page);

    const measurement = await waitForStableHeight(page);
    for (const { label, maxOverflowPx } of THRESHOLDS) {
      const verdict = judgeContentOverflow({
        overflowPx: measurement.overflowPx,
        maxOverflowPx,
        label: `正常页面 · ${label}`,
      });
      expect(verdict.ok, verdict.reason).toBe(true);
    }
  });

  test('人为让内容区真的多出 2px ⇒ **两种阈值下**都必须判不通过', async ({
    page,
  }) => {
    await openTaskTab(page);

    // 先等布局稳下来（和被测用例同一条路径）
    const before = await waitForStableHeight(page);
    const beforeVerdict = judgeContentOverflow({
      overflowPx: before.overflowPx,
      maxOverflowPx: 0,
    });
    expect(beforeVerdict.ok, '造溢出之前就该是「通过」').toBe(true);

    // ⚠️ **造一处真实溢出**：在内容区底部塞一个 2px 高的占位块
    await injectOverflow(page, FAKE_OVERFLOW_PX);

    const after = await measureUntilStable(page);
    // ① 溢出**真的发生了**（不是造了个寂寞）
    expect(
      after.overflowPx,
      `人造的 ${FAKE_OVERFLOW_PX}px 溢出没生效（读数 ${after.overflowPx}px）`,
    ).toBeGreaterThanOrEqual(FAKE_OVERFLOW_PX);

    // ⭐ 把反证的结果打出来（PR 正文引的就是它）
    console.log(
      `[issue #447] 反证：人为 +${FAKE_OVERFLOW_PX}px ⇒ 实测溢出 ${after.overflowPx}px` +
        ` ⇒ 默认阈值(1px) 判定=${judgeContentOverflow({ overflowPx: after.overflowPx }).ok ? '通过' : '不通过'}` +
        ` · 最严阈值(0px) 判定=${judgeContentOverflow({ overflowPx: after.overflowPx, maxOverflowPx: 0 }).ok ? '通过' : '不通过'}`,
    );

    // ② 判定在**两种阈值**下都**必须不通过**
    //    ⇒ 这才是「阈值没被放宽」的证据
    for (const { label, maxOverflowPx } of THRESHOLDS) {
      const verdict = judgeContentOverflow({
        overflowPx: after.overflowPx,
        maxOverflowPx,
        label: `人为造溢出之后 · ${label}`,
      });
      expect(verdict.ok, verdict.reason).toBe(false);
      // ③ **spec 里那条比较**在这个读数上**会红** ⇒ 这里断言它的**反面**
      expect(after.overflowPx <= verdict.tolerancePx).toBe(false);
    }
  });

  test('人为让内容区多出 6px（历史读数）⇒ 判定必须不通过', async ({ page }) => {
    await openTaskTab(page);
    await waitForStableHeight(page);

    await injectOverflow(page, HISTORICAL_FAKE_OVERFLOW_PX);

    const after = await measureUntilStable(page);
    expect(
      after.overflowPx,
      `人造的 ${HISTORICAL_FAKE_OVERFLOW_PX}px 溢出没生效（读数 ${after.overflowPx}px）`,
    ).toBeGreaterThanOrEqual(HISTORICAL_FAKE_OVERFLOW_PX);

    for (const { label, maxOverflowPx } of THRESHOLDS) {
      const verdict = judgeContentOverflow({
        overflowPx: after.overflowPx,
        maxOverflowPx,
        label: `人为造历史读数溢出之后 · ${label}`,
      });
      expect(verdict.ok, verdict.reason).toBe(false);
      expect(after.overflowPx <= verdict.tolerancePx).toBe(false);
    }
  });

  test('人为让内容区多出 300px ⇒ 判定必须不通过', async ({ page }) => {
    await openTaskTab(page);
    await waitForStableHeight(page);

    await injectOverflow(page, BIG_FAKE_OVERFLOW_PX);

    const after = await measureUntilStable(page);
    expect(
      after.overflowPx,
      `人造的 ${BIG_FAKE_OVERFLOW_PX}px 溢出没生效（读数 ${after.overflowPx}px）`,
    ).toBeGreaterThanOrEqual(BIG_FAKE_OVERFLOW_PX);

    for (const { label, maxOverflowPx } of THRESHOLDS) {
      const verdict = judgeContentOverflow({
        overflowPx: after.overflowPx,
        maxOverflowPx,
        label: `人为造大溢出之后 · ${label}`,
      });
      expect(verdict.ok, verdict.reason).toBe(false);
      expect(after.overflowPx <= verdict.tolerancePx).toBe(false);
    }
  });
});
