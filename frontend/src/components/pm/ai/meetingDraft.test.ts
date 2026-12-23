/**
 * **会议纪要总结草稿骨架**的单测（issue #523 · PRD §7.5）。
 *
 * 钉死：四段（decisions / actions / risks / questions）解析、缺一段就抛异常、
 * 行动项 ⇒ `pm_task/create` 的入参（必填集与 `TaskModalForm` 一致）。
 */
import { describe, expect, it } from 'vitest';
import {
  buildMeetingMessage,
  buildTaskCreateParams,
  parseMeetingSummary,
  toMeetingRiskRows,
} from './meetingDraft';

/** 一份合规的四段总结。 */
const VALID_SUMMARY = {
  decisions: [{ text: '先做灰度', owner: '张三', due: '下周五' }],
  actions: [{ text: '补一份压测报告', owner: '李四', priority: 'P1' }],
  risks: [
    {
      text: '灰度期间可能影响老用户',
      category: 'compliance',
      probability: 2,
      impact: 4,
      mitigation_plan: '加开关',
    },
  ],
  questions: [{ text: '灰度比例定多少？' }],
};

/** 建任务时的上下文（当前登录用户 id = 9）。 */
const CONTEXT = {
  projectId: 7,
  reporterId: 9,
  typeCode: 'feature',
  statusCode: 'todo',
  priorityCode: 'P3',
};

describe('解析会议总结（issue #523）', () => {
  it('四段都解析出来', () => {
    const parsed = parseMeetingSummary(VALID_SUMMARY);
    expect(parsed.decisions).toHaveLength(1);
    expect(parsed.actions[0].text).toBe('补一份压测报告');
    expect(parsed.risks[0].category).toBe('compliance');
    expect(parsed.questions[0].text).toBe('灰度比例定多少？');
  });

  it('缺一段 ⇒ 抛异常（⇒ 零落库）', () => {
    expect(() =>
      parseMeetingSummary({ decisions: [], actions: [], risks: [] }),
    ).toThrow(/questions/);
    expect(() =>
      parseMeetingSummary({ ...VALID_SUMMARY, actions: 'x' }),
    ).toThrow(/actions/);
    expect(() => parseMeetingSummary(null)).toThrow();
  });

  it('行动项缺内容 ⇒ 抛异常', () => {
    expect(() =>
      parseMeetingSummary({ ...VALID_SUMMARY, actions: [{ owner: '张三' }] }),
    ).toThrow(/actions/);
  });
});

describe('建任务的入参（issue #523）', () => {
  it('必填集与 TaskModalForm 一致', () => {
    const parsed = parseMeetingSummary(VALID_SUMMARY);
    const result = buildTaskCreateParams(parsed.actions[0], CONTEXT);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params.project_id).toBe(7);
    expect(result.params.title).toBe('补一份压测报告');
    expect(result.params.type_code).toBe('feature');
    expect(result.params.status_code).toBe('todo');
    expect(result.params.priority_code).toBe('P3');
    expect(result.params.reporter_id).toBe(9);
    expect(result.params.sort_order).toBe(0);
    expect(result.params.created_via_code).toBe('manual');
  });

  it('拿不到当前登录用户 ⇒ 不许建', () => {
    const parsed = parseMeetingSummary(VALID_SUMMARY);
    const result = buildTaskCreateParams(parsed.actions[0], {
      ...CONTEXT,
      reporterId: null,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/当前登录用户/);
  });
});

describe('会议里的风险 ⇒ 风险草稿行（issue #523）', () => {
  it('与「风险建议」共用同一套骨架', () => {
    const parsed = parseMeetingSummary(VALID_SUMMARY);
    const rows = toMeetingRiskRows(parsed.risks);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('灰度期间可能影响老用户');
    expect(rows[0].rawCategory).toBe('compliance');
    expect(rows[0].selected).toBe(true);
  });
});

describe('会议内容消息（issue #523）', () => {
  it('带上会议名称与原文', () => {
    const message = buildMeetingMessage({
      meetingTitle: '周会',
      meetingTime: '2026-12-23 10:00:00',
      content: '张三说要先做灰度。',
    });
    expect(message).toContain('周会');
    expect(message).toContain('张三说要先做灰度。');
  });
});
