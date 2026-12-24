/**
 * 单测 —— 项目助理的**取数 + 上下文组装**（issue #524）。
 *
 * 钉死六件事：
 * 1. ⭐ **取不到就如实说查不到**（空列表 ⇒ 上下文里有「查不到」）；
 * 2. ⭐ **不许编造**（上下文里只有真实传入的项目名 ⇒ 没有别的名字）；
 * 3. **提示词**带着「查不到就说查不到、禁止编造」的硬约束；
 * 4. **引用清单**能看出数据来自哪个项目 / 哪些任务（空 ⇒ 不给条目）；
 * 5. **每个意图有自己的摘要**（各自的取数逻辑）；
 * 6. **只用现有的 list 端点**（`needs=['tasks']` ⇒ 只请求任务列表）。
 */
import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAssistantPrompt,
  buildCitations,
  CONTEXT_PAGE_SIZE,
  fetchAssistantContext,
  formatAssistantContext,
  intentSummary,
} from './context';
import type { AssistantContext } from './intents';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/** 造一个上下文（默认：项目 + 3 个任务 + 1 个里程碑 + 1 条风险）。 */
function makeContext(
  overrides: Partial<AssistantContext> = {},
): AssistantContext {
  return {
    projectId: 12,
    intent: 'progress_query',
    needs: ['project', 'tasks', 'milestones', 'risks'],
    project: {
      id: 12,
      name: '星河项目',
      code: 'PRJ-001',
      status_code: 'in_progress',
    },
    projectError: null,
    tasks: [
      {
        id: 31,
        title: '修复登录态失效',
        status_code: 'done',
        assignee_by: { name: '张三' },
        due_date: '2026-01-05',
      },
      {
        id: 32,
        title: '补齐接口文档',
        status_code: 'todo',
        assignee_by: { name: '李四' },
        due_date: '2026-02-01',
      },
      {
        id: 33,
        title: '第三方联调',
        status_code: 'todo',
        assignee_by: null,
        due_date: null,
      },
    ],
    tasksError: null,
    tasksTotal: 3,
    milestones: [
      {
        id: 4,
        name: 'M1 基础能力',
        status_code: 'in_progress',
        progress: 50,
        due_date: '2026-02-01',
      },
    ],
    milestonesError: null,
    milestonesTotal: 1,
    risks: [
      {
        id: 7,
        title: '依赖上游接口',
        status_code: 'open',
        score: 12,
        owner_by: { name: '李四' },
      },
    ],
    risksError: null,
    risksTotal: 1,
    ...overrides,
  };
}

describe('项目助理 · 上下文格式化（issue #524）', () => {
  it('有数据 ⇒ 人可读的一段（含项目名 / 任务标题 / 任务 id）', () => {
    const text = formatAssistantContext(makeContext());
    expect(text).toContain('星河项目');
    expect(text).toContain('修复登录态失效');
    expect(text).toContain('#31');
    expect(text).toContain('M1 基础能力');
    expect(text).toContain('依赖上游接口');
  });

  it('⭐ 任务列表为空 ⇒ 明说「查不到」+「0 条」', () => {
    const text = formatAssistantContext(
      makeContext({ tasks: [], tasksTotal: 0 }),
    );
    expect(text).toContain('查不到');
    expect(text).toContain('0 条');
  });

  it('⭐ 取数失败 ⇒ 明说「查不到」+ 错误信息', () => {
    const text = formatAssistantContext(
      makeContext({ tasks: [], tasksError: '接口炸了' }),
    );
    expect(text).toContain('查不到');
    expect(text).toContain('接口炸了');
  });

  it('⭐ 不许编造：上下文里只有真实传入的项目名', () => {
    const text = formatAssistantContext(
      makeContext({ tasks: [], tasksTotal: 0 }),
    );
    expect(text).toContain('星河项目');
    // 空列表 ⇒ 不许冒出任何任务名
    expect(text).not.toContain('修复登录态失效');
    expect(text).not.toContain('编造');
  });

  it('这次没取的类别 ⇒ 整段不出现', () => {
    const text = formatAssistantContext(
      makeContext({
        needs: ['project', 'tasks'],
        tasks: [],
        tasksTotal: 0,
      }),
    );
    expect(text).not.toContain('【里程碑】');
    expect(text).not.toContain('【风险】');
  });
});

