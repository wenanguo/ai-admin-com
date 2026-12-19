import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getNotifyFeed, readAllNotify } from './notify';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/**
 * 通知中心 service 的单测（issue #435）。
 *
 * 钉的是**后端的真实契约**：
 * - 路径是三段的 `/pm_project/pm/notify`（容器前缀 + controller 自己的 `/pm/notify`）；
 * - `read_ids` 是**一个** query 参数、值是**一个 JSON 字符串**
 *   （后端 controller 里 `json.loads(read_ids)` ⇒ 传数组会 500/空列表）；
 * - `read-all` 是 POST。
 */
describe('pm notify service', () => {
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

  it('取通知列表:GET /pm_project/pm/notify/feed', async () => {
    await getNotifyFeed();

    expect(request).toHaveBeenCalledWith('/pm_project/pm/notify/feed', {
      method: 'GET',
      params: {
        scope: 'all',
        page: 1,
        page_size: 20,
        read_ids: '[]',
      },
      skipUnauthorized: true,
    });
  });

  it('read_ids 拼成**一个** JSON 字符串(query 上只带一个 read_ids)', async () => {
    await getNotifyFeed({
      scope: 'unread',
      page: 2,
      page_size: 10,
      read_ids: ['task-12-1734000000', 'risk-5'],
    });

    const [, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { params: Record<string, unknown> },
    ];
    const params = options.params;

    // ⚠️ **一个**参数、值是 **JSON 字符串**（不是数组）
    expect(Object.keys(params)).toContain('read_ids');
    expect(typeof params.read_ids).toBe('string');
    expect(params.read_ids).toBe('["task-12-1734000000","risk-5"]');
    expect(JSON.parse(params.read_ids as string)).toEqual([
      'task-12-1734000000',
      'risk-5',
    ]);
    expect(params.scope).toBe('unread');
    expect(params.page).toBe(2);
    expect(params.page_size).toBe(10);
  });

  it('没传 read_ids 时默认是空数组的 JSON 字符串', async () => {
    await getNotifyFeed({});

    const [, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { params: Record<string, unknown> },
    ];
    expect(options.params.read_ids).toBe('[]');
  });

  it('全部已读:POST /pm_project/pm/notify/read-all', async () => {
    await readAllNotify();

    expect(request).toHaveBeenCalledWith('/pm_project/pm/notify/read-all', {
      method: 'POST',
      skipUnauthorized: true,
    });
  });
});
