/**
 * **风险分类映射**的单测（issue #523）。
 *
 * 钉死：AI 给的英文名 / 中文名 ⇒ **字典里的真实值**；映射不到 ⇒ `null`
 * （⇒ 那一条不许落库）。
 */
import { describe, expect, it } from 'vitest';
import type { DictOption } from '@/components/pm/useDictOptions';
import {
  CANONICAL_RISK_CATEGORIES,
  computeRiskScore,
  mapRiskCategory,
  normalizeScale,
  resolveRiskStatusCode,
} from './riskCategory';

/** 字典 `module_pm_risk_category` 的真实选项（形状对齐后端）。 */
const CATEGORY_OPTIONS: DictOption[] = [
  { label: '进度风险', value: 'schedule' },
  { label: '范围风险', value: 'scope' },
  { label: '质量风险', value: 'quality' },
  { label: '资源风险', value: 'resource' },
  { label: '合规风险', value: 'compliance' },
];

/** 字典 `module_pm_risk_status` 的真实选项。 */
const STATUS_OPTIONS: DictOption[] = [
  { label: '已识别', value: 'identified' },
  { label: '分析中', value: 'analyzing' },
];

describe('风险分类映射（issue #523）', () => {
  it('AI 给的英文线上码 ⇒ 直接命中字典', () => {
    expect(mapRiskCategory('schedule', CATEGORY_OPTIONS)).toBe('schedule');
    expect(mapRiskCategory('COMPLIANCE', CATEGORY_OPTIONS)).toBe('compliance');
  });

  it('AI 给的中文标签 ⇒ 映射到字典的线上码', () => {
    expect(mapRiskCategory('进度风险', CATEGORY_OPTIONS)).toBe('schedule');
    expect(mapRiskCategory('合规风险', CATEGORY_OPTIONS)).toBe('compliance');
  });

  it('AI 给的中文说法（不在字典标签里）⇒ 按别名表映射', () => {
    expect(mapRiskCategory('进度', CATEGORY_OPTIONS)).toBe('schedule');
    expect(mapRiskCategory('延期', CATEGORY_OPTIONS)).toBe('schedule');
    expect(mapRiskCategory('需求蔓延', CATEGORY_OPTIONS)).toBe('scope');
    expect(mapRiskCategory('人手不足', CATEGORY_OPTIONS)).toBe('resource');
  });

  it('映射不到 ⇒ null（⇒ 那一条不许落库）', () => {
    expect(mapRiskCategory('财务', CATEGORY_OPTIONS)).toBeNull();
    expect(mapRiskCategory('', CATEGORY_OPTIONS)).toBeNull();
    expect(mapRiskCategory(undefined, CATEGORY_OPTIONS)).toBeNull();
  });

  it('字典里没有这一类 ⇒ null（不许瞎猜）', () => {
    const onlySchedule: DictOption[] = [{ label: '进度风险', value: 'schedule' }];
    expect(mapRiskCategory('compliance', onlySchedule)).toBeNull();
    expect(mapRiskCategory('合规', onlySchedule)).toBeNull();
  });

  it('字典整个没加载出来 ⇒ 退回 PRD §6.5 的线上码', () => {
    expect(mapRiskCategory('schedule', [])).toBe('schedule');
    expect(mapRiskCategory('合规', [])).toBe('compliance');
    expect(mapRiskCategory('财务', [])).toBeNull();
  });

  it('五个合法分类与 PRD §6.5 一致', () => {
    expect([...CANONICAL_RISK_CATEGORIES]).toEqual([
      'schedule',
      'scope',
      'quality',
      'resource',
      'compliance',
    ]);
  });
});

describe('概率 / 影响的规整（issue #523）', () => {
  it('1..5 的整数原样通过', () => {
    expect(normalizeScale(1)).toBe(1);
    expect(normalizeScale(5)).toBe(5);
  });

  it('越界 / 小数 / 非数字 ⇒ null', () => {
    expect(normalizeScale(0)).toBeNull();
    expect(normalizeScale(6)).toBeNull();
    expect(normalizeScale(3.5)).toBeNull();
    expect(normalizeScale('abc')).toBeNull();
    expect(normalizeScale(null)).toBeNull();
    expect(normalizeScale(undefined)).toBeNull();
  });
});

describe('展示用的分数（issue #523 · 需求人员的合并前确认）', () => {
  it('= 概率 × 影响（只给人看 ⇒ 不进 create 入参）', () => {
    expect(computeRiskScore(4, 3)).toBe(12);
    expect(computeRiskScore(1, 1)).toBe(1);
    expect(computeRiskScore(5, 5)).toBe(25);
  });

  it('入参不合法 ⇒ null', () => {
    expect(computeRiskScore(0, 3)).toBeNull();
    expect(computeRiskScore(3, 7)).toBeNull();
    expect(computeRiskScore(null, 3)).toBeNull();
    expect(computeRiskScore(undefined, undefined)).toBeNull();
  });
});

describe('风险状态码（issue #523）', () => {
  it('优先用 PRD §6.5 的默认值 identified', () => {
    expect(resolveRiskStatusCode(STATUS_OPTIONS)).toBe('identified');
  });

  it('字典里没有 identified ⇒ 用第一个选项', () => {
    expect(resolveRiskStatusCode([{ label: '分析中', value: 'analyzing' }])).toBe(
      'analyzing',
    );
  });

  it('字典是空的 ⇒ 退回 identified', () => {
    expect(resolveRiskStatusCode([])).toBe('identified');
  });
});
