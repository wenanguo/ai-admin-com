import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createComment,
  deleteComments,
  listComments,
  updateComment,
} from './comment';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/**
 * 评论 service 的单测（issue #470）。
 *
 * 钉的是**后端的真实契约**（AiAdmin `app/plugin/module_pm_comment/`）：
 * - 路径是**两段**的 `/pm_comment/pm_comment`（容器前缀 + controller 自己的 `/pm_comment`）；
 * - `list` 走 query（`target_type_code` / `target_id`）⇒ **按 target_id 过滤**；
 * - `update` 是 `PUT /update/{id}` 且要**整对象**（后端 UpdateSchema 继承 CreateSchema）；
 * - `delete` 的请求体是**裸数组**（不是 `{ ids }`）；
 * - ⛔ `mentions` **必须是对象** `{"user_ids": [...]}` —— 发数组 pydantic 直接 422。
 */
describe('pm comment service', () => {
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

  it('取评论列表:GET /pm_comment/pm_comment/list（带 target_type_code 与 target_id）', async () => {
    await listComments({ target_type_code: 'task', target_id: 12 });

    expect(request).toHaveBeenCalledWith('/pm_comment/pm_comment/list', {
      method: 'GET',
      params: {
        target_type_code: 'task',
        target_id: 12,
        page_no: 1,
        page_size: 100,
      },
    });
  });

  it('发评论:POST /pm_comment/pm_comment/create', async () => {
    await createComment({
      target_type_code: 'task',
      target_id: 12,
      content: 'hi',
      mentions: { user_ids: [1] },
    });

    expect(request).toHaveBeenCalledWith('/pm_comment/pm_comment/create', {
      method: 'POST',
      data: {
        target_type_code: 'task',
        target_id: 12,
        content: 'hi',
        mentions: { user_ids: [1] },
      },
    });
  });

  it('⛔ mentions 发出去的是**对象**（数组会被后端 422）', async () => {
    await createComment({
      target_type_code: 'task',
      target_id: 12,
      content: 'hi',
      mentions: { user_ids: [1, 2] },
    });

    const [, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { data: { mentions: unknown } },
    ];

    expect(Array.isArray(options.data.mentions)).toBe(false);
    expect(options.data.mentions).toEqual({ user_ids: [1, 2] });
  });

  it('改评论:PUT /pm_comment/pm_comment/update/{id}（整对象）', async () => {
    await updateComment(9, {
      target_type_code: 'task',
      target_id: 12,
      content: '改过了',
      mentions: { user_ids: [] },
    });

    expect(request).toHaveBeenCalledWith('/pm_comment/pm_comment/update/9', {
      method: 'PUT',
      data: {
        target_type_code: 'task',
        target_id: 12,
        content: '改过了',
        mentions: { user_ids: [] },
      },
    });
  });

  it('删评论:DELETE /pm_comment/pm_comment/delete（请求体是**裸数组**）', async () => {
    await deleteComments([3, 4]);

    expect(request).toHaveBeenCalledWith('/pm_comment/pm_comment/delete', {
      method: 'DELETE',
      data: [3, 4],
    });
  });
});
