/**
 * **AI 拆任务弹窗**（issue #522）的单测。
 *
 * 钉死 issue 验收标准的每一条：
 * 1. 一句话 + 项目上下文 ⇒ 打 `/ai-api/chat/structured`（`schema: 'tasks'`，相对路径）；
 * 2. 结果**可编辑、可勾选**，**只建勾选的**；手改后的标题跟着提交；
 * 3. `type` / `priority` 映射成**真实字典线上码**（`feature` / `P1` 等）；
 * 4. `assignee_hint` 只做名字匹配（匹配不到 ⇒ `null`），⛔ 绝不直接当 `assignee_id`；
 * 5. **失败不建半截**：模型不可用 / schema 不合规 / 空输入 ⇒ 零任务被创建；
 * 6. 创建走**现有** `createTask`，载荷补齐后端 NOT NULL 三列（reporter / sort / created_via）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { clearDictOptionsCache, type DictOption } from '@/components/pm/useDictOptions';
import type { TaskCreateParams } from '@/services/api/pm/task';
import {
  AiTaskSplitModal,
  buildContextMessage,
  buildSelectedPayloads,
  mapPriorityCode,
  mapTypeCode,
  matchAssigneeId,
  parseAiTasks,
  type EditableTaskRow,
} from './AiTaskSplitModal';

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
  createTask: vi.fn(),
  currentUser: {
    id: 5,
    name: '当前用户',
    username: 'me',
    roles: [{ name: '开发' }],
  } as
    | {
        id?: number | null;
        name?: string | null;
        username?: string | null;
        roles?: { name?: string | null }[] | null;
      }
    | null,
}));

vi.mock('@umijs/max', () => ({
  useModel: () => ({
    initialState: { currentUser: mocks.currentUser },
  }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

vi.mock('@/services/api/pm/task', () => ({
  createTask: mocks.createTask,
}));

/** 字典候选（线上码是提交给后端的东西）。 */
const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_task_type: [
    { dict_label: '功能', dict_value: 'feature' },
    { dict_label: '缺陷', dict_value: 'bug' },
  ],
  module_pm_task_status: [
    { dict_label: '待办', dict_value: 'todo' },
    { dict_label: '进行中', dict_value: 'in_progress' },
  ],
  module_pm_priority: [
    { dict_label: '紧急', dict_value: 'P0' },
    { dict_label: '高', dict_value: 'P1' },
    { dict_label: '中', dict_value: 'P2' },
    { dict_label: '低', dict_value: 'P3' },
  ],
};

const TYPE_OPTIONS: DictOption[] = [
  { label: '功能', value: 'feature' },
  { label: '缺陷', value: 'bug' },
];
const PRIORITY_OPTIONS: DictOption[] = [
  { label: '紧急', value: 'P0' },
  { label: '高', value: 'P1' },
  { label: '中', value: 'P2' },
  { label: '低', value: 'P3' },
];
const STATUS_OPTIONS: DictOption[] = [
  { label: '待办', value: 'todo' },
  { label: '进行中', value: 'in_progress' },
];

/** 造一个「像 fetch 响应」的东西。 */
function makeResponse(status: number, body: unknown): Response {
  const isText = typeof body === 'string';
  const text = isText ? String(body) : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => {
      if (isText) throw new SyntaxError('Unexpected token < in JSON');
      return body;
    },
  } as unknown as Response;
}

/** 装一个 fetch 桩。 */
function mockFetch(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** 模型正常返回的两条任务。 */
const AI_TASKS = {
  ok: true,
  data: {
    tasks: [
      {
        title: '拆接口',
        description: '拆出结构化接口',
        type: 'feature',
        priority: 'high',
        estimate_hours: 4,
        labels: ['后端'],
        assignee_hint: '张三',
        dependencies: ['前置任务'],
      },
      {
        title: '补测试',
        description: '给拆任务补单测',
        type: 'bug',
        priority: 'low',
        estimate_hours: null,
        labels: [],
        assignee_hint: '不存在的人',
        dependencies: [],
      },
    ],
  },
};

/** 等元素出现并且可点 ⇒ 用 force click（本仓浏览器测试的既有口径，见 pages/ai/index.test.tsx）。 */
async function clickTestId(testId: string): Promise<void> {
  await expect.element(page.getByTestId(testId)).toBeInTheDocument();
  await expect.element(page.getByTestId(testId)).toBeEnabled();
  await userEvent.click(page.getByTestId(testId), { force: true });
}

/** 渲染弹窗。 */
async function renderModal() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  await render(
    <AiTaskSplitModal
      open
      onClose={onClose}
      projectId={11}
      parentId={42}
      parentTitle="父任务标题"
      onCreated={onCreated}
    />,
  );
  return { onClose, onCreated };
}

