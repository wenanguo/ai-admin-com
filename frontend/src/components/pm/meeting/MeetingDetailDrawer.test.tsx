import { describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

/**
 * **会议记录的只读详情抽屉**（issue #471）。
 *
 * ⚠️ **钉死的是「不显示」**：抽屉里**不许**出现
 * `audio_url`（录音）/ `transcript_url`（转写）/ `ai_summary`（AI 总结）/
 * `ai_action_items`（AI 行动项）
 * —— 那几项本仓**没有对应能力**（没有上传通道、AI 线已删）
 * ⇒ 显示空位只会让人以为坏了。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  /** 评论列表（issue #493 的评论入口） */
  listComments: vi.fn(),
  /** 权限白名单（null = 全给） */
  grantedPerms: null as null | Set<string>,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
  // 评论面板（issue #493）要拿当前用户 ⇒ 判「是不是自己的评论」
  useModel: () => ({
    initialState: { currentUser: { id: 1, name: '管理员' } },
  }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

// 评论 service（issue #493）—— 打桩才能断言**请求体**
vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { MeetingDetailDrawer } from './MeetingDetailDrawer';

function setup() {
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_meeting_status'
        ? [{ dict_value: 'planned', dict_label: '待召开', list_class: 'info' }]
        : [],
  }));
  mocks.listComments.mockResolvedValue({ data: { items: [] } });
  mocks.grantedPerms = null;
  clearDictOptionsCache();
}

describe('MeetingDetailDrawer', () => {
  it('显示会议名称 / 会议时间 / 时长 / 参会人 / 状态 / 会议纪要', async () => {
    setup();
    await render(
      <MeetingDetailDrawer
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          meeting_time: '2026-12-20 10:00:00',
          duration_minutes: 60,
          attendees: { user_ids: [1], user_names: { '1': '张三' } },
          status_code: 'planned',
          content: '确认了三个需求点',
        }}
        onClose={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="meeting-detail-drawer"]'),
      ).toBeTruthy();
    });

    const text = document.body.textContent ?? '';
    expect(text).toContain('需求评审会');
    expect(text).toContain('2026-12-20 10:00:00');
    expect(text).toContain('60');
    expect(text).toContain('张三');
    expect(text).toContain('待召开');
    expect(text).toContain('确认了三个需求点');
  });

  /**
   * ⭐ issue #675：纪要现在是 **HTML** ⇒ **渲染前必须净化**。
   *
   * ⇒ 往内容里塞 `<script>` / `onerror=` ⇒ 渲染出来的 DOM 里
   * **不许有**可执行脚本 / 事件属性。
   */
  it('⭐ 纪要按 HTML 渲染，但**脚本与事件属性被净化掉**（issue #675）', async () => {
    setup();
    await render(
      <MeetingDetailDrawer
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          status_code: 'planned',
          content:
            '<p>结论：<strong>按期上线</strong></p>' +
            '<script>window.__pwned = 1;</script>' +
            '<img src="x" onerror="window.__pwned = 1">',
        }}
        onClose={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="meeting-detail-drawer"]'),
      ).toBeTruthy();
    });

    const content = document.querySelector(
      '[data-testid="meeting-detail-content"]',
    );
    expect(content, '纪要没有渲染出来').toBeTruthy();
    // 正常的富文本**保留**
    expect(content?.querySelector('strong')?.textContent).toBe('按期上线');
    // ⛔ 脚本与事件属性**被清掉**
    expect(
      content?.querySelector('script'),
      '纪要里不该有 <script>（没净化）',
    ).toBeNull();
    expect(
      content?.querySelector('[onerror]'),
      '纪要里不该有 onerror 之类的事件属性（没净化）',
    ).toBeNull();
    expect(
      (window as unknown as { __pwned?: number }).__pwned,
      '纪要里的脚本被执行了',
    ).toBeUndefined();
  });

  it('⚠️ **不显示** 录音 / 转写 / AI 总结 / Action Items', async () => {
    setup();
    await render(
      <MeetingDetailDrawer
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          audio_url: 'https://example.com/a.mp3',
          transcript_url: 'https://example.com/a.txt',
          ai_summary: '这是 AI 写的总结',
          ai_action_items: { '1': '做点什么' },
          status_code: 'planned',
        }}
        onClose={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="meeting-detail-drawer"]'),
      ).toBeTruthy();
    });

    const drawer = document.querySelector(
      '[data-testid="meeting-detail-drawer"]',
    );
    const text = drawer?.textContent ?? '';
    expect(text).not.toContain('example.com');
    expect(text).not.toContain('这是 AI 写的总结');
    expect(text).not.toContain('做点什么');
    expect(text).not.toContain('录音');
    expect(text).not.toContain('转写');
    expect(text).not.toContain('AI 总结');
  });
});

/**
 * ⭐ **会议详情抽屉 · 没有评论入口**（issue #591）。
 *
 * 人 2026-12-24 原话：「评论只做 任务，里程碑，风险 三个维度」
 * ⇒ ⇒ **会议不在三维里** ⇒ ⇒ 抽屉里**没有**评论入口，也**不发**评论请求。
 */
describe('会议详情抽屉 · ⭐ 没有评论入口（issue #591）', () => {
  it('⛔ 没有「评论」入口按钮，也不发评论请求', async () => {
    setup();
    await render(
      <MeetingDetailDrawer
        open
        record={{
          id: 3,
          project_id: 7,
          title: '需求评审会',
          status_code: 'planned',
        }}
        onClose={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="meeting-detail-drawer"]'),
      ).toBeTruthy();
    });

    expect(
      document.querySelector('[data-testid="meeting-comment-entry"]'),
    ).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(mocks.listComments).not.toHaveBeenCalled();
  });
});
