import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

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

  it('编辑时回填已有记录（会议名称 / 时长 / 参会人）', async () => {    setup();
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

    // 参会人回填成「张三」（名字，不是 id）
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-modal')?.textContent ?? '').toContain(
        '张三',
      );
    });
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
    expect(payload.attendees).toEqual({
      user_ids: [1],
      user_names: { '1': '张三' },
    });
  });
});
