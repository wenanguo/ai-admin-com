import { describe, expect, it, vi } from 'vitest';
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
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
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
