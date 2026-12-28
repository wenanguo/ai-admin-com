/**
 * **项目编辑弹窗**的测试（issue #436 · Phase 1）。
 *
 * 钉死四件事：
 *
 * 1. **编辑态没有可编辑的「状态」控件**（状态改走推进入口），
 *    **新增态有**，且**必填**；
 * 2. 编辑提交前**重新读了一次 detail**（`getProjectDetail`），
 *    提交载荷里的 `status_code` = **读回来的当前值**
 *    （⛔ 不是弹窗打开时的旧值 —— 整对象 PUT 会把别人刚推进的状态覆盖回去）；
 * 3. `getProjectDetail` 失败 ⇒ **不提交**（`updateProject` 没被调用）+ **有提示**；
 * 4. 新增态**不读** detail（只有编辑态才读）。
 *
 * ⚠️ **为什么是浏览器模式**：要断言的是**真实 DOM**（表单项在不在、
 *    校验文案有没有出现），jsdom 量不出来 ⇒ 本仓的 vitest 跑 browser mode。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import type {
  ProjectCreateParams,
  ProjectOut,
} from '@/services/api/pm/project';
import ProjectModalForm from './ProjectModalForm';

/** ⭐ 当前登录用户 id（issue #593：新增时负责人默认是「我」） */
const CURRENT_USER_ID = 99;

const mocks = vi.hoisted(() => ({
  getProjectDetail: vi.fn(),
  updateProject: vi.fn(),
  listUsers: vi.fn(),
  getDictDataByType: vi.fn(),
  /** 提示（getMessage 的三个方法） */
  warning: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));

/* ⚠️ **issue #593**：弹窗要用 `useModel('@@initialState')` 拿当前登录用户
   ⇒ ⇒ 必须把 `@umijs/max` 掉（不然会把 umi 的整个 CLI 拖进浏览器测试环境）。 */
vi.mock('@umijs/max', () => ({
  useModel: () => ({
    initialState: { currentUser: { id: CURRENT_USER_ID, name: '我自己' } },
  }),
}));

vi.mock('@/services/api/pm/project', () => ({
  getProjectDetail: mocks.getProjectDetail,
  updateProject: mocks.updateProject,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/utils/appMessage', () => ({
  getMessage: () => ({
    warning: mocks.warning,
    error: mocks.error,
    success: mocks.success,
  }),
}));

/** 字典（线上码 = 提交给后端的东西） */
const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_project_status: [
    { dict_label: '规划中', dict_value: 'planning' },
    { dict_label: '进行中', dict_value: 'in_progress' },
  ],
  module_pm_priority: [
    { dict_label: '高', dict_value: 'P1' },
    { dict_label: '低', dict_value: 'P3' },
  ],
  module_pm_visibility: [{ dict_label: '私有', dict_value: 'private' }],
};

/** 一条项目行（字段齐 ⇒ 表单校验能过） */
function projectRow(extra: Partial<ProjectOut> = {}): ProjectOut {
  return {
    id: 7,
    code: 'AIPM-CORE',
    name: 'AIPM 核心项目',
    description: '核心项目',
    owner_id: 3,
    status_code: 'planning',
    priority_code: 'P1',
    start_date: '2026-11-03',
    due_date: '2026-12-31',
    visibility_code: 'private',
    tags: null,
    ...extra,
  };
}

/* -------------------------------------------------------------------------- */
/* 定位小工具                                                                  */
/* -------------------------------------------------------------------------- */

/** 弹窗里的表单项（按 label 文案**精确**匹配）。 */
function formItem(label: string): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
    ).find(
      (item) => item.querySelector('label')?.textContent?.trim() === label,
    ) ?? null
  );
}

/** 等弹窗真的挂上（ModalForm 是 portal 渲染的 ⇒ 看 document）。 */
async function waitForModal(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(
        document.querySelectorAll('.ant-modal .ant-form-item').length,
      ).toBeGreaterThan(0);
    },
    { timeout: 10_000 },
  );
}

