import { describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import dayjs from 'dayjs';

/**
 * **会议记录的新增/编辑弹窗**（issue #471）。
 *
 * 钉死三件事：
 * 1. 字段照后端 schema：会议名称 / 会议时间 / 时长 / 参会人 / 状态（+ 会议纪要）；
 * 2. ⚠️ **不显示** `audio_url` / `transcript_url` / `ai_summary` / `ai_action_items`
 *    —— 本仓没有上传通道、AI 线已删 ⇒ 显示空位只会让人以为坏了；
 * 3. 编辑时**回填**已有记录（会议名称、时长、参会人）。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useModel: () => ({
    initialState: { currentUser: { id: 1, name: '当前用户', username: 'me' } },
  }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { clearFirstPageCache } from '@/components/pm/candidateFirstPage';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import MeetingModalForm from './MeetingModalForm';

/** 弹窗里的表单项（按 label 文案**精确**匹配）。 */
function formItems(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
  );
}

/** 弹窗里所有表单项的 label 文案 */
function labels(): string[] {
  return formItems()
    .map((item) => item.querySelector('label')?.textContent?.trim() ?? '')
    .filter(Boolean);
}

function setup() {
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_meeting_status'
        ? [
            // ⭐ issue #675：默认值是「草稿」⇒ 字典里得有它
            { dict_value: 'draft', dict_label: '草稿', list_class: 'info' },
            { dict_value: 'planned', dict_label: '待召开', list_class: 'info' },
            { dict_value: 'done', dict_label: '已结束', list_class: 'success' },
          ]
        : [],
  }));
  mocks.listUsers.mockResolvedValue({
    data: {
      items: [
        { id: 1, username: 'zhangsan', name: '张三' },
        { id: 2, username: 'lisi', name: '李四' },
      ],
      total: 2,
    },
  });
  clearDictOptionsCache();
    clearFirstPageCache();
}

describe('MeetingModalForm 的字段', () => {
  it('字段照后端 schema：会议名称 / 会议时间 / 时长 / 参会人 / 状态', async () => {
    setup();
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    const texts = labels();
    expect(texts).toContain('会议名称');
    expect(texts).toContain('会议时间');
    expect(texts).toContain('会议时长');
    expect(texts).toContain('参会人');
    expect(texts).toContain('状态');
  });

  it('⚠️ **不显示** 录音 / 转写 / AI 总结 / Action Items（本仓没有那些能力）', async () => {
    setup();
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    const texts = labels();
    for (const forbidden of [
      '录音文件',
      '录音',
      '转写文件',
      'AI 总结',
      'AI 行动项',
      'Action Items',
    ]) {
      expect(
        texts,
        `弹窗里不该出现「${forbidden}」字段（本仓没有对应能力）`,
      ).not.toContain(forbidden);
    }
  });

  it('编辑时回填已有记录（会议名称 / 时长 / 参会人）', async () => {
    setup();
    await render(
      <MeetingModalForm
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          duration_minutes: 60,
          attendees: { user_ids: [1], user_names: { '1': '张三' } },
          status_code: 'planned',
        }}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    const titleInput = document.querySelector<HTMLInputElement>(
      '.ant-modal .ant-form-item input',
    );
    expect(titleInput?.value).toBe('需求评审会');

    // ⭐ issue #675：参会人是**标签式自由输入** ⇒ 老数据的名字**直接回填成 chip**
    //（⛔ 不再远程搜系统成员 ⇒ 不用等任何请求 ⇒ 也不会有 #509 那种 flaky）
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('.ant-modal')?.textContent ?? '',
          '老数据里的参会人名字（张三）要回填成 chip',
        ).toContain('张三');
      },
      { timeout: 10_000 },
    );
  });

  it('编辑提交 ⇒ 载荷是**整对象**（后端 UpdateSchema 继承 CreateSchema）且 attendees 是**对象**', async () => {
    setup();
    const onSubmit = vi.fn().mockResolvedValue(true);
    await render(
      <MeetingModalForm
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          duration_minutes: 60,
          attendees: { user_ids: [1], user_names: { '1': '张三' } },
          status_code: 'planned',
        }}
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    // 提交（弹窗 footer 里的主按钮）
    const submit = document.querySelector<HTMLButtonElement>(
      '.ant-modal-footer button.ant-btn-primary',
    );
    expect(submit, '弹窗里没有提交按钮').toBeTruthy();
    submit?.click();

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalled();
    });

    const payload = onSubmit.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.project_id).toBe(7);
    expect(payload.title).toBe('需求评审会');
    expect(payload.duration_minutes).toBe(60);
    expect(payload.status_code).toBe('planned');
    // ⛔ attendees 是**对象**（发数组后端 422）
    expect(Array.isArray(payload.attendees)).toBe(false);
    // ⭐ issue #675：新形状是 `{"names": [...]}`（自由文本标签）
    expect(payload.attendees).toEqual({ names: ['张三'] });
  });
});

/**
 * **会议记录弹窗的三块新东西**（issue #675）——
 *
 * 人 2026-12-29 原话：「新增会议记录，修改默认值，会议时间默认为当前时间，
 * 会议时长默认为30分钟，每次递增或者递减为30分钟。参考人使用标签的方式，
 * 不需要绑定具体系统的成员。状态默认为草稿。会议纪要使用富文本编辑器，改大一点。」
 */
