import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMyStats } from './meStats';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/**
 * 「我的统计」service 的单测（issue #435）。
 *
 * 路径是**三段**的 `/pm_project/pm/me`（容器前缀 + controller 自己的 `/pm/me`）。
 */
describe('pm meStats service', () => {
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

  it('取我的统计:GET /pm_project/pm/me/stats', async () => {
    await getMyStats();

    expect(request).toHaveBeenCalledWith('/pm_project/pm/me/stats', {
      method: 'GET',
      skipUnauthorized: true,
    });
  });

  it('原样返回后端的三个数(不加工、不补默认值)', async () => {
    vi.mocked(request).mockResolvedValue({
      code: 0,
      msg: 'ok',
      data: { active_tasks: 3, week_done: 5, ai_used: 0 },
      status_code: 200,
      success: true,
    });

    const res = await getMyStats();

    // ⚠️ `ai_used` 后端恒为 0 ⇒ 前端**不许**自己算一个数糊上去
    expect(res?.data).toEqual({ active_tasks: 3, week_done: 5, ai_used: 0 });
  });
});