describe('项目助理 · 每个意图有自己的摘要（issue #524）', () => {
  it('进度查询 ⇒ 完成率 / 达成率 / 健康度', () => {
    const summary = intentSummary(makeContext({ intent: 'progress_query' }));
    expect(summary).toContain('任务完成');
    expect(summary).toContain('%');
  });

  it('负责人查询 ⇒ 按负责人分组', () => {
    const summary = intentSummary(makeContext({ intent: 'owner_query' }));
    expect(summary).toContain('张三');
    expect(summary).toContain('李四');
    expect(summary).toContain('未分配');
  });

  it('负载查询 ⇒ 每人几个任务', () => {
    const summary = intentSummary(makeContext({ intent: 'workload_query' }));
    expect(summary).toContain('张三：1 个任务');
  });

  it('风险查询 ⇒ 风险条数与最高分', () => {
    const summary = intentSummary(makeContext({ intent: 'risk_query' }));
    expect(summary).toContain('共 1 条风险');
    expect(summary).toContain('12');
  });

  it('SLA 查询 ⇒ 逾期清单', () => {
    const summary = intentSummary(makeContext({ intent: 'sla_query' }));
    expect(summary).toContain('已逾期');
  });

  it('总结查询 ⇒ 跨表汇总', () => {
    const summary = intentSummary(makeContext({ intent: 'summary_query' }));
    expect(summary).toContain('任务 3 个');
    expect(summary).toContain('里程碑 1 个');
    expect(summary).toContain('风险 1 条');
  });

  it('建议查询 ⇒ 综合', () => {
    const summary = intentSummary(makeContext({ intent: 'suggestion_query' }));
    expect(summary).toContain('任务完成率');
    expect(summary).toContain('风险 1 条');
  });

  it('⭐ 数据为空 ⇒ 摘要也说「查不到」', () => {
    const summary = intentSummary(
      makeContext({ intent: 'workload_query', tasks: [], tasksTotal: 0 }),
    );
    expect(summary).toContain('查不到');
  });
});

describe('项目助理 · 引用清单（issue #524）', () => {
  it('引用里能看出数据来自哪个项目 / 哪些任务', () => {
    const citations = buildCitations(makeContext());
    const project = citations.find((item) => item.kind === 'project');
    expect(project?.id).toBe(12);
    expect(project?.label).toBe('星河项目');
    const taskIds = citations
      .filter((item) => item.kind === 'task')
      .map((item) => item.id);
    expect(taskIds).toEqual([31, 32, 33]);
  });

  it('⭐ 取不到 ⇒ 不给条目（不许出现编造的对象）', () => {
    const citations = buildCitations(makeContext({ tasks: [], tasksTotal: 0 }));
    expect(citations.filter((item) => item.kind === 'task')).toHaveLength(0);
  });
});

describe('项目助理 · 提示词组装（issue #524）', () => {
  it('带用户原话 + 归一化问题 + 上下文 + 硬约束', () => {
    const prompt = buildAssistantPrompt({
      question: '这个项目现在进度怎么样？',
      query: '项目进度',
      ctx: makeContext(),
    });
    expect(prompt).toContain('这个项目现在进度怎么样？');
    expect(prompt).toContain('项目进度');
    expect(prompt).toContain('星河项目');
    expect(prompt).toContain('修复登录态失效');
  });

  it('⭐ 硬约束：查不到就要说查不到、禁止编造', () => {
    const prompt = buildAssistantPrompt({
      question: '有哪些风险？',
      ctx: makeContext({ risks: [], risksTotal: 0 }),
    });
    expect(prompt).toContain('查不到');
    expect(prompt).toContain('禁止编造');
  });

  it('结构化段（JSON）也在里面', () => {
    const prompt = buildAssistantPrompt({
      question: '进度？',
      ctx: makeContext(),
    });
    expect(prompt).toContain('【项目上下文（结构化）】');
    expect(prompt).toContain('"title":"修复登录态失效"');
  });
});

describe('项目助理 · 取数（issue #524）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('只用现有的 list 端点（needs=[tasks] ⇒ 只请求任务列表）', async () => {
    vi.mocked(request).mockResolvedValue({
      code: 0,
      msg: 'ok',
      status_code: 200,
      success: true,
      data: {
        items: [],
        total: 0,
        page_no: 1,
        page_size: 200,
        has_next: false,
      },
    });

    await fetchAssistantContext({
      projectId: 12,
      intent: 'owner_query',
      needs: ['tasks'],
    });

    expect(request).toHaveBeenCalledTimes(1);
    /*
      ⚠️ `request` 的 mock 没有真实签名（`vi.fn()` ⇒ 它的入参类型是空的）
      ⇒ ⇒ 这里显式声明我们**期望**的形状（路径 + 查询参数）⇒ 才断言得下去。
    */
    const [url, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { params?: Record<string, unknown> } | undefined,
    ];
    expect(url).toBe('/pm_project/pm_task/list');
    expect(options?.params).toMatchObject({
      project_id: 12,
      page_size: CONTEXT_PAGE_SIZE,
    });
  });

  it('取数失败 ⇒ 不抛，记进 error 字段', async () => {
    vi.mocked(request).mockRejectedValue(new Error('接口炸了'));

    const ctx = await fetchAssistantContext({
      projectId: 12,
      intent: 'risk_query',
      needs: ['project', 'risks'],
    });

    expect(ctx.risksError).toContain('接口炸了');
    expect(ctx.projectError).toContain('接口炸了');
    // ⛔ 不许崩 ⇒ 上下文仍然能组装
    expect(formatAssistantContext(ctx)).toContain('查不到');
  });
});
