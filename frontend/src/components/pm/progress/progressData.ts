/**
 * **项目详情「进度」页签的取数装配**（issue #491）。
 *
 * ## 口径从哪来
 *
 * 指标口径**全部**来自 `@/components/pm/progress/health`（纯函数）
 * ⇒ ⇒ 本文件只做「取数 + 归拢」，**不自己算指标**
 * ⇒ ⇒ 与 #490 的 PM 工作台**同一套口径**（同一个项目 ⇒ 同一个数）。
 *
 * ## 取数用的端点（**全是已有的 list 端点** ⇒ 不碰后端）
 *
 * - 任务：`GET /pm_project/pm_task/list`（`project_id` 可过滤）；
 * - 里程碑：`GET /pm_project/pm_milestone/list`（`project_id` 可过滤）。
 *
 * ⚠️ **里程碑与任务都必须按 `project_id` 取** —— 拿全局集合算**单项目**指标
 *   ⇒ ⇒ 延期率与健康度会「串味」（这是本单踩过的坑）。
 *
 * ⚠️ **后端 `page_size` 上限 100** ⇒ 超了直接 **422** ⇒ ⇒ 本文件**不拉大 `page_size`**，
 *    并按 `has_next` **把页翻完**（最多 `PROGRESS_MAX_PAGES` 页 ⇒ 触发上限时**显式提示**，
 *    不静默截断）。
 *
 * ⛔ **只读**：本文件只调 `list*` ⇒ **不发任何写请求**（不写 `at_risk` / 不改状态）。
 */
import {
  computeEffortCompletion,
  computeHealth,
  computeMilestoneAchievement,
  computeRemainingEstimateHours,
  computeTaskCompletion,
  currentDateISO,
  type AchievementResult,
  type EffortCompletionResult,
  type HealthResult,
  pickNearestMilestone,
  type TaskCompletionResult,
} from '@/components/pm/progress/health';
import {
  computeProgressPrediction,
  type ProgressPrediction,
} from '@/components/pm/progress/prediction';
import { listMilestones, type MilestoneOut } from '@/services/api/pm/milestone';
import { listTasks, type TaskOut } from '@/services/api/pm/task';
import type { ApiResponse, PageResult } from '@/services/types';

/** 列表翻页的每页条数（⚠️ **后端上限 100** ⇒ 不可再大） */
export const PROGRESS_PAGE_SIZE = 100;

/** 列表翻页的**上限保护**（最多 10 页 ⇒ 1000 条）⇒ 触发时显式提示，不静默 */
export const PROGRESS_MAX_PAGES = 10;

/** 可注入的取数函数（测试用 ⇒ 默认是真 service） */
export interface ProgressLoaders {
  listTasks: typeof listTasks;
  listMilestones: typeof listMilestones;
}

/** 取数选项 */
export interface ProgressLoadOptions {
  /** 时间基准（`YYYY-MM-DD`）⇒ 单测可固定 */
  today?: string;
  /** 「到期未完成」的宽限天数（默认取口径常量） */
  graceDays?: number;
  /** 覆盖取数函数（测试用） */
  loaders?: Partial<ProgressLoaders>;
}

/**
 * **一次装配的结果**。
 *
 * ⚠️ 任一指标为 `null` ⇒ **取数失败** ⇒ 界面显示「—」（**不显示 0**）
 *    ⇒ 0 与「没数据」含义不同（与 #490 同一原则）。
 */
export interface ProjectProgressSnapshot {
  /** 任务完成率（done 任务数 / 该项目任务总数） */
  taskCompletion: TaskCompletionResult | null;
  /** 估时完成率（按已交付任务算；分母 0 ⇒ 项目均值兜底） */
  effortCompletion: EffortCompletionResult | null;
  /** 里程碑达成率 */
  milestoneAchievement: AchievementResult | null;
  /** 健康度三档 */
  health: HealthResult | null;
  /** 剩余估时（小时）= 该项目**未完成**任务的 `estimate_hours` 之和（**当前值，非燃尽**） */
  remainingHours: number | null;
  /** **进度预测**（issue #525 · 前端算的基础速率外推；任务取数失败 ⇒ `null`） */
  prediction: ProgressPrediction | null;
  /** 最近里程碑 */
  nearestMilestone: MilestoneOut | null;
  /** 可读的错误提示（页面上一条提示 ⇒ 不逐条弹） */
  errors: string[];
  /** 数据被上限截断 ⇒ 口径可能失真（界面要显式提示） */
  truncated: boolean;
}

