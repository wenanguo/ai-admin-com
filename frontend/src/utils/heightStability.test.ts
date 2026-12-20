/**
 * 「内容区溢出判定」的钉子（issue #447）。
 *
 * ⚠️ **这个文件是「阈值没被放宽、仍能抓住真问题」的可证依据**：
 *   e2e 的断言调的是同一个纯函数（`src/utils/heightStability.ts`）
 *   ⇒ 这里钉住「0px 过 · 1px 过 · **2px 起抓住** · 6px / 25px / 300px / 374px 都抓住」，
 *     e2e 就没法悄悄变成「永远绿」。
 *
 * ### 口径 C（需求人员 2026-12-20 拍板）
 *
 * - 默认阈值 = **1px**（取整余量）⇒ **0px 过 · 1px 过 · 2px 抓住**；
 * - 传 `maxOverflowPx: 0`（最严口径）⇒ **1px 就被抓**；
 * - ⚠️ **不给相对容差**（不给「内容区高度的 0.5%」 ⇒ 不给 5px）
 *   ⇒ 也不拿历史上那个 **6px** 当阈值依据（**6px 是瞬态曲线的中间采样值，不是真溢出**）。
 */
import { describe, expect, it } from 'vitest';
import { judgeContentOverflow, OVERFLOW_TOLERANCE_PX } from './heightStability';

describe('judgeContentOverflow（issue #447）', () => {
  it('默认阈值 = 1px（取整余量）', () => {
    expect(OVERFLOW_TOLERANCE_PX).toBe(1);
    expect(judgeContentOverflow({ overflowPx: 0 }).tolerancePx).toBe(
      OVERFLOW_TOLERANCE_PX,
    );
  });

  it('0px（本地与 Linux 收敛后的实测值）⇒ 通过', () => {
    const verdict = judgeContentOverflow({ overflowPx: 0 });
    expect(verdict.ok).toBe(true);
  });

  it('1px（= 阈值本身，取整余量内）⇒ 通过', () => {
    const verdict = judgeContentOverflow({ overflowPx: 1 });
    expect(verdict.ok).toBe(true);
    expect(verdict.tolerancePx).toBe(1);
  });

  it('⚠️ 2px（**超过 1px 阈值的最小真溢出**）⇒ 必须抓住', () => {
    const verdict = judgeContentOverflow({ overflowPx: 2 });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('2px');
  });

  it('6px（CI 上历史失败时收到的那个值）⇒ 抓住', () => {
    // ⚠️ 6px 只是**瞬态曲线上的中间采样值**（不是阈值依据）
    //   ⇒ 但只要它还 > 1px，就必须被抓住。
    const verdict = judgeContentOverflow({ overflowPx: 6 });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('6px');
  });

  it('25px（issue #306 的真实回归：内容区多出 25px）⇒ 抓住', () => {
    const verdict = judgeContentOverflow({ overflowPx: 25 });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('25px');
  });

  it('300px（人为造的真实溢出）⇒ 抓住', () => {
    const verdict = judgeContentOverflow({ overflowPx: 300 });
    expect(verdict.ok).toBe(false);
  });

  it('374px（issue #306 看板页签的真实回归）⇒ 抓住', () => {
    const verdict = judgeContentOverflow({ overflowPx: 374 });
    expect(verdict.ok).toBe(false);
  });

  it('⚠️ 传 maxOverflowPx: 0（最严口径）⇒ 1px 就被抓', () => {
    const verdict = judgeContentOverflow({ overflowPx: 1, maxOverflowPx: 0 });
    expect(verdict.ok).toBe(false);
    expect(verdict.tolerancePx).toBe(0);
  });

  it('传 maxOverflowPx: 0（最严口径）⇒ 0px 仍过', () => {
    const verdict = judgeContentOverflow({ overflowPx: 0, maxOverflowPx: 0 });
    expect(verdict.ok).toBe(true);
    expect(verdict.tolerancePx).toBe(0);
  });

  it('边界：正好等于阈值 ⇒ 通过；阈值 + 1px ⇒ 抓住', () => {
    expect(judgeContentOverflow({ overflowPx: 1 }).ok).toBe(true);
    expect(judgeContentOverflow({ overflowPx: 2 }).ok).toBe(false);
    expect(judgeContentOverflow({ overflowPx: 0, maxOverflowPx: 0 }).ok).toBe(
      true,
    );
    expect(judgeContentOverflow({ overflowPx: 1, maxOverflowPx: 0 }).ok).toBe(
      false,
    );
  });

  it('失败时理由里带数字（人看得懂）', () => {
    const verdict = judgeContentOverflow({
      overflowPx: 42,
      label: '详情页「任务」页签',
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('详情页「任务」页签');
    expect(verdict.reason).toContain('42px');
  });
});
