/**
 * 单测 —— 项目助理的**意图清单 + 取数配方**（issue #524）。
 *
 * 钉死四件事：
 * 1. **10 类枚举**（PRD §7.4 一次建全）+ **7 类可用**（缺的 3 类 `supported: false`）；
 * 2. **降级下拉只列可用的 7 类**（⛔ 依赖 / 历史 / 文档不许出现）；
 * 3. 每个可用意图**都有一份取数配方**（且只含 4 个合法词）；
 * 4. `resolveNeeds` = 配方 **∪** 模型给的合法 `need`（模型只能加不能减 · 非法词丢掉）。
 */
import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_INTENTS,
  CONTEXT_NEEDS,
  INTENT_RECIPES,
  intentLabel,
  isAssistantIntent,
  isContextNeed,
  isSupportedIntent,
  resolveNeeds,
  SUPPORTED_INTENT_IDS,
  SUPPORTED_INTENTS,
} from './intents';

describe('项目助理 · 意图清单（issue #524）', () => {
  it('枚举按 PRD 建全 10 类（顺序 = PRD 表格行序）', () => {
    expect(ASSISTANT_INTENTS.map((item) => item.value)).toEqual([
      'progress_query',
      'owner_query',
      'risk_query',
      'workload_query',
      'dependency_query',
      'history_query',
      'summary_query',
      'sla_query',
      'document_query',
      'suggestion_query',
    ]);
  });

  it('第一版可用 7 类（缺的 3 类 supported: false）', () => {
    expect(SUPPORTED_INTENT_IDS).toEqual([
      'progress_query',
      'owner_query',
      'risk_query',
      'workload_query',
      'summary_query',
      'sla_query',
      'suggestion_query',
    ]);
    const unsupported = ASSISTANT_INTENTS.filter((item) => !item.supported);
    expect(unsupported.map((item) => item.value)).toEqual([
      'dependency_query',
      'history_query',
      'document_query',
    ]);
  });

  it('降级下拉只列可用的 7 类（⛔ 依赖 / 历史 / 文档不许出现）', () => {
    const labels = SUPPORTED_INTENTS.map((item) => item.label);
    expect(labels).toHaveLength(7);
    expect(labels.join(' / ')).not.toContain('依赖');
    expect(labels.join(' / ')).not.toContain('历史');
    expect(labels.join(' / ')).not.toContain('文档');
  });

  it('每个意图都有中文文案（owner 的界面文案是「负责人查询」）', () => {
    for (const item of ASSISTANT_INTENTS) {
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.label).toMatch(/[一-鿿]/);
    }
    expect(intentLabel('owner_query')).toBe('负责人查询');
  });

  it('上下文词表 4 个', () => {
    expect(CONTEXT_NEEDS.map((item) => item.value)).toEqual([
      'project',
      'tasks',
      'milestones',
      'risks',
    ]);
  });
});

describe('项目助理 · 取数配方（issue #524）', () => {
  it('每个可用意图都有配方（⛔ 不可用的 3 类没有配方）', () => {
    expect(Object.keys(INTENT_RECIPES).sort()).toEqual(
      [...SUPPORTED_INTENT_IDS].sort(),
    );
  });

  it('配方非空且只含合法的上下文词', () => {
    for (const [intent, needs] of Object.entries(INTENT_RECIPES)) {
      expect(needs.length).toBeGreaterThan(0);
      for (const need of needs) {
        expect(isContextNeed(need)).toBe(true);
      }
      expect(isSupportedIntent(intent)).toBe(true);
    }
  });

  it('配方覆盖了 4 个上下文词（每个意图都至少要项目本身）', () => {
    const all = new Set(Object.values(INTENT_RECIPES).flat());
    expect([...all].sort()).toEqual([
      'milestones',
      'project',
      'risks',
      'tasks',
    ]);
    for (const needs of Object.values(INTENT_RECIPES)) {
      expect(needs).toContain('project');
    }
  });
});

describe('项目助理 · resolveNeeds（issue #524）', () => {
  it('模型没给 need ⇒ 就是配方', () => {
    expect(resolveNeeds('risk_query', [])).toEqual(['project', 'risks']);
  });

  it('模型给的 need 只能加不能减（配方是下界）', () => {
    const result = resolveNeeds('risk_query', ['tasks']);
    expect(result).toContain('project');
    expect(result).toContain('risks');
    expect(result).toContain('tasks');
  });

  it('非法词被丢掉（不许拼出不存在的端点）', () => {
    expect(resolveNeeds('risk_query', ['bogus', 'tasks'])).toEqual([
      'project',
      'risks',
      'tasks',
    ]);
  });

  it('不重复', () => {
    expect(resolveNeeds('risk_query', ['risks', 'project'])).toEqual([
      'project',
      'risks',
    ]);
  });
});

describe('项目助理 · 类型守卫（issue #524）', () => {
  it('isAssistantIntent：认 10 个、不认别的', () => {
    expect(isAssistantIntent('progress_query')).toBe(true);
    expect(isAssistantIntent('document_query')).toBe(true);
    expect(isAssistantIntent('nope')).toBe(false);
    expect(isAssistantIntent(undefined)).toBe(false);
  });

  it('isSupportedIntent：只认可用的 7 个', () => {
    expect(isSupportedIntent('progress_query')).toBe(true);
    expect(isSupportedIntent('dependency_query')).toBe(false);
    expect(isSupportedIntent('document_query')).toBe(false);
  });
});
