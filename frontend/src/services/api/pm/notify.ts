import { request } from '@umijs/max';
import type { ApiResponse } from '@/services/types';
import { PM_NOTIFY_PREFIX } from './paths';

/**
 * 通知中心 service（issue #435）。
 *
 * 后端的坑:
 * - 路由前缀是**三段**的 `/pm_project/pm/notify`(容器前缀 + controller 自己的
 *   `/pm/notify`)—— 路径一律由 PM_NOTIFY_PREFIX 拼出
 * - `read_ids` 是**query 上的一个 JSON 字符串**(controller 里 `json.loads(read_ids)`)
 *   ⇒ 前端要把本地已读 id 数组 `JSON.stringify` 成**一个**字符串发出去
 * - `read-all`(v1)**什么都不落库**,只回 `{read_count, ts}` ⇒ 「全部已读」之后
 *   未读状态由**前端本地**负责(见 `@/components/notify/readStore`)
 * - ⚠️ 这两个请求都带 `skipUnauthorized`:顶栏的后台取数 401 **不该**把用户
 *   踢出登录(见 `src/requestErrorConfig.ts` 里那个开关的说明)
 */

/** 通知类型（后端 NotifyType） */
export type NotifyType =
  | 'mention'
  | 'assignment'
  | 'status'
  | 'milestone'
  | 'risk';

/** 通知指向的实体类型（后端 target_type） */
export type NotifyTargetType = 'task' | 'project' | 'milestone' | 'risk';

/**
 * 一条通知（后端 NotifyItemSchema）。
 *
 * ⚠️ `mention` 类依赖 `pm_comment` ⇒ **本仓还没有评论功能** ⇒ 这一类现在是空的
 * （前端**不必**为它做特殊分支，也别把「mention 能出来」当验收项）。
 */
export interface NotifyItem {
  /** 形如 `task-12-1734000000` / `comment-3` / `risk-5` / `milestone-2` */
  id: string;
  type: NotifyType;
  title: string;
  desc: string;
  /** 目标实体的 id（跳哪靠它 + target_type） */
  target_id: number;
  target_type: NotifyTargetType;
  created_by: number;
  /** ISO 时间字符串 */
  time: string;
  /** 是否未读（后端拿 `read_ids` 判的） */
  unread: boolean;
}

/** 通知列表（后端 NotifyFeedOutSchema） */
export interface NotifyFeed {
  items: NotifyItem[];
  /** 未读数 —— 顶栏铃铛上的数字就是它 */
  unread_count: number;
  page: number;
  page_size: number;
}

/** 「全部已读」的返回（后端 ReadAllOutSchema） */
export interface NotifyReadAll {
  /** ⚠️ v1 恒为 0（后端不落库） */
  read_count: number;
  /** 已读时间戳（ISO 字符串）—— 前端存本地 */
  ts: string;
}

/** 取通知列表的入参 */
export interface NotifyFeedParams {
  /** `unread` 只看未读 · `all` 全看（后端默认 `all`） */
  scope?: 'unread' | 'all';
  /** 页码（后端默认 1） */
  page?: number;
  /** 每页条数（后端 1–50，默认 20） */
  page_size?: number;
  /** **本地**已读的条目 id 数组 ⇒ 会被 `JSON.stringify` 成一个 query 参数 */
  read_ids?: string[];
}

/**
 * 取通知列表。
 *
 * @param params 取数参数（`read_ids` 是**本地**已读的 id 数组）
 */
export async function getNotifyFeed(
  params: NotifyFeedParams = {},
): Promise<ApiResponse<NotifyFeed>> {
  const {
    scope = 'all',
    page = 1,
    page_size = 20,
    read_ids = [],
  } = params;

  return request<ApiResponse<NotifyFeed>>(`${PM_NOTIFY_PREFIX}/feed`, {
    method: 'GET',
    params: {
      scope,
      page,
      page_size,
      // ⚠️ 后端要的是**一个 JSON 字符串**（controller 里 json.loads），
      //   不是数组、也不是重复的 read_ids= 参数
      read_ids: JSON.stringify(read_ids),
    },
    skipUnauthorized: true,
  });
}

/**
 * 「全部已读」（v1 简化版）。
 *
 * ⚠️ 后端**不落库**，只回一个时间戳 ⇒ 调用方要自己把已读 id 写进本地存储。
 */
export async function readAllNotify(): Promise<
  ApiResponse<NotifyReadAll>
> {
  return request<ApiResponse<NotifyReadAll>>(`${PM_NOTIFY_PREFIX}/read-all`, {
    method: 'POST',
    skipUnauthorized: true,
  });
}