/**
 * 把页翻完（按 `has_next` 判定）⇒ 返回全部条目。
 *
 * ⚠️ **上限保护**：最多 `PROGRESS_MAX_PAGES` 页 ⇒ 触发上限 ⇒ `truncated = true`
 *    （界面**显式提示**，不静默丢数据）。
 */
async function fetchAllPages<T>(
  fetcher: (
    params: Record<string, unknown>,
  ) => Promise<ApiResponse<PageResult<T>>>,
  params: Record<string, unknown> = {},
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  for (let page = 1; page <= PROGRESS_MAX_PAGES; page += 1) {
    const response = await fetcher({
      page_no: page,
      page_size: PROGRESS_PAGE_SIZE,
      ...params,
    });
    const data = response?.data;
    items.push(...(data?.items ?? []));
    if (!data?.has_next) return { items, truncated: false };
  }
  return { items, truncated: true };
}

/** 任务是否「已完成」（`status_code = done`） */
export function isTaskDone(task: TaskOut): boolean {
  return task.status_code === 'done';
}

/**
 * **装配单个项目的进度快照**。
 *
 * ⚠️ **任一取数失败都不抛** ⇒ 记进 `errors`（界面顶部一条提示），
 *    对应的指标取 `null` ⇒ 界面显示「—」⇒ **不显示 0**。
 */
export async function loadProjectProgress(
  projectId: number,
  options: ProgressLoadOptions = {},
): Promise<ProjectProgressSnapshot> {
  const loaders: ProgressLoaders = {
    listTasks,
    listMilestones,
    ...(options.loaders ?? {}),
  };
  const today = options.today ?? currentDateISO();
  const errors: string[] = [];
  let truncated = false;

  // ① 任务（**按 project_id 取** ⇒ 翻完页）
  let tasks: TaskOut[] = [];
  let tasksOk = true;
  try {
    const result = await fetchAllPages<TaskOut>((params) =>
      loaders.listTasks({ ...params, project_id: projectId } as never),
    );
    tasks = result.items;
    truncated = truncated || result.truncated;
  } catch {
    tasksOk = false;
    errors.push('任务加载失败');
  }

  // ② 里程碑（**按 project_id 取** ⇒ 翻完页）
  let milestones: MilestoneOut[] = [];
  let milestonesOk = true;
  try {
    const result = await fetchAllPages<MilestoneOut>((params) =>
      loaders.listMilestones({ ...params, project_id: projectId } as never),
    );
    milestones = result.items;
    truncated = truncated || result.truncated;
  } catch {
    milestonesOk = false;
    errors.push('里程碑加载失败');
  }

  // ③ 四个指标（**口径全部来自共享模块** ⇒ 不在这里自己算）
  const taskCompletion = tasksOk
    ? computeTaskCompletion(
        tasks.length,
        tasks.filter(isTaskDone).length,
      )
    : null;
  const effortCompletion = tasksOk ? computeEffortCompletion(tasks) : null;
  const milestoneAchievement = milestonesOk
    ? computeMilestoneAchievement(milestones, today)
    : null;
  const health = milestonesOk
    ? computeHealth(milestones, today, options.graceDays)
    : null;

  // ④ 剩余估时（**当前值** ⇒ ⛔ 不是燃尽图）⇒ 口径来自共享模块（不许自己算）
  const remainingHours = tasksOk
    ? computeRemainingEstimateHours(tasks)
    : null;

  // ⑤ 进度预测（issue #525 · **前端算的基础速率外推** ⇒ 不依赖 AI）
  const prediction = tasksOk
    ? computeProgressPrediction(tasks, { today })
    : null;

  return {
    taskCompletion,
    effortCompletion,
    milestoneAchievement,
    health,
    remainingHours,
    prediction,
    nearestMilestone: milestonesOk ? pickNearestMilestone(milestones) : null,
    errors,
    truncated,
  };
}
