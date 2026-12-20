import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMeeting,
  deleteMeeting,
  listMeetings,
  updateMeeting,
} from './meeting';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/**
 * 会议记录 service 的单测（issue #471）。
 *
 * 钉的是**后端的真实契约**（AiAdmin `app/plugin/module_pm_meeting/`）：
 * - 路径是**两段**的 `/pm_meeting/pm_meeting`（容器前缀 + controller 自己的 `/pm_meeting`）；
 * - `list` 走 query（`project_id` / `order_by` / 分页）；
 * - `update` 是 `PUT /update/{id}` 且要**整对象**（后端 UpdateSchema 继承 CreateSchema）；
 * - `delete` 的请求体是**裸数组**（不是 `{ ids }`）；
 * - ⛔ `attendees` **必须是对象** `{"user_ids": [...]}` —— 发数组 pydantic 直接 422
 *   （与 #470 的 `mentions` 同一个坑 ⇒ 复用 `mentionShape.toMentionsPayload`）。
 */
describe('pm meeting service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(request).mockResolvedValue({
      code: 0,
      msg: 'ok',
      data: null,
      status_code: 200,
      success: true,
    });
  });

  it('取会议记录列表:GET /pm_meeting/pm_meeting/list（带 project_id 与分页）', async () => {
    await listMeetings({ project_id: 7, page_no: 1, page_size: 10 });

    expect(request).toHaveBeenCalledWith('/pm_meeting/pm_meeting/list', {
      method: 'GET',
      params: {
        project_id: 7,
        page_no: 1,
        page_size: 10,
      },
    });
  });

  it('新增会议记录:POST /pm_meeting/pm_meeting/create', async () => {
    await createMeeting({
      project_id: 7,
      title: '需求评审会',
      meeting_time: '2026-12-21 10:00:00',
      duration_minutes: 60,
      attendees: { user_ids: [1, 2] },
      status_code: 'planned',
    });

    expect(request).toHaveBeenCalledWith('/pm_meeting/pm_meeting/create', {
      method: 'POST',
      data: {
        project_id: 7,
        title: '需求评审会',
        meeting_time: '2026-12-21 10:00:00',
        duration_minutes: 60,
        attendees: { user_ids: [1, 2] },
        status_code: 'planned',
      },
    });
  });

  it('⛔ attendees 发出去的是**对象**（数组会被后端 422）', async () => {
    await createMeeting({
      project_id: 7,
      title: '需求评审会',
      attendees: { user_ids: [1, 2] },
      status_code: 'planned',
    });

    const [, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { data: { attendees: unknown } },
    ];

    expect(Array.isArray(options.data.attendees)).toBe(false);
    expect(options.data.attendees).toEqual({ user_ids: [1, 2] });
  });

  it('改会议记录:PUT /pm_meeting/pm_meeting/update/{id}（整对象）', async () => {
    await updateMeeting(9, {
      project_id: 7,
      title: '需求评审会（改）',
      attendees: { user_ids: [] },
      status_code: 'done',
    });

    expect(request).toHaveBeenCalledWith('/pm_meeting/pm_meeting/update/9', {
      method: 'PUT',
      data: {
        project_id: 7,
        title: '需求评审会（改）',
        attendees: { user_ids: [] },
        status_code: 'done',
      },
    });
  });

  it('删会议记录:DELETE /pm_meeting/pm_meeting/delete（请求体是**裸数组**）', async () => {
    await deleteMeeting([3, 4]);

    expect(request).toHaveBeenCalledWith('/pm_meeting/pm_meeting/delete', {
      method: 'DELETE',
      data: [3, 4],
    });
  });
});