describe('MeetingModalForm 的默认值 · 标签参会人 · 富文本纪要（issue #675）', () => {
  beforeEach(() => {
    setup();
  });

  /** 弹窗里的输入框（按 label 找） */
  function inputOf(label: string): HTMLInputElement | null {
    const item = formItems().find(
      (el) => el.querySelector('label')?.textContent?.trim() === label,
    );
    return item?.querySelector('input') ?? null;
  }

  it('新增时：会议时间 = 当前时间 · 时长 = 30 · 状态 = 草稿', async () => {
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    // 会议时长 = 30
    expect(inputOf('会议时长')?.value, '时长默认 30 分钟').toBe('30');

    // 会议时间 = 当前时间（今天的日期 + 一个非零时刻）
    const timeValue = inputOf('会议时间')?.value ?? '';
    expect(timeValue, '会议时间默认当前时间').not.toBe('');
    expect(
      timeValue.slice(0, 10),
      '会议时间的日期部分应该是今天',
    ).toBe(dayjs().format('YYYY-MM-DD'));

    // 状态 = 草稿（字典 `module_pm_meeting_status` 的 `draft`）
    const statusItem = formItems().find(
      (el) => el.querySelector('label')?.textContent?.trim() === '状态',
    );
    await vi.waitFor(
      () => {
        expect(
          statusItem?.querySelector('.ant-select-content-value')?.textContent,
          '状态默认「草稿」',
        ).toBe('草稿');
      },
      { timeout: 10_000 },
    );
  });

  it('会议时长的 ▲/▼ 步长是 30 分钟', async () => {
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    const input = inputOf('会议时长');
    expect(input, '没有会议时长输入框').toBeTruthy();
    expect(
      input?.getAttribute('aria-valuenow') ?? input?.getAttribute('step'),
      '时长输入框的步长应该是 30',
    ).toBe('30');
  });

  it('参会人是**标签式自由输入**：⛔ 不再远程搜系统成员', async () => {
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    // ⛔ 不该再调 listUsers（参会人不绑系统成员了）
    expect(
      mocks.listUsers,
      '参会人不再远程搜系统成员 ⇒ 不该发 listUsers 请求',
    ).not.toHaveBeenCalled();
  });

  it('会议纪要是**富文本编辑器**（带工具栏）', async () => {
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(formItems().length).toBeGreaterThan(0);
    });

    const editor = document.querySelector('[data-testid="meeting-content-editor"]');
    expect(editor, '纪要不是富文本编辑器').toBeTruthy();
    // Quill 的工具栏（加粗 / 斜体 / 列表 …）
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('.ql-toolbar'),
          '富文本编辑器没有工具栏',
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );
  });
});

/**
 * **候选就绪门**（issue #691）——
 *
 * 钉死两件事：
 * 1. 候选（这里是状态的字典）**没到齐** ⇒ **只显示载入态，不渲染字段**
 *    ⇒ 用户**看不到**「先 `draft`、后「草稿」」这个过程；
 * 2. 候选**失败** ⇒ **不停在载入态** ⇒ 表单照常渲染（仍可提交）
 *    ⇒ **不会永远转圈**。
 */
describe('会议弹窗的候选就绪门（issue #691）', () => {
  afterEach(async () => {
    await cleanup();
  });

  it('候选没到齐 ⇒ 只显示载入态（不渲染字段）', async () => {
    setup();
    // ⚠️ **要覆盖 setup() 里的 mock**（setup 会把字典 mock 改回「立刻返回」）
    // ⭐ 字典**还没回来**（pending 的 Promise）⇒ 门一直关着
    let resolveDict!: (value: unknown) => void;
    mocks.getDictDataByType.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDict = resolve;
        }),
    );

    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('.ant-modal')?.textContent ?? '',
        '候选没到齐 ⇒ 应该显示载入态',
      ).toContain('正在加载候选项');
    });
    // ⛔ 一个字段都不渲染
    expect(
      formItems().length,
      '候选没到齐时**不许**渲染字段（否则会闪线上码）',
    ).toBe(0);

    // 收尾：把 pending 的请求 resolve 掉（别让测试吊在未落地的 Promise 上）
    resolveDict({ data: [] });
  });

  it('候选失败 ⇒ 不停在载入态 ⇒ 表单照常渲染（仍可提交）', async () => {
    setup();
    // ⚠️ **要覆盖 setup() 里的 mock**
    // 字典请求**失败** ⇒ useDictOptions 降级成空选项（不抛异常）
    mocks.getDictDataByType.mockImplementation(async () => {
      throw new Error('字典挂了');
    });

    const onSubmit = vi.fn().mockResolvedValue(true);
    await render(
      <MeetingModalForm
        open
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
        projectId={7}
      />,
    );

    await vi.waitFor(() => {
      expect(
        formItems().length,
        '候选失败 ⇒ 表单**照常渲染**（⛔ 不许永远转圈）',
      ).toBeGreaterThan(0);
    });
    expect(
      document.querySelector('.ant-modal')?.textContent ?? '',
      '候选失败后不该还停在载入态',
    ).not.toContain('正在加载候选项');
  });
});