/** 填一句话并点「拆解」。 */
async function analyze(text = '把评论模块改成支持五类目标'): Promise<void> {
  await page.getByTestId('ai-task-split-input').fill(text);
  await clickTestId('ai-task-split-analyze');
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearDictOptionsCache();
  mocks.currentUser = {
    id: 5,
    name: '当前用户',
    username: 'me',
    roles: [{ name: '开发' }],
  };
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data: DICTS[dictType] ?? [],
  }));
  mocks.listUsers.mockResolvedValue({
    data: {
      items: [{ id: 7, name: '张三', username: 'zhangsan' }],
    },
  });
  mocks.createTask.mockResolvedValue({ data: { id: 1 } });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await cleanup();
});

/* -------------------------------------------------------------------------- */
/* 纯函数                                                                      */
/* -------------------------------------------------------------------------- */

describe('AI 拆任务 —— 映射 / 匹配 / 组装（issue #522）', () => {
  it('type 英文名 ⇒ 字典里真有的线上码；字典里没有就兜底', () => {
    expect(mapTypeCode('feature', TYPE_OPTIONS)).toBe('feature');
    expect(mapTypeCode('BUG', TYPE_OPTIONS)).toBe('bug');
    // 模型给了字典里没有的词 ⇒ 退到字典里的默认类型（feature）
    expect(mapTypeCode('unknown_kind', TYPE_OPTIONS)).toBe('feature');
    // 字典里没有 feature ⇒ 用第一个真实选项
    expect(mapTypeCode('unknown_kind', [{ label: '缺陷', value: 'bug' }])).toBe(
      'bug',
    );
    // 字典为空（接口挂了）⇒ 兜底默认值
    expect(mapTypeCode('bug', [])).toBe('feature');
  });

  it('priority low/medium/high ⇒ P3/P2/P1（字典缺档时取最近的）', () => {
    expect(mapPriorityCode('low', PRIORITY_OPTIONS)).toBe('P3');
    expect(mapPriorityCode('medium', PRIORITY_OPTIONS)).toBe('P2');
    expect(mapPriorityCode('high', PRIORITY_OPTIONS)).toBe('P1');
    // 字典里没有 P2 ⇒ medium 退到 P1（真实字典值，⛔ 不是 'medium'）
    expect(
      mapPriorityCode('medium', [
        { label: '高', value: 'P1' },
        { label: '低', value: 'P3' },
      ]),
    ).toBe('P1');
    // 字典为空 ⇒ 兜底候选里第一个
    expect(mapPriorityCode('high', [])).toBe('P1');
    expect(mapPriorityCode('unknown', [])).toBe('P3');
  });

  it('assignee_hint 只做名字匹配 ⇒ 真实用户 id；匹配不到 ⇒ undefined（⛔ 不当 id）', () => {
    const users = [
      { id: 7, name: '张三', username: 'zhangsan' },
      { id: 8, name: '李四', username: 'lisi' },
    ];
    expect(matchAssigneeId('张三', users)).toBe(7);
    expect(matchAssigneeId('lisi', users)).toBe(8);
    expect(matchAssigneeId('不存在的人', users)).toBeUndefined();
    expect(matchAssigneeId('7', users)).toBeUndefined();
    expect(matchAssigneeId('', users)).toBeUndefined();
    expect(matchAssigneeId(null, users)).toBeUndefined();
  });

  it('只挑勾选的行组装 createTask 载荷（必填 + NOT NULL 三列齐全）', () => {
    const rows: EditableTaskRow[] = [
      {
        key: 'row-0',
        selected: true,
        title: ' 拆接口 ',
        description: '说明',
        aiType: 'feature',
        aiPriority: 'high',
        estimate_hours: 4,
        labels: ['后端', ' '],
        assignee_hint: '张三',
        assignee_id: 7,
        dependencies: [],
      },
      {
        key: 'row-1',
        selected: false,
        title: '不要建',
        description: '',
        aiType: 'bug',
        aiPriority: 'low',
        estimate_hours: null,
        labels: [],
        assignee_hint: '不存在的人',
        assignee_id: null,
        dependencies: [],
      },
    ];
    const payloads = buildSelectedPayloads(rows, {
      projectId: 11,
      parentId: 42,
      reporterId: 5,
      typeOptions: TYPE_OPTIONS,
      priorityOptions: PRIORITY_OPTIONS,
      statusOptions: STATUS_OPTIONS,
    });
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toEqual({
      project_id: 11,
      parent_id: 42,
      title: '拆接口',
      description: '说明',
      type_code: 'feature',
      status_code: 'todo',
      priority_code: 'P1',
      estimate_hours: 4,
      labels: '["后端"]',
      assignee_id: 7,
      reporter_id: 5,
      sort_order: 0,
      created_via_code: 'manual',
    } satisfies TaskCreateParams);
  });

  it('上下文拼进 message（project_id · 现有父任务 · 用户角色）', () => {
    const message = buildContextMessage('拆一下', {
      projectId: 11,
      parentId: 42,
      parentTitle: '父任务标题',
      userName: '当前用户',
      roleNames: ['开发', 'PM'],
    });
    expect(message).toContain('拆一下');
    expect(message).toContain('project_id: 11');
    expect(message).toContain('#42（父任务标题）');
    expect(message).toContain('开发、PM');
  });

  it('parseAiTasks：schema 不合规 ⇒ 抛错', () => {
    expect(() => parseAiTasks({})).toThrow(/缺少 tasks/);
    expect(() => parseAiTasks({ tasks: [{ title: '' }] })).toThrow(/缺少标题/);
    expect(() =>
      parseAiTasks({ tasks: [{ title: 'a', estimate_hours: '4' }] }),
    ).toThrow(/预估工时/);
    expect(parseAiTasks({ tasks: [{ title: ' a ' }] })).toEqual([
      {
        title: 'a',
        description: '',
        type: undefined,
        priority: undefined,
        estimate_hours: null,
        labels: [],
        assignee_hint: null,
        dependencies: [],
      },
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* 弹窗行为                                                                    */
/* -------------------------------------------------------------------------- */

describe('AI 拆任务弹窗（issue #522）', () => {
  it('拆解 ⇒ 相对路径 /ai-api/chat/structured · schema=tasks；结果行展示映射后的字典标签', async () => {
    const fetchMock = mockFetch(makeResponse(200, AI_TASKS));
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-split-row-0"]'),
          '拆解后要渲染草稿行',
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );

    // 请求：相对路径（⛔ 不直连后端端口）+ schema id + 上下文
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/ai-api/chat/structured');
    const body = JSON.parse(String(init.body)) as {
      message: string;
      schema: string;
    };
    expect(body.schema).toBe('tasks');
    expect(body.message).toContain('把评论模块改成支持五类目标');
    expect(body.message).toContain('project_id: 11');
    expect(body.message).toContain('#42（父任务标题）');

    // 行内容：类型/优先级显示**字典标签**（不是英文名）
    await vi.waitFor(
      () => {
        const row0 = document.querySelector('[data-testid="ai-split-row-0"]');
        const row1 = document.querySelector('[data-testid="ai-split-row-1"]');
        expect(row0?.textContent ?? '').toContain('功能');
        expect(row0?.textContent ?? '').toContain('高');
        expect(row0?.textContent ?? '').toContain('负责人：张三');
        expect(row1?.textContent ?? '').toContain('缺陷');
        expect(row1?.textContent ?? '').toContain('低');
        expect(row1?.textContent ?? '').toContain('负责人未匹配：不存在的人');
      },
      { timeout: 10_000 },
    );

    // 两个勾选框默认勾上
    const check0 = document.querySelector<HTMLInputElement>(
      '[data-testid="ai-split-row-0-check"]',
    );
    const check1 = document.querySelector<HTMLInputElement>(
      '[data-testid="ai-split-row-1-check"]',
    );
    expect(check0?.checked).toBe(true);
    expect(check1?.checked).toBe(true);

    await clickTestId('ai-task-split-accept');
    await vi.waitFor(
      () => {
        expect(mocks.createTask).toHaveBeenCalledTimes(2);
      },
      { timeout: 10_000 },
    );

    expect(mocks.createTask).toHaveBeenNthCalledWith(1, {
      project_id: 11,
      parent_id: 42,
      title: '拆接口',
      description: '拆出结构化接口',
      type_code: 'feature',
      status_code: 'todo',
      priority_code: 'P1',
      estimate_hours: 4,
      labels: '["后端"]',
      assignee_id: 7,
      reporter_id: 5,
      sort_order: 0,
      created_via_code: 'manual',
    });
    expect(mocks.createTask).toHaveBeenNthCalledWith(2, {
      project_id: 11,
      parent_id: 42,
      title: '补测试',
      description: '给拆任务补单测',
      type_code: 'bug',
      status_code: 'todo',
      priority_code: 'P3',
      estimate_hours: null,
      labels: null,
      assignee_id: null,
      reporter_id: 5,
      sort_order: 0,
      created_via_code: 'manual',
    });
  });

  it('只建勾选的行 + 手改标题跟着提交', async () => {
    mockFetch(makeResponse(200, AI_TASKS));
    const { onClose, onCreated } = await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-split-row-1-check"]'),
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );

    // 取消勾选第二条
    await userEvent.click(page.getByTestId('ai-split-row-1-check'), {
      force: true,
    });
    // 手改第一条标题
    await page.getByTestId('ai-split-row-0-title').fill('改后的标题');

    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-task-split-accept"]')
            ?.textContent ?? '',
        ).toContain('1 条');
      },
      { timeout: 10_000 },
    );

    await clickTestId('ai-task-split-accept');
    await vi.waitFor(
      () => {
        expect(mocks.createTask).toHaveBeenCalledTimes(1);
      },
      { timeout: 10_000 },
    );
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: '改后的标题', priority_code: 'P1' }),
    );
    await vi.waitFor(
      () => {
        expect(onCreated).toHaveBeenCalledWith(1);
        expect(onClose).toHaveBeenCalled();
      },
      { timeout: 10_000 },
    );
  });

  it('一条都不勾选 ⇒ 「采纳并创建」不可点（不会建任何任务）', async () => {
    mockFetch(makeResponse(200, AI_TASKS));
    await renderModal();
    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-split-row-0-check"]'),
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );

    await userEvent.click(page.getByTestId('ai-split-row-0-check'), {
      force: true,
    });
    await userEvent.click(page.getByTestId('ai-split-row-1-check'), {
      force: true,
    });

    await expect
      .element(page.getByTestId('ai-task-split-accept'))
      .toBeDisabled();
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('模型不可用（502）⇒ 明确报错，零任务被创建', async () => {
    mockFetch(makeResponse(502, { ok: false, error: '模型调用失败' }));
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-task-split-error"]')
            ?.textContent ?? '',
        ).toContain('模型调用失败');
      },
      { timeout: 10_000 },
    );
    expect(
      document.querySelector('[data-testid="ai-split-row-0"]'),
    ).toBeNull();
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('schema 不合规（tasks 缺失）⇒ 明确报错，零任务被创建', async () => {
    mockFetch(makeResponse(200, { ok: true, data: {} }));
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-task-split-error"]')
            ?.textContent ?? '',
        ).toContain('返回格式不合规');
      },
      { timeout: 10_000 },
    );
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('返回的不是 JSON（生产 SPA fallback）⇒ 干净提示，零任务被创建', async () => {
    mockFetch(makeResponse(200, '<html>index</html>'));
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-task-split-error"]')
            ?.textContent ?? '',
        ).toContain('不是 JSON');
      },
      { timeout: 10_000 },
    );
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('空输入 ⇒ 不发请求、不建任务', async () => {
    const fetchMock = mockFetch(makeResponse(200, AI_TASKS));
    await renderModal();

    await clickTestId('ai-task-split-analyze');
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-task-split-error"]')
            ?.textContent ?? '',
        ).toContain('请先输入一句话');
      },
      { timeout: 10_000 },
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('用户列表拉不到 ⇒ 仍可创建，负责人留空（不拿 hint 当 id）', async () => {
    mockFetch(makeResponse(200, AI_TASKS));
    mocks.listUsers.mockRejectedValue(new Error('无权限'));
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-split-row-0"]'),
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );

    await clickTestId('ai-task-split-accept');
    await vi.waitFor(
      () => {
        expect(mocks.createTask).toHaveBeenCalledTimes(2);
      },
      { timeout: 10_000 },
    );
    const firstCall = mocks.createTask.mock.calls[0][0] as TaskCreateParams;
    expect(firstCall.assignee_id).toBeNull();
  });

  it('拿不到当前登录用户（reporter_id 缺失）⇒ 不能创建', async () => {
    mockFetch(makeResponse(200, AI_TASKS));
    mocks.currentUser = null;
    await renderModal();

    await analyze();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('[data-testid="ai-split-row-0"]'),
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );

    await expect
      .element(page.getByTestId('ai-task-split-accept'))
      .toBeDisabled();
    expect(mocks.createTask).not.toHaveBeenCalled();
  });
});