/** 渲染弹窗（不给 record = 新增） */
async function renderModal(record?: ProjectOut) {
  // 参数类型与组件的 `onSubmit` 一致 ⇒ 断言时能拿到入参
  const onSubmit = vi.fn(async (_values: ProjectCreateParams) => true);
  const result = await render(
    <ProjectModalForm
      open
      record={record}
      onOpenChange={() => {}}
      onSubmit={onSubmit}
    />,
  );
  await waitForModal();
  return { ...result, onSubmit };
}

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('项目弹窗：状态不在编辑里改（issue #436）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.getDictDataByType.mockImplementation(
      async (dictType: string) => ({ data: DICTS[dictType] ?? [] }),
    );
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectDetail.mockResolvedValue({
      data: projectRow({ status_code: 'in_progress' }),
    });
    mocks.updateProject.mockResolvedValue({ data: null });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('新增态：有「状态」下拉，且必填', async () => {
    await renderModal();

    expect(formItem('状态'), '新增态要有「状态」这一项').toBeTruthy();

    // 必填：什么都不填就提交 ⇒ 报「请选择状态」
    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    await vi.waitFor(() => {
      expect(document.body.textContent ?? '').toContain('请选择状态');
    });
  });

  it('编辑态：**没有**可编辑的「状态」控件', async () => {
    await renderModal(projectRow());

    expect(formItem('状态'), '编辑态不许出现「状态」字段').toBeFalsy();
  });

  it(
    '编辑提交前重新读一次 detail；载荷里的 status_code = 读回来的当前值',
    async () => {
      // 弹窗打开时的状态是「规划中」；提交前读回来的当前状态是「进行中」
      // ⇒ 载荷里必须是**进行中**（否则会把别人刚推进的状态覆盖回去）
      mocks.getProjectDetail.mockResolvedValue({
        data: projectRow({ status_code: 'in_progress' }),
      });

      const { onSubmit } = await renderModal(projectRow());

      await waitForSubmitButtonReady();
      await page.getByRole('button', { name: /确\s*[定认]/ }).click({
        timeout: 30_000,
      });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      // 读了一次 detail，且读的是这条项目
      expect(mocks.getProjectDetail).toHaveBeenCalledTimes(1);
      expect(mocks.getProjectDetail.mock.calls[0][0]).toBe(7);

      const values = onSubmit.mock.calls[0][0] as unknown as Record<
        string,
        unknown
      >;
      expect(values.status_code, 'status_code = 读回来的当前值').toBe(
        'in_progress',
      );
      expect(values.status_code).not.toBe('planning');
    },
    60_000,
  );

  it('读取项目状态失败 ⇒ 不提交（updateProject 没被调用）+ 有提示', async () => {
    mocks.getProjectDetail.mockRejectedValue(new Error('network down'));

    const { onSubmit } = await renderModal(projectRow());

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    await vi.waitFor(() => {
      expect(mocks.error).toHaveBeenCalledWith('读取项目状态失败，请重试');
    });

    // 没提交
    expect(onSubmit).not.toHaveBeenCalled();
    expect(mocks.updateProject).not.toHaveBeenCalled();
  });

  it('新增态：不读 detail（只有编辑态才读）', async () => {
    await renderModal();

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    // 表单校验没过（必填没填）⇒ 不会走到提交
    expect(mocks.getProjectDetail).not.toHaveBeenCalled();
  });
});

/**
 * ⭐ **新增时负责人默认当前登录用户**（issue #593）。
 *
 * 人 2026-12-24 原话：「我作为项目的负责人，创建项目的时候，默认我就是管理者」
 * ⇒ ⇒ 新增态的「负责人」默认**当前用户**（可改）。
 *
 * 钉死三件事：
 * 1. **新增态** ⇒ 负责人默认 = 当前登录用户；
 * 2. ⛔ **编辑态不覆盖**（已有项目的负责人是别人时不能被默认值改掉）；
 * 3. 默认值只是**初值** ⇒ 仍然可以改（`rules` 里「负责人」仍是必填）。
 */
describe('项目弹窗：⭐ 负责人默认当前用户（issue #593）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.listUsers.mockResolvedValue({
      data: {
        items: [
          { id: CURRENT_USER_ID, name: '我自己' },
          { id: 3, name: '别人' },
        ],
      },
    });
    mocks.getDictDataByType.mockResolvedValue({ data: [] });
  });

  it('新增态 ⇒ 负责人默认是当前登录用户', async () => {
    await renderModal();

    await vi.waitFor(() => {
      expect(formItem('负责人'), '找不到「负责人」表单项').toBeTruthy();
    });
    await vi.waitFor(() => {
      expect(
        formItem('负责人')?.textContent,
        '负责人没有默认成当前用户',
      ).toContain('我自己');
    });
  });

  it('⛔ 编辑态 ⇒ 不覆盖已有的负责人（还是原来那个人）', async () => {
    mocks.getProjectDetail.mockResolvedValue({ data: projectRow() });

    await renderModal(projectRow());

    await vi.waitFor(() => {
      expect(formItem('负责人'), '找不到「负责人」表单项').toBeTruthy();
    });
    await vi.waitFor(() => {
      expect(
        formItem('负责人')?.textContent,
        '编辑态把负责人改成了当前用户',
      ).toContain('别人');
    });
  });
});

/**
 * ⭐ **标签字段改成「标签输入框」**（issue #607）。
 *
 * 人 2026-12-24 原话：「现在项目管理和任务管理都有标签字段，但是现在是输入框
 * 输入要求 json 格式，对用户不友好，这个地方优化成标签输入框」
 * ⇒ ⇒ 标签字段从 **TextArea（手写 JSON）** 改成 **antd `Select mode="tags"`**。
 *
 * 钉死五件事：
 *
 * 1. **打开编辑 ⇒ 后端的 JSON 字符串被解析成一个个 chip**（不是 JSON 文本）；
 * 2. **回车新增**一个标签；
 * 3. **点 `x` 删除**一个标签；
 * 4. **提交时发出去的仍是 JSON 字符串**（请求体形状与改动前完全一致）
 *    ⇒ **没有标签时发 `null`**（⛔ 不是 `"[]"`、不是 `""`）；
 * 5. **trim + 去重**（重复输入同一个标签只留一个）。
 *
 * ⚠️ **定位一律按 label**（`page.getByLabelText('标签')`）——
 *    DOM id 是 `<uuid>_tags`（uuid = pro-components 的 `nanoid()` ⇒ 首字符是
 *    数字 ⇒ **不是合法 CSS 选择器**）⇒ 不用 `#id`、不用按 id 的 CSS 路径。
 */
