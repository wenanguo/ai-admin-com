import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **会议记录列表**（项目详情页的「会议记录」页签）的接线测试（issue #471）。
 *
 * 钉死六件事：
 * 1. 列表是该**项目**的会议记录 ⇒ 请求带 `project_id`；
 * 2. **按会议时间倒序** ⇒ 每次请求都带 `order_by`（后端默认按 id，那是录入顺序）；
 * 3. 每行显示 会议名称 / 会议时间 / 时长 / 参会人 / 状态；
 * 4. 没有 `…:create` 权限 ⇒ **「新增」按钮整个不渲染**（不是 disabled）；
 * 5. 没有 `…:query` 权限 ⇒ **空态提示**（不是白屏、不报错、也不发请求）；
 * 6. 删除的二次确认文案照 `components/CrudTable/deleteConfirmText.ts`（逐字一致）。
 */

const mocks = vi.hoisted(() => ({
  listMeetings: vi.fn(),
  createMeeting: vi.fn(),
  updateMeeting: vi.fn(),
  /** 批量删除调它（入参是**裸数组**） */
  deleteMeeting: vi.fn(),
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
  /** 权限判断（可控 ⇒ 能验「没权限时那个按钮**不出现**」） */
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/meeting', () => ({
  listMeetings: mocks.listMeetings,
  createMeeting: mocks.createMeeting,
  updateMeeting: mocks.updateMeeting,
  deleteMeeting: mocks.deleteMeeting,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { MeetingListView } from './MeetingListView';

/** 两条会议记录（形状对齐后端 `ModulePmMeetingOutSchema`） */
const MEETINGS = [
  {
    id: 1,
    project_id: 7,
    title: '需求评审会',
    meeting_time: '2026-12-20 10:00:00',
    duration_minutes: 60,
    attendees: { user_ids: [1, 2], user_names: { '1': '张三', '2': '李四' } },
    status_code: 'planned',
  },
  {
    id: 2,
    project_id: 7,
    title: '周会',
    meeting_time: '2026-12-21 09:00:00',
    duration_minutes: 30,
    attendees: null,
    status_code: 'done',
  },
];

/** 按会议时间倒序的行序 */
const MEETING_ORDER_BY = JSON.stringify([
  { meeting_time: 'desc' },
  { id: 'desc' },
]);

function setup() {
  // ⚠️ 默认**全部有权限**（下面的「没权限」用例自己改）
  mocks.hasPermission.mockReturnValue(true);
  mocks.listMeetings.mockResolvedValue({
    code: 0,
    data: { items: MEETINGS, total: MEETINGS.length },
  });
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
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的空结果会毒化后一个
  clearDictOptionsCache();
}

async function renderList(props?: { projectId?: number; embedded?: boolean }) {
  return render(<MeetingListView {...props} />);
}

/** 当前表格里的**数据行**（antd 的表头行不算） */
function dataRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
  );
}

/** 最近一次发给后端的参数 */
function lastRequest(): Record<string, unknown> {
  const calls = mocks.listMeetings.mock.calls;
  return (calls[calls.length - 1]?.[0] ?? {}) as Record<string, unknown>;
}

describe('MeetingListView 的列表', () => {
  it('请求带上 project_id，且**按会议时间倒序**（order_by 一次都不许丢）', async () => {
    setup();
    await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    expect(lastRequest().project_id).toBe(7);
    expect(lastRequest().order_by).toBe(MEETING_ORDER_BY);
  });

  it('每行显示 会议名称 / 会议时间 / 时长 / 参会人 / 状态', async () => {
    setup();
    await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const row = dataRows()[0].textContent ?? '';
    expect(row).toContain('需求评审会');
    expect(row).toContain('2026-12-20 10:00:00');
    expect(row).toContain('60');
    // 参会人显示**名字**（不是 id）
    expect(row).toContain('张三');
    expect(row).toContain('李四');
    // 状态显示字典标签
    expect(row).toContain('待召开');
  });
});

describe('MeetingListView 的权限门控', () => {
  it('没有 `…:create` 权限 ⇒ 「新增」按钮**整个不渲染**（不是 disabled）', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_meeting:pm_meeting:create',
    );

    const { container } = await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const createButton = Array.from(
      container.querySelectorAll('button'),
    ).find((button) => button.textContent?.trim() === '新增');
    expect(createButton, '没 create 权限却出现了「新增」按钮').toBeFalsy();
  });

  it('有 `…:create` 权限 ⇒ 有「新增」按钮', async () => {
    setup();
    const { container } = await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const createButton = Array.from(
      container.querySelectorAll('button'),
    ).find((button) => button.textContent?.trim() === '新增');
    expect(createButton, '有 create 权限却没有「新增」按钮').toBeTruthy();
  });

  it('没有 `…:query` 权限 ⇒ 显示**空态提示**（不是白屏、不报错、也不发请求）', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_meeting:pm_meeting:query',
    );

    const { container } = await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-testid="meeting-no-permission"]'),
        '没 query 权限时页签里什么都没有（白屏）',
      ).toBeTruthy();
    });

    // 不发列表请求（发了就是 403 ⇒ 弹错误提示）
    expect(mocks.listMeetings).not.toHaveBeenCalled();
  });
});

describe('MeetingListView 的删除二次确认', () => {
  it('文案照 deleteConfirmText（标题带实体名、内容带这一行的名字）', async () => {
    setup();
    const { container } = await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const deleteButton = Array.from(
      container.querySelectorAll('button'),
    ).find((button) => button.textContent?.trim() === '删除');
    expect(deleteButton, '操作列里没有「删除」按钮').toBeTruthy();

    deleteButton?.click();

    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });

    const pop = document.querySelector('.ant-popconfirm');
    expect(pop?.textContent ?? '').toContain('确认删除该会议记录?');
    expect(pop?.textContent ?? '').toContain('「需求评审会」删除后不可恢复。');
  });
});

/**
 * **「AI 总结」入口**（issue #523）——
 *
 * ⭐ PRD §7.5 是「针对某一条会议」⇒ ⇒ 入口是**每行一个**（不是页签级按钮）。
 */
describe('MeetingListView 的「AI 总结」入口（issue #523）', () => {
  it('每条会议都有一个「AI 总结」按钮', async () => {
    setup();
    await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const buttons = Array.from(
      document.querySelectorAll('[data-testid="meeting-ai-summary-button"]'),
    );
    expect(buttons.length).toBe(2);
  });
});
