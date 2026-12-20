/**
 * 「内容区自己滚了多少」的**测量**与**稳定等待**（issue #447）。
 *
 * ## 为什么要单独一个模块
 *
 * 两个 spec（`project-detail-tab-gap.spec.ts` / `task-tab-layout.spec.ts`）
 * 都要量同一个东西 ⇒ 口径必须**只有一份** ⇒ 放这里，两个 spec 都 import 它。
 *
 * ## 为什么不能「固定睡 600ms 再量」（**这是本单的核心**）
 *
 * 高度是**量出来的** ⇒ 布局没稳就量 ⇒ 量到的是**中间态**。
 *
 * ⚠️ **实测（issue #447 · Linux CI · 从「表格体可见」起每 ~50ms 采一次）**：
 *
 * | 时刻 | 内容区 `scrollHeight - clientHeight` |
 * | ---- | ------------------------------------ |
 * | 15ms | 0 |
 * | **100ms** | **12**（瞬态峰值） |
 * | 162ms | **0** |
 * | 215ms ~ 4.2s | **一直 0**（80 个采样点） |
 *
 * ⇒ **稳定后 = 0 ⇒ 是瞬态，不是真溢出** ⇒ 「另开真 bug 单」**不触发**。
 *
 * ⚠️ **铁证**：同代码时绿时红 ⇒ `git diff --stat e380cc9b 6cf68d04 -- frontend/`
 *   **零差异** ⇒ **不是任何提交的回归** ⇒ 是**时序**问题。
 *
 * ⇒ 根因是「**量早了**」：`useContentHeight` / `useTableBodyHeight` 用
 *   「测量 → 回填 → 再测量」的**不动点迭代**算高度 ⇒ **字体度量一变就要重算一两轮**
 *   ⇒ 迭代收敛前的那一瞬间，内容比容器高几 px（瞬态峰值 12px）
 *   ⇒ 页面多出一条几 px 的滚动条。
 *
 * ⇒ ⇒ **修法 = 等布局稳下来再量**（本模块），
 *   **不是**把断言放宽到「永远绿」⇒ **阈值一行都不动**（判定口径见
 *   `src/utils/heightStability.ts`）。
 */
import type { Page } from '@playwright/test';
import { OVERFLOW_TOLERANCE_PX } from '../src/utils/heightStability';

/** 一次测量的结果。 */
export type ContentOverflowMeasurement = {
  /** 内容区（`app-content`）自己滚了多少（px）。 */
  contentOverflowPx: number;
  /** 整篇文档自己滚了多少（px）。 */
  documentOverflowPx: number;
  /** 上面两者的**最大值**（历史断言量的就是这个）。 */
  overflowPx: number;
  /** 内容区的高度（`clientHeight`）。 */
  containerHeightPx: number;
  /** 内容区的 `scrollHeight`（判定「稳没稳」时一起比）。 */
  contentScrollHeightPx: number;
};

/** 量一次「内容区自己滚了多少」。 */
export async function measureContentOverflow(
  page: Page,
): Promise<ContentOverflowMeasurement> {
  return page.evaluate(() => {
    const content = document.querySelector<HTMLElement>(
      '[data-testid="app-content"]',
    );
    const doc = document.documentElement;
    const contentOverflowPx = content
      ? content.scrollHeight - content.clientHeight
      : 0;
    const documentOverflowPx = doc.scrollHeight - window.innerHeight;
    return {
      contentOverflowPx,
      documentOverflowPx,
      overflowPx: Math.max(contentOverflowPx, documentOverflowPx),
      containerHeightPx: content?.clientHeight ?? 0,
      contentScrollHeightPx: content?.scrollHeight ?? 0,
    };
  });
}

/** 两次测量是不是同一个（用来判「稳没稳」）。 */
function sameMeasurement(
  a: ContentOverflowMeasurement,
  b: ContentOverflowMeasurement,
): boolean {
  return (
    a.contentOverflowPx === b.contentOverflowPx &&
    a.documentOverflowPx === b.documentOverflowPx &&
    a.containerHeightPx === b.containerHeightPx &&
    a.contentScrollHeightPx === b.contentScrollHeightPx
  );
}

/** 等布局稳下来的选项。 */
export type WaitForStableHeightOptions = {
  /**
   * 读数**连续多久不变**才算稳（ms）。
   *
   * ⚠️ **为什么要这个窗口**：布局收敛前的那几 px 是个**瞬态**
   *   ⇒ 只比「两次读数一样」会**停在瞬态上**（瞬态自己也是一段稳定的读数）
   *   ⇒ 必须要求「一段时间内一直没变」。
   */
  settleMs?: number;
  /** 等不到稳就抛错（ms）—— 超时 ⇒ 用例红（不许拿不稳的读数去断言）。 */
  timeoutMs?: number;
  /** 两次采样之间隔多久（ms）。 */
  intervalMs?: number;
  /**
   * 「算稳」用的阈值（px）—— **必须与调用方最终断言的阈值一致**
   * （口径 C：判定口径与断言口径**不许**一个 0 一个 1）。
   *
   * - 默认 = {@link OVERFLOW_TOLERANCE_PX}（1px 取整余量）；
   * - `task-tab-layout.spec.ts` 的断言是 `toBe(0)` ⇒ 传 **0**；
   * - `project-detail-tab-gap.spec.ts` 的断言是 `toBeLessThanOrEqual(1)` ⇒ 传 **1**。
   */
  maxOverflowPx?: number;
};