describe('项目弹窗：标签是标签输入框（issue #607）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.getDictDataByType.mockImplementation(
      async (dictType: string) => ({ data: DICTS[dictType] ?? [] }),
    );
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectDetail.mockResolvedValue({
      data: projectRow({ status_code: 'in_progress' }),
    });
    mocks.updateProject.mockResolvedValue({ data: null });
  });

  afterEach(async () => {
    await cleanup();
  });

  /** 标签输入框（**按 label 定位**，不碰 DOM id）。 */
  function tagInput() {
    return page.getByLabelText('标签', { exact: true });
  }

  /**
   * 等标签输入框**真的渲染出来**。
   *
   * ⚠️ `ProFormSelect` 要等一拍才渲染（先转圈）⇒ 立刻找会找不到。
   */
  async function waitForTagInput(): Promise<void> {
    await vi.waitFor(
      () => {
        expect(
          formItem('标签')?.querySelector('input'),
          '标签字段里要有输入框',
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );
  }

  /** 当前表单里的 chip 文本（一个个标签）。 */
  function chips(): string[] {
    return Array.from(
      formItem('标签')?.querySelectorAll(
        '.ant-select-selection-item-content',
      ) ?? [],
    ).map((el) => (el.textContent ?? '').trim());
  }

  /** 输入一个标签并回车。 */
  async function typeTag(text: string): Promise<void> {
    // ⚠️ 标签输入框**不开下拉**（`open: false`）⇒ 回车走 rc-select 的
    //    submit 路径 ⇒ 自动 trim + 自动去重 ⇒ 也不会有下拉面板挡住按钮。
    await userEvent.type(tagInput(), `${text}{Enter}`);
  }

  it('编辑回填：后端的 JSON 字符串 ⇒ 表单里是一个个 chip', async () => {
    await renderModal(projectRow({ tags: '["财务","合规"]' }));
    await waitForTagInput();

    expect(chips(), '标签要回填成两个 chip').toEqual(['财务', '合规']);
    // ⛔ 表单里**不该**再看到 JSON 文本
    expect(formItem('标签')?.textContent ?? '').not.toContain('["财务"');
  });

  it('回车新增一个标签', async () => {
    await renderModal(projectRow({ tags: '["财务"]' }));
    await waitForTagInput();

    await typeTag('法务');

    await vi.waitFor(() => {
      expect(chips()).toContain('法务');
    });
  });

  it('点 x 删除一个标签', async () => {
    await renderModal(projectRow({ tags: '["财务","合规"]' }));
    await waitForTagInput();

    // chip 上的「x」（`.ant-select-selection-item-remove`）—— 用 class 定位，
    // 不按 id（uuid 首字符是数字 ⇒ 不是合法 CSS 选择器）
    const remove = formItem('标签')?.querySelector<HTMLElement>(
      '.ant-select-selection-item-remove',
    );
    expect(remove, 'chip 上要有删除按钮').toBeTruthy();
    await userEvent.click(remove as HTMLElement);

    await vi.waitFor(() => {
      expect(chips()).toEqual(['合规']);
    });
  });

  it('提交时发出去的是 JSON 字符串（形状与改动前完全一致）', async () => {
    const { onSubmit } = await renderModal(
      projectRow({ tags: '["财务","合规"]' }),
    );
    await waitForTagInput();

    await typeTag('法务');

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalled();
    });

    const values = onSubmit.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(values.tags, '标签要提交成 JSON 字符串').toBe(
      '["财务","合规","法务"]',
    );
  });

  it('没有标签时提交 null（⛔ 不是 "[]"、不是 ""）', async () => {
    const { onSubmit } = await renderModal(projectRow({ tags: null }));
    await waitForTagInput();

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalled();
    });

    const values = onSubmit.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(values.tags, '没有标签 ⇒ 提交 null').toBeNull();
  });

  it('trim + 去重：同一个标签只留一个', async () => {
    await renderModal(projectRow({ tags: null }));
    await waitForTagInput();

    // 带空格 ⇒ trim 后入 chip
    await typeTag(' 财务 ');
    // 重复输入同一个标签 ⇒ 只留一个
    await typeTag('财务');

    await vi.waitFor(() => {
      expect(chips()).toEqual(['财务']);
    });
  });

  it('老数据里的坏 JSON 不炸（容错成空标签）', async () => {
    await renderModal(projectRow({ tags: '不是 JSON' }));
    await waitForTagInput();

    expect(chips(), '坏 JSON ⇒ 当空数组').toEqual([]);
  });
});
