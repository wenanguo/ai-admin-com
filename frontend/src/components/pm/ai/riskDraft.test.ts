/**
 * **AI 风险草稿骨架**的单测（issue #523）。
 *
 * 钉死四件事：
 * 1. 结构不合规 ⇒ **抛异常**（⇒ 调用方零落库）；
 * 2. 建风险前**逐条校验**（标题 / 分类 / 概率 / 影响 / 负责人）；
 * 3. 建出来的入参：`category_code` 是**字典真实值** · `score` = 概率 × 影响
 *    （后端只存不算）· `created_via_code` = `ai_suggested`；
 * 4. 上下文消息里带着项目的事实（已有的风险 / 里程碑 / 任务）。
 */
import { describe, expect, it } from 'vitest';
import type { DictOption } from '@/components/pm/useDictOptions';
import { computeRiskScore } from './riskCategory';
import {
  buildRiskContextMessage,
  buildRiskCreateParams,
  parseRiskSuggestions,
  resolveRowCategoryCode,
  toRiskDraftRows,
} from './riskDraft';

const CATEGORY_OPTIONS: DictOption[] = [
  { label: '进度风险', value: 'schedule' },
  { label: '范围风险', value: 'scope' },
  { label: '质量风险', value: 'quality' },
  { label: '资源风险', value: 'resource' },
  { label: '合规风险', value: 'compliance' },
];

/** 建风险时的上下文（当前登录用户 id = 9）。 */
const CONTEXT = {
  projectId: 7,
  ownerId: 9,
  statusCode: 'identified',
  categoryOptions: CATEGORY_OPTIONS,
};

/** 一条合规的建议。 */
const VALID_SUGGESTION = {
  title: '第三方接口可能延期',
  description: '供应商要多两周',
  category: 'schedule',
  probability: 4,
  impact: 3,
  mitigation_plan: '先做降级方案',
};

describe('解析模型给的风险建议（issue #523）', () => {
  it('合规的建议解析出来', () => {
    const parsed = parseRiskSuggestions({ suggestions: [VALID_SUGGESTION] });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('第三方接口可能延期');
    expect(parsed[0].category).toBe('schedule');
  });

  it('结构不合规 ⇒ 抛异常（⇒ 零落库）', () => {
    expect(() => parseRiskSuggestions({})).toThrow(/suggestions/);
    expect(() => parseRiskSuggestions({ suggestions: 'x' })).toThrow(
      /suggestions/,
    );
    expect(() =>
      parseRiskSuggestions({ suggestions: [{ category: 'schedule' }] }),
    ).toThrow(/标题/);
    expect(() =>
      parseRiskSuggestions({
        suggestions: [{ ...VALID_SUGGESTION, probability: '高' }],
      }),
    ).toThrow(/概率/);
  });
});

describe('建风险的入参（issue #523）', () => {
  it('分类映射成字典真实值 · 分数 = 概率 × 影响 · 来源 = AI 建议', () => {
    const rows = toRiskDraftRows(parseRiskSuggestions({ suggestions: [VALID_SUGGESTION] }));
    const result = buildRiskCreateParams(rows[0], CONTEXT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params.category_code).toBe('schedule');
    expect(result.params.probability).toBe(4);
    expect(result.params.impact).toBe(3);
    // ⛔ **不传 score**：PRD §6.5 / INV-08 ⇒ 它由后端按 概率 × 影响 算
    //    ⇒ 前端传了会覆盖后端算出来的值 ⇒ ⇒ 入参里**不许有这个键**
    expect('score' in result.params).toBe(false);
    expect(result.params.score).toBeUndefined();
    // ⭐ 展示层仍然算得出这个数（只给人看 ⇒ 不进 payload）
    expect(
      computeRiskScore(result.params.probability, result.params.impact),
    ).toBe(12);
    expect(result.params.status_code).toBe('identified');
    expect(result.params.owner_id).toBe(9);
    expect(result.params.created_via_code).toBe('ai_suggested');
    expect(result.params.ai_suggestion).not.toBeNull();
  });

  it('中文分类 ⇒ 一样映射到字典线上码', () => {
    const rows = toRiskDraftRows(
      parseRiskSuggestions({
        suggestions: [{ ...VALID_SUGGESTION, category: '进度' }],
      }),
    );
    expect(resolveRowCategoryCode(rows[0], CATEGORY_OPTIONS)).toBe('schedule');
  });

  it('标题为空 ⇒ 不许建', () => {
    const rows = toRiskDraftRows(
      parseRiskSuggestions({ suggestions: [{ ...VALID_SUGGESTION }] }),
    );
    rows[0].title = '   ';
    const result = buildRiskCreateParams(rows[0], CONTEXT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/标题/);
  });

  it('分类映射不到 ⇒ 不许建', () => {
    const rows = toRiskDraftRows(
      parseRiskSuggestions({
        suggestions: [{ ...VALID_SUGGESTION, category: '财务' }],
      }),
    );
    const result = buildRiskCreateParams(rows[0], CONTEXT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/分类/);
  });

  it('概率 / 影响越界 ⇒ 不许建', () => {
    const rows = toRiskDraftRows(
      parseRiskSuggestions({ suggestions: [{ ...VALID_SUGGESTION }] }),
    );
    rows[0].probability = 7;
    expect(buildRiskCreateParams(rows[0], CONTEXT).ok).toBe(false);
    rows[0].probability = 3;
    rows[0].impact = 0;
    expect(buildRiskCreateParams(rows[0], CONTEXT).ok).toBe(false);
  });

  it('拿不到当前登录用户 ⇒ 不许建（负责人必填）', () => {
    const rows = toRiskDraftRows(
      parseRiskSuggestions({ suggestions: [{ ...VALID_SUGGESTION }] }),
    );
    const result = buildRiskCreateParams(rows[0], {
      ...CONTEXT,
      ownerId: null,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/当前登录用户/);
  });
});

describe('项目上下文消息（issue #523）', () => {
  it('带着项目 id · 已有风险 · 里程碑 · 任务', () => {
    const message = buildRiskContextMessage({
      projectId: 7,
      projectName: '星火',
      risks: [
        {
          title: '已有风险',
          category_code: 'schedule',
          probability: 3,
          impact: 2,
          status_code: 'identified',
        },
      ],
      milestones: [{ name: 'M1', status_code: 'doing', due_date: '2026-12-31' }],
      tasks: [{ title: 'T1', status_code: 'todo', due_date: '2026-12-20' }],
    });
    expect(message).toContain('project_id: 7');
    expect(message).toContain('已有风险');
    expect(message).toContain('M1');
    expect(message).toContain('T1');
  });
});
