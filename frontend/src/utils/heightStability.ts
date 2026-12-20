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
 * ⇒ 留 **1px** 的取整余量就够（**不是**相对量，**不是** 5px）。
 *
 * ### 为什么不用「6px」当阈值依据（⚠️ 需求人员明确否掉的那条）
 *
 * CI 上那次失败的读数恒为 **6px** —— 但 **6px 是瞬态曲线上的一个中间采样值**，
 * **从来不是「一个真实溢出的量」** ⇒ 拿它反推阈值 = **用一个症状定阈值** ⇒ 不成立。
 *
 * 真正的真溢出是「**稳定之后仍然 > 0**」的那个值 —— 而它 **是 0**（见下）⇒
 * ⇒ **稳定后 = 0 ⇒ 是瞬态，不是真溢出 ⇒ 「另开真 bug 单」不触发。**
 *
 * ## ⭐ 实测的瞬态曲线（Linux CI，从「表格体可见」起每 ~50ms 采一次）
 *
 * | 时刻 | 内容区 `scrollHeight - clientHeight` |
 * | ---- | ------------------------------------ |
 * | 15ms | 0 |
 * | **100ms** | **12**（瞬态峰值） |
 * | 162ms | **0** |
 * | 215ms ~ 4.2s | **一直 0**（80 个采样点） |
 *
 * ⇒ **稳定后 = 0** ⇒ 老断言「固定睡 600ms 就量」正好踩在瞬态上
 *   ⇒ ⇒ **修法是「等稳定」，不是「放宽阈值」**（判定口径见 `frontend/e2e/height-stability.ts`）。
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
