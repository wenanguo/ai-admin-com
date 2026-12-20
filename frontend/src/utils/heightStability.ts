/**
 * 「内容区自己滚了多少」的判定口径（issue #447）。
 *
 * ## 为什么要有它（**这是纯函数 ⇒ 能被单测钉住**）
 *
 * 原本的 e2e 断言是「内容区自己滚的量 == 0」（或 ≤ 1px）
 * ⇒ 那是**拿绝对值 0 当基准** ⇒ 只要布局链上有任何一处**取整残差**，
 *   断言就会红 —— 而那个残差**与页面有没有真问题无关**。
 *
 * ⇒ 这里把判定抽成一个**纯函数**：给它「溢出量」与「阈值」，它给结论。
 *   e2e 调它、单测也调它 ⇒ 「阈值没被放宽、仍能抓住真问题」这件事**可证**。
 *
 * ## ⭐ 口径 C（需求人员 2026-12-20 拍板）
 *
 * **阈值一行都不动**：
 * - 原来是 `toBe(0)` 的地方 ⇒ 仍与 **0** 比；
 * - 原来是 `toBeLessThanOrEqual(1)` 的地方 ⇒ 仍与 **1** 比。
 *
 * ⇒ **不许**改写成「`toBeLessThanOrEqual(容差)`」这种**相对容差**写法。
 *
 * ### 容差只允许是「1px 的取整余量」
 *
 * 内容区的高度是**一串各自取整的量**加出来的 ⇒ 合计误差上界 ≈ 取整项个数 × 1px
 * ⇒ 留 **1px** 的取整余量就够（**不是**相对量，**不是** 5px，**也不是** 6px）。
 *
 * ### ⭐ Linux CI 实测：6px 是**稳定态**，不是瞬态（issue #447 · run `50572935141`）
 *
 * ```
 * 0:0,102:0,206:6,306:6,406:6,507:6,607:6,707:6,807:6,907:6,1008:6,…,14952:6
 * ```
 *
 * ⇒ **从 206ms 起恒为 6，连续 150 个采样点、15 秒，一个点都没回 0**
 * ⇒ ⇒ **6px 是「收敛后的稳定读数」**（Linux 上）⇒ **不是**一个会自己消失的瞬态。
 *
 * ⇒ **为什么不给它容差**：6px 是**真实、稳定的溢出**（内容区真的多出一条 6px 的滚动条）
 *   ⇒ 给它容差 = **把一个真实缺陷永久藏起来** ⇒ 与「必须能抓住真问题」直接冲突
 *   ⇒ ⇒ **阈值一行都不动**（`toBe(0)` 仍与 0 比 · `toBeLessThanOrEqual(1)` 仍与 1 比）
 *   ⇒ ⇒ **功能修复另开单**（根因在 `useContentHeight` / `useTableBodyHeight` 的取整口径）。
 *
 * ### ⭐ 为什么不用「6px」当阈值依据（需求人员明确否掉的那条）
 *
 * - 6px **不是**「一个真实溢出的量」这么单纯 —— 它是**不动点迭代在分数位置 round 出来的差**
 *   （`occupied()` 用 `getBoundingClientRect().height` 的**小数**（实测 108.55）
 *   配两处 `Math.round`）⇒ 拿它反推阈值 = **用一个症状定阈值** ⇒ 不成立；
 * - 而且「**必须抓住 6px**」这个前提**本身就是错的** ⇒ 真正的真溢出是
 *   「**稳定之后仍然 > 0**」的那个值 —— 而它在 Linux 上**就是 6** ⇒ ⇒ **必须红**。
 *
 * ### ⭐ 0 与 6 **都是合法不动点**（这才是 flaky 的真正机制）
 *
 * - 同一份 app 代码（两次诊断之间 `frontend/src` **零改动**）：
 *   一次收敛到 **0**（run `50553764233`）· 一次收敛到 **6**（run `50572935141`）；
 * - 两个 nudge（`resize` 事件 / 表格重挂）都 **before:6 → after:6** ⇒ **收敛了，但收敛在 6**；
 * - ⇒ ⇒ **flaky 不是「量早了」，而是「不动点迭代收敛到哪个不动点」本身时序相关**
 *   ⇒ ⇒ **功能修复另开单**（让两个不动点收敛成一个）。
 *
 * ## 铁证：不是任何提交的回归
 *
 * `git diff --stat e380cc9b 6cf68d04 -- frontend/` **零差异**
 * ⇒ **同一份代码**一次绿一次红 ⇒ 与代码无关 ⇒ 是**时序**问题。
 */

/**
 * 判定阈值（px）—— **绝对阈值**，不是相对量。
 *
 * - **1px** = 「取整余量」：内容区高度是**一串各自取整的量**加出来的
 *   ⇒ 合计的误差上界 ≈ 取整项的个数 × 1px ⇒ 留 1px 够用。
 * - ⚠️ **不给 5px / 不给「内容区高度的 0.5%」** ⇒ 那是**相对容差**，
 *   会把「多出一条几 px 的滚动条」这种真问题放过 ⇒ 需求人员已否。
 */
export const OVERFLOW_TOLERANCE_PX = 1;

/** 判定结果。 */
export type ContentOverflowJudgement = {
  /** 判定是否通过（true = 内容区没有多出一条滚动条）。 */
  ok: boolean;
  /** 量到的溢出量（px）—— 断言直接拿它跟 {@link ContentOverflowJudgement.tolerancePx} 比。 */
  overflowPx: number;
  /** 这次用的阈值（px）—— 打印出来让人看得见。 */
  tolerancePx: number;
  /** 人话理由（失败时直接当断言消息用）。 */
  reason: string;
};

/**
 * 判定「内容区有没有多出一条滚动条」。
 *
 * @param input.overflowPx 内容区（或整篇文档）自己滚了多少（px）
 * @param input.maxOverflowPx **允许的最大溢出量**（px）—— 默认 {@link OVERFLOW_TOLERANCE_PX}
 *   （1px 取整余量）⇒ 调用方可以传回**各自原来的阈值**（0 或 1）。
 * @param input.label 断言的名字（失败时写进理由里）
 */
export function judgeContentOverflow(input: {
  overflowPx: number;
  maxOverflowPx?: number;
  label?: string;
}): ContentOverflowJudgement {
  const tolerancePx =
    input.maxOverflowPx === undefined
      ? OVERFLOW_TOLERANCE_PX
      : input.maxOverflowPx;
  const overflowPx = Number.isFinite(input.overflowPx) ? input.overflowPx : 0;
  const who = input.label ? `${input.label}：` : '';
  if (overflowPx > tolerancePx) {
    return {
      ok: false,
      overflowPx,
      tolerancePx,
      reason: `${who}内容区自己滚了 ${overflowPx}px（阈值 ${tolerancePx}px）⇒ 页面多出一条滚动条`,
    };
  }
  return {
    ok: true,
    overflowPx,
    tolerancePx,
    reason: `${who}内容区自己滚了 ${overflowPx}px（阈值 ${tolerancePx}px）`,
  };
}
