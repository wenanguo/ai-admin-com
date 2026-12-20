/**
 * 「内容区可用高度」的**收敛诊断**（issue #459）。
 *
 * ## 它是什么
 *
 * 项目详情页的「任务」页签里，「内容区自己滚了多少」那条断言在 Linux CI 上**时绿时红**
 * （红的值恒为 **6**）⇒ 实测查明：**6px 是收敛后的稳定态**（150 个采样点、15 秒不回 0）
 * ⇒ 根因 = `useContentHeight` 把「可用高度」**冻结在挂载那一刻**算出来的值上
 * （实测 **570px**；而重新量是 **564px** ⇒ 差 6px ⇒ 内容区多出一条滚动条）。
 *
 * ⇒ 本 spec **只输出日志、不断言数值**（只有一处前置条件 `toBeVisible()`）⇒ 它**不会**让 CI 变红/变绿
 *   ⇒ 它的作用是把「溢出随时间的序列」+「可用高度是谁算出来的」打进 CI 日志
 *   ⇒ ⇒ **每个平台都能自己复跑**（本地跑法见 `scripts/e2e/height-converge-diag.cjs`）。
 *
 * ## 输出长什么样
 *
 * ```
 * #459 收敛序列(时刻ms:溢出px/头部高/视图容器内联高): 0:0/108.55/570px,100:0/108.55/570px,…
 * #459 收敛结果: 稳定后溢出 = 6 px · 视图容器内联高 = 570px
 * ```
 */
import { expect, test } from '@playwright/test';
import { gotoModulePage } from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/** 采样多久（ms）。 */
const SAMPLE_MS = 3000;

/** 采样间隔（ms）。 */
const INTERVAL_MS = 100;

test('诊断：内容区可用高度的收敛序列（issue #459 · 只输出、不断言数值）', async ({
  page,
}) => {
  await setupTaskPage(page);
  await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
  await page.getByRole('tab', { name: '任务' }).click();
  await expect(page.locator('.ant-table-body')).toBeVisible();

  const result = await page.evaluate(
    async ({ sampleMs, intervalMs }) => {
      const content = document.querySelector<HTMLElement>(
        '[data-testid="app-content"]',
      );
      /** 页面头部（内容区的第一个子节点）—— 数据到了以后会长高。 */
      const head = content?.children[0] as HTMLElement | undefined;
      /** 视图容器（`useContentHeight` 量高的那个 div）。 */
      const list = Array.from(
        document.querySelectorAll<HTMLElement>(
          'div[style*="position: relative"]',
        ),
      )
        .filter(
          (el) => el.querySelector('.ant-table-wrapper') && el.style.height,
        )
        .pop();
      const series: string[] = [];
      const t0 = performance.now();
      while (performance.now() - t0 < sampleMs) {
        const overflow = content
          ? content.scrollHeight - content.clientHeight
          : -1;
        const headHeight = head
          ? Math.round(head.getBoundingClientRect().height * 100) / 100
          : -1;
        series.push(
          `${Math.round(performance.now() - t0)}:${overflow}/${headHeight}/${list?.style.height ?? '-'}`,
        );
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
      const finalOverflow = content
        ? content.scrollHeight - content.clientHeight
        : -1;
      return {
        series: series.join(','),
        finalOverflow,
        listInlineHeight: list?.style.height ?? '-',
        contentClientHeight: content?.clientHeight ?? -1,
        contentScrollHeight: content?.scrollHeight ?? -1,
        headHeight: head
          ? Math.round(head.getBoundingClientRect().height * 100) / 100
          : -1,
      };
    },
    { sampleMs: SAMPLE_MS, intervalMs: INTERVAL_MS },
  );

  // eslint-disable-next-line no-console
  console.log(
    `#459 收敛序列(时刻ms:溢出px/头部高/视图容器内联高): ${result.series}`,
  );
  // eslint-disable-next-line no-console
  console.log(
    `#459 收敛结果: 稳定后溢出 = ${result.finalOverflow} px` +
      ` · 视图容器内联高 = ${result.listInlineHeight}` +
      ` · 内容区 ${result.contentClientHeight}/${result.contentScrollHeight}` +
      ` · 头部高 = ${result.headHeight}`,
  );
});