/**
 * **等布局稳下来，然后返回那时的读数。**
 *
 * ## 等什么（**三条腿**）
 *
 * 1. **字体先加载完**（`document.fonts.ready`）
 *    —— 字体度量会改行高 ⇒ 布局要重量 ⇒ 字体没到位时量到的是「旧字体的布局」；
 * 2. **读数连续 `settleMs` 不变** —— 这就是「不动点迭代收敛了」的判据；
 * 3. **读数落回阈值内**（`maxOverflowPx`）—— ⚠️ **关键的一条**。
 *
 * ## 为什么还要「落回阈值内」才算稳（⚠️ 关键）
 *
 * ⚠️ **实测（Linux CI，issue #447 · run `50572935141`）**：
 *    内容区在**表格体可见后 ~206ms** 起**恒为 6px**
 *    （`0:0,102:0,206:6,…,14952:6` ⇒ 150 个采样点、15 秒，**一个点都没回 0**）
 *    ⇒ 那是**收敛后的稳定读数**（Linux 上 0 与 6 都是合法不动点）。
 *
 * ⇒ 所以：**收敛前那个读数哪怕「连续 1s 不变」，也不一定是最终读数**
 *   （瞬态自己也是一段稳定的读数）
 *   ⇒ 必须**等到读数落回阈值内**才用它去断言。
 *
 * ⚠️ ⚠️ **在 Linux CI 上它落不回来** ⇒ 等到超时 ⇒ 把最后的读数交给判定 ⇒ **判定红**
 *   ⇒ ⇒ **那几条用例在 CI 上就是红的**（**已知 · 按设计** ⇒ 那正是 bug 的现场
 *   ⇒ **功能修复另开单** ⇒ 本单**刻意不给 6px 容差**）。
 *
 * ## 等不到怎么办（**不许拿不稳的读数去断言**）
 *
 * - 真溢出（例如 2px / 25px / 300px）⇒ **永远落不回阈值内** ⇒ 等到超时
 *   ⇒ 把最后的读数交给判定 ⇒ **判定红**（这正是我们要的）；
 * - ⚠️ **所以「用例跑了 20 多秒才红」是预期的**，不是卡死。
 */
export async function waitForStableHeight(
  page: Page,
  options: WaitForStableHeightOptions = {},
): Promise<ContentOverflowMeasurement> {
  const settleMs = options.settleMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const intervalMs = options.intervalMs ?? 100;
  const maxOverflowPx = options.maxOverflowPx ?? OVERFLOW_TOLERANCE_PX;

  // ① 字体先到位（最多等 2s —— 字体一直不到位也不能把用例卡死）
  await page.evaluate(() =>
    Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]),
  );

  const deadline = Date.now() + timeoutMs;
  let previous = await measureContentOverflow(page);
  let lastChangedAt = Date.now();

  while (Date.now() < deadline) {
    await page.waitForTimeout(intervalMs);
    const current = await measureContentOverflow(page);
    if (!sameMeasurement(current, previous)) {
      previous = current;
      lastChangedAt = Date.now();
      continue;
    }
    // 读数已经连续 `settleMs` 没变了
    if (Date.now() - lastChangedAt < settleMs) {
      continue;
    }
    // 稳了、而且落回阈值内 ⇒ 这就是最终读数
    if (current.overflowPx <= maxOverflowPx) {
      logCrossPlatformProbe(current, maxOverflowPx);
      return current;
    }
    // 稳了但还超着阈值 ⇒ 可能是真溢出（那就等超时）· 也可能是长瞬态（那就等它落回来）
  }

  // ⚠️ 超时了 ⇒ 把最后的读数交给判定去判（真溢出 ⇒ 判定红）
  logCrossPlatformProbe(previous, maxOverflowPx);
  return previous;
}

/**
 * ⭐ **跨平台探针（issue #447）**
 *
 * 把「**稳定之后重取的那个数**」打到 stdout ⇒ **CI（Linux）的日志里就能读到它**
 * ⇒ 这样跨平台的实测值是**实测的**，不是猜的。
 *
 * ### 各平台稳定后的实测值
 *
 * | 平台 | 稳定后溢出（px） | 说明 |
 * | ---- | ---------------- | ---- |
 * | **Windows（本地）** | **0** | 本机实测（2026-12-20） |
 * | **Linux（CI · ubuntu-latest）** | **6** | 实测（run `50572935141` ⇒ `0:0,102:0,206:6,…,14952:6` ⇒ 稳定态，15 秒不回 0）⇒ **CI 上那几条用例会红（已知 · 按设计）** |
 * | **macOS** | **未测** | ⚠️ **本机无 macOS 环境，未测**（不许编造） |
 */
function logCrossPlatformProbe(
  measurement: ContentOverflowMeasurement,
  maxOverflowPx: number,
): void {
  // eslint-disable-next-line no-console
  console.log(
    `#447 跨平台实测：稳定后溢出 = ${measurement.overflowPx} px` +
      `（内容区 ${measurement.contentOverflowPx}px · 文档 ${measurement.documentOverflowPx}px` +
      ` · 容器高 ${measurement.containerHeightPx}px · 阈值 ${maxOverflowPx}px）`,
  );
}
