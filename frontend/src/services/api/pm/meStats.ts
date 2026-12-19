import { request } from '@umijs/max';
import type { ApiResponse } from '@/services/types';
import { PM_ME_PREFIX } from './paths';

/**
 * 「我的统计」service（issue #435）。
 *
 * 后端的坑:
 * - 路由前缀是**三段**的 `/pm_project/pm/me`(容器前缀 + controller 自己的
 *   `/pm/me`)—— 路径一律由 PM_ME_PREFIX 拼出
 * - ⚠️ `ai_used` **后端硬编码为 0**(AI chat 的 schema 还没定,见后端
 *   `me_stats/service.py` 的 TODO)⇒ 前端**照常显示这张卡**,值就是后端返回的 0,
 *   **不许自己算一个 AI 次数糊上去**
 * - ⚠️ 这个请求带 `skipUnauthorized`:它是页面上的一个卡片,401 **不该**把用户
 *   踢出登录(见 `src/requestErrorConfig.ts` 里那个开关的说明)
 */

/** 「我的统计」的三个数（后端 me_stats/service.py 的返回值） */
export interface MyStats {
  /** 我名下**未完成**的任务数（status 不在 done / cancelled） */
  active_tasks: number;
  /** 本周完成的任务数（assignee 是我 · status=done · 实际完成日 ≥ 本周一） */
  week_done: number;
  /** AI 使用次数 —— ⚠️ 后端恒为 0 */
  ai_used: number;
}

/** 取「我的统计」 */
export async function getMyStats(): Promise<ApiResponse<MyStats>> {
  return request<ApiResponse<MyStats>>(`${PM_ME_PREFIX}/stats`, {
    method: 'GET',
    skipUnauthorized: true,
  });
}
