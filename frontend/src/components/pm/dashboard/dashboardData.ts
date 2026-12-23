/**
 * **PM 工作台的数据装配**（issue #490）。
 *
 * ## 口径从哪来
 *
 * 指标口径**全部**来自 `@/components/pm/progress/health`（纯函数）
 * ⇒ ⇒ 本文件只做「取数 + 归拢」，**不自己算指标** ⇒ ⇒ #491 复用同一套口径。
 *
 * ## 取数用的端点（**全是已有的 list 端点** ⇒ 不碰后端）
 *
 * - 项目：`GET /pm_project/pm_project/list`（`status_code` 可过滤，但「活跃」是
 *   **两个**状态码的并集 ⇒ 一次取全量在**本地**分流，避免两次请求口径分裂）；
 * - 任务：`GET /pm_project/pm_task/list`（`status_code` / `project_id` 可过滤）；
 * - 里程碑：`GET /pm_project/pm_milestone/list`（`project_id` / `status_code` 可过滤）。
 *
 * ⚠️ **后端 `page_size` 上限 100** ⇒ 超了直接 **422** ⇒ ⇒ 本文件**不拉大 `page_size`**，
 *    要精确计数就**用 `total`**（`PageResult` 自带 `total`）⇒ 不抽样。
 *
 * ## 里程碑为什么按 project_id 取
 *
 * 「每个项目的里程碑集合」是健康度与明细行的输入 ⇒ ⇒ **按 `project_id` 取**，
 * 并按 `has_next` **把页翻完**（最多 `DASHBOARD_MAX_PAGES` 页 ⇒ 触发上限时**显式提示**，
 * 不静默截断）。
 *
 * ## 工作台的口径范围
 *
 * - **活跃项目** = `status_code ∈ {planning, active}`（**`on_hold` 不算** ⇒ 另给「暂停 N 个」）；
 * - **里程碑达成率 / 红灯项目数** = **活跃项目合计**（与下方明细表同一批项目 ⇒ 自洽）；
 * - **任务完成率** = **全局口径**（不加 `project_id`）⇒ 与明细表的**按项目**口径**不同**，
 *   界面上分别写明（需求人员的裁定 #2）。
 */
import {
  computeHealth,
  computeMilestoneAchievement,
  computeTaskCompletion,
  currentDateISO,
  daysBetween,
  type HealthLevel,
  isMilestoneDone,
  isMilestoneDue,
  type MilestoneLike,
  pickNearestMilestone,
  toDateKey,
} from '@/components/pm/progress/health';
import { listMilestones, type MilestoneOut } from '@/services/api/pm/milestone';
import { listProjects, type ProjectOut } from '@/services/api/pm/project';
import { listTasks, type TaskOut } from '@/services/api/pm/task';
import type { ApiResponse, PageResult } from '@/services/types';

/** 列表翻页的每页条数（⚠️ **后端上限 100** ⇒ 不可再大） */
export const DASHBOARD_PAGE_SIZE = 100;

/** 列表翻页的**上限保护**（最多 10 页 ⇒ 1000 条）⇒ 触发时显式提示，不静默 */
export const DASHBOARD_MAX_PAGES = 10;

/** 「活跃」的项目状态码（**`on_hold` 不算** ⇒ 暂停 ≠ 活跃） */
export const ACTIVE_PROJECT_STATUS_CODES = ['planning', 'active'] as const;

/** 「暂停」的项目状态码 */
export const ON_HOLD_PROJECT_STATUS_CODE = 'on_hold';

/** 可注入的取数函数（测试用 ⇒ 默认是真 service） */
export interface DashboardLoaders {
  listProjects: typeof listProjects;
  listTasks: typeof listTasks;
  listMilestones: typeof listMilestones;
}

/** 取数选项 */
export interface DashboardLoadOptions {
  /** 时间基准（`YYYY-MM-DD`）⇒ 单测可固定 */
  today?: string;
  /** 「到期未完成」的宽限天数（默认取口径常量） */
  graceDays?: number;
  /** 覆盖取数函数（测试用） */
  loaders?: Partial<DashboardLoaders>;
}

/** 项目明细行 */
export interface DashboardProjectRow {
  id: number;
  name: string;
  code?: string | null;
  /** 项目状态码（`planning` / `active`） */
  statusCode?: string | null;
  /** 进度（0-100）= 该项目 done 任务数 / 该项目任务总数（**按 project_id 的口径**） */
  progress: number | null;
  /** 该项目的 done 任务数 */
  taskDone: number;
  /** 该项目的任务总数 */
  taskTotal: number;
  /** 健康度（取数失败 ⇒ `'unknown'`） */
  health: HealthLevel | 'unknown';
  /** 该项目无排期里程碑 ⇒ true（界面标「无排期」） */
  noSchedule: boolean;
  /** 延期率（0-1） */
  delayRate: number;
  /** 最近里程碑的名称 */
  latestMilestoneName: string | null;
  /** 最近里程碑的截止日 */
  latestMilestoneDue: string | null;
  /** 剩余估时（小时）= 该项目**未完成**任务的 `estimate_hours` 之和 */
  remainingHours: number | null;
}

/** 四张 KPI 卡的取值（**null = 取数失败 ⇒ 界面显示「—」，不显示 0**） */
export interface DashboardKpis {
  /** 活跃项目数 */
  activeProjects: number | null;
  /** 暂停项目数（副文案） */
  onHoldProjects: number | null;
  /** 任务完成率（全局口径） */
  taskCompletion: ReturnType<typeof computeTaskCompletion> | null;
  /** 里程碑达成率（活跃项目合计） */
  milestoneAchievement: ReturnType<typeof computeMilestoneAchievement> | null;
  /** 红灯项目数 */
  redProjects: number | null;
}

/** 状态分布的一项（**按状态码计数** ⇒ 界面自己配文案） */
export interface DashboardStatusCount {
  /** 状态码（`done` / `in_progress` / …） */
  code: string;
  /** 个数 */
  count: number;
}

/** 逾期里程碑（一行）⇒ home 页的「近期逾期里程碑」清单 */
export interface DashboardOverdueMilestone {
  /** 所属项目 id */
  projectId: number;
  /** 所属项目名 */
  projectName: string;
  /** 里程碑名 */
  milestoneName: string;
  /** 计划截止日（`YYYY-MM-DD`） */
  dueDate: string;
  /** 逾期天数（截止日 → 今天） */
  overdueDays: number;
}

/** 健康度分档的计数 */
export interface DashboardHealthCounts {
  green: number;
  yellow: number;
  red: number;
  /** 取数失败 ⇒ 判不出来的项目数 */
  unknown: number;
}

/** 一次装配的结果 */
export interface DashboardSnapshot {
  kpis: DashboardKpis;
  rows: DashboardProjectRow[];
  health: DashboardHealthCounts;
  /**
   * **项目状态分布**（全部项目 ⇒ 含暂停 / 已完成）
   *
   * ⭐ **issue #539**：home 页的「活跃项目数」卡要显示「规划中 / 进行中」两个分项
   * ⇒ ⇒ 这里给出**原始状态码的计数** ⇒ 界面自己挑（前端不另算一套口径）。
   */
  projectStatusCounts: DashboardStatusCount[];
  /**
   * **任务状态分布**（全局 ⇒ 已取到的任务）
   *
   * ⭐ **issue #539**：home 页的「任务状态分布」饼图。
   * ⚠️ 口径 = **已取到的任务行**（最多 `DASHBOARD_MAX_PAGES` × 100 条）
   *    ⇒ 与 KPI 卡「任务完成率」的**精确 total** 口径不同 ⇒ 界面上写明。
   */
  taskStatusCounts: DashboardStatusCount[];
  /**
   * **里程碑状态分布**（**活跃项目**的里程碑 ⇒ 与达成率同一批）
   *
   * ⭐ **issue #539**：home 页的「里程碑状态分布」。
   */
  milestoneStatusCounts: DashboardStatusCount[];
  /**
   * **逾期里程碑清单**（到期未完成 ⇒ 宽限 0 的那个集合 ⇒ 与延期率分子同源）
   *
   * ⭐ **issue #539**：home 页的「近期逾期里程碑」表。
   */
  overdueMilestones: DashboardOverdueMilestone[];
  /** 可读的错误提示（**页面顶部一条** ⇒ 不逐条弹） */
  errors: string[];
  /** 数据被上限截断 ⇒ 口径可能失真（界面要显式提示） */
  truncated: boolean;
}

/** 一页的结果 */
interface PageResultBundle<T> {
  items: T[];
  total: number;
  hasNext: boolean;
}

/**
 * 取**一页**（把信封拆开）。
 *
 * ⚠️ `page_size` **不许**大于 100（后端 422）⇒ 这里写死 `DASHBOARD_PAGE_SIZE`。
 */
async function fetchPage<T>(
  fetcher: (
    params: Record<string, unknown>,
  ) => Promise<ApiResponse<PageResult<T>>>,
  params: Record<string, unknown> = {},
): Promise<PageResultBundle<T>> {
  const response = await fetcher({
    page_no: 1,
    page_size: DASHBOARD_PAGE_SIZE,
    ...params,
  });
  const data = response?.data;
  return {
    items: data?.items ?? [],
    total: data?.total ?? 0,
    hasNext: data?.has_next ?? false,
  };
}

/**
 * **把页翻完**（按 `has_next` 判定）⇒ 返回全部条目。
 *
 * ⚠️ **上限保护**：最多 `DASHBOARD_MAX_PAGES` 页 ⇒ 触发上限 ⇒ `truncated = true`
 *    （界面**显式提示**，不静默丢数据）。
 */
async function fetchAll<T>(
  fetcher: (
    params: Record<string, unknown>,
  ) => Promise<ApiResponse<PageResult<T>>>,
  params: Record<string, unknown> = {},
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  for (let page = 1; page <= DASHBOARD_MAX_PAGES; page += 1) {
    const response = await fetcher({
      page_no: page,
      page_size: DASHBOARD_PAGE_SIZE,
      ...params,
    });
    const data = response?.data;
    items.push(...(data?.items ?? []));
    if (!data?.has_next) return { items, truncated: false };
  }
  return { items, truncated: true };
}

/** 项目是否「活跃」（`planning` / `active`） */
export function isActiveProject(project: ProjectOut): boolean {
  return (ACTIVE_PROJECT_STATUS_CODES as readonly string[]).includes(
    project.status_code ?? '',
  );
}

/** 项目是否「暂停」（`on_hold`） */
export function isOnHoldProject(project: ProjectOut): boolean {
  return project.status_code === ON_HOLD_PROJECT_STATUS_CODE;
}

/** 任务是否「未完成」（`status_code ≠ done` ⇒ 含 cancelled 等） */
export function isTaskUnfinished(task: TaskOut): boolean {
  return task.status_code !== 'done';
}

/**
 * **装配工作台数据**。
 *
 * ⚠️ **任一取数失败都不抛** ⇒ 记进 `errors`（界面顶部一条提示），
 *    对应的 KPI 取 `null` ⇒ 界面显示「—」⇒ **不显示 0**（0 与「没数据」含义不同），
 *    其余指标照常出数。
 */
export async function loadDashboardSnapshot(
  options: DashboardLoadOptions = {},
): Promise<DashboardSnapshot> {
  const loaders: DashboardLoaders = {
    listProjects,
    listTasks,
    listMilestones,
    ...(options.loaders ?? {}),
  };
  const today = options.today ?? currentDateISO();
  const errors: string[] = [];
  let truncated = false;

  // ① 项目：一次取全量 ⇒ 本地分流「活跃 / 暂停」
  let projects: ProjectOut[] = [];
  let projectsOk = true;
  try {
    const result = await fetchAll<ProjectOut>((params) =>
      loaders.listProjects(params as never),
    );
    projects = result.items;
    truncated = truncated || result.truncated;
  } catch {
    projectsOk = false;
    errors.push('项目列表加载失败');
  }

  const activeProjects = projects.filter(isActiveProject);
  const onHoldCount = projects.filter(isOnHoldProject).length;

  // ② 任务完成率（**全局口径**）：两次 list 各取 `total` ⇒ 精确、不抽样
  let taskCompletion: ReturnType<typeof computeTaskCompletion> | null = null;
  try {
    const all = await fetchPage<TaskOut>((params) =>
      loaders.listTasks(params as never),
    );
    const done = await fetchPage<TaskOut>((params) =>
      loaders.listTasks({ ...params, status_code: 'done' } as never),
    );
    taskCompletion = computeTaskCompletion(all.total, done.total);
  } catch {
    errors.push('任务统计加载失败');
  }

  // ③ 任务明细（一次取全量 ⇒ 本地按 project_id 分组 ⇒ 逐项目的进度与剩余估时）
  let taskRows: TaskOut[] = [];
  let taskRowsOk = true;
  try {
    const result = await fetchAll<TaskOut>((params) =>
      loaders.listTasks(params as never),
    );
    taskRows = result.items;
    truncated = truncated || result.truncated;
  } catch {
    taskRowsOk = false;
    errors.push('任务明细加载失败');
  }

  // ④ 里程碑：**按 project_id 取**，每个项目把页翻完
  const milestonesByProject = new Map<number, MilestoneOut[]>();
  const milestoneFailedProjects = new Set<number>();
  await Promise.all(
    activeProjects.map(async (project) => {
      if (project.id == null) return;
      try {
        const result = await fetchAll<MilestoneOut>((params) =>
          loaders.listMilestones({
            ...params,
            project_id: project.id,
          } as never),
        );
        milestonesByProject.set(project.id, result.items);
        if (result.truncated) truncated = true;
      } catch {
        milestoneFailedProjects.add(project.id);
      }
    }),
  );
  if (milestoneFailedProjects.size > 0) {
    errors.push('部分项目的里程碑加载失败');
  }

  // ⑤ 逐项目装配行 + 健康度
  const rows: DashboardProjectRow[] = [];
  const health: DashboardHealthCounts = {
    green: 0,
    yellow: 0,
    red: 0,
    unknown: 0,
  };
  const allMilestones: MilestoneLike[] = [];
  /**
   * **逾期里程碑清单**（issue #539 ⇒ home 页的「近期逾期里程碑」）
   *
   * ⚠️ 判据**直接用共享口径的纯函数**（`isMilestoneDue` / `isMilestoneDone`
   *    / `daysBetween`）⇒ ⇒ **不是第二份算法** ⇒ ⇒ 与延期率的分子同源。
   */
  const overdueMilestones: DashboardOverdueMilestone[] = [];

  for (const project of activeProjects) {
    if (project.id == null) continue;
    const milestones = milestonesByProject.get(project.id) ?? [];
    allMilestones.push(...milestones);

    const projectName = project.name ?? `项目 ${project.id}`;
    for (const milestone of milestones) {
      if (!isMilestoneDue(milestone, today)) continue;
      if (isMilestoneDone(milestone)) continue;
      const dueDate = toDateKey(milestone.due_date);
      if (dueDate == null) continue;
      const overdueDays = daysBetween(dueDate, today);
      if (Number.isNaN(overdueDays)) continue;
      overdueMilestones.push({
        projectId: project.id,
        projectName,
        milestoneName: milestone.name ?? `里程碑 ${milestone.id ?? ''}`.trim(),
        dueDate,
        overdueDays,
      });
    }

    const projectTasks = taskRows.filter(
      (task) => task.project_id === project.id,
    );
    const taskDone = projectTasks.filter(
      (task) => task.status_code === 'done',
    ).length;
    const taskTotal = projectTasks.length;
    const progress =
      taskRowsOk && taskTotal > 0
        ? Math.round((taskDone / taskTotal) * 100)
        : null;
    const remainingHours = taskRowsOk
      ? projectTasks
          .filter(isTaskUnfinished)
          .reduce((sum, task) => sum + (task.estimate_hours ?? 0), 0)
      : null;

    const failed = milestoneFailedProjects.has(project.id);
    const computed = computeHealth(milestones, today, options.graceDays);
    const level: HealthLevel | 'unknown' = failed ? 'unknown' : computed.level;
    if (level === 'green') health.green += 1;
    else if (level === 'yellow') health.yellow += 1;
    else if (level === 'red') health.red += 1;
    else health.unknown += 1;

    const nearest = pickNearestMilestone(milestones);

    rows.push({
      id: project.id,
      name: project.name ?? `项目 ${project.id}`,
      code: project.code ?? null,
      statusCode: project.status_code ?? null,
      progress,
      taskDone,
      taskTotal,
      health: level,
      noSchedule: computed.noSchedule,
      delayRate: computed.delay.rate,
      latestMilestoneName: nearest?.name ?? null,
      latestMilestoneDue: nearest?.due_date ?? null,
      remainingHours,
    });
  }

  // ⑥ 里程碑达成率（**活跃项目合计** ⇒ 与明细表同一批项目 ⇒ 自洽）
  const milestoneAchievement = milestoneFailedProjects.size
    ? null
    : computeMilestoneAchievement(allMilestones, today);

  // ⑦ 红灯项目数 = 三档判红的项目数（**不是**「有 at_risk 字段的项目数」——那恒为 0）
  const redProjects = milestoneFailedProjects.size > 0 ? null : health.red;

  return {
    kpis: {
      // ⚠️ 项目列表失败 ⇒ 这两张卡显示「—」（**不显示 0** ⇒ 0 与「没数据」含义不同）
      activeProjects: projectsOk ? activeProjects.length : null,
      onHoldProjects: projectsOk ? onHoldCount : null,
      taskCompletion,
      milestoneAchievement,
      redProjects,
    },
    rows,
    health,
    // ⭐ issue #539：home 页用的三份分布 / 清单（都是**当前可算**的量 ⇒ 不编同比）
    projectStatusCounts: countByStatus(projects),
    taskStatusCounts: countByStatus(taskRows),
    milestoneStatusCounts: countByStatus(allMilestones),
    overdueMilestones: overdueMilestones.sort(
      (a, b) => b.overdueDays - a.overdueDays,
    ),
    errors,
    truncated,
  };
}

/**
 * **按状态码计数**（issue #539 ⇒ home 页的分布图）。
 *
 * ⚠️ **只数个数** ⇒ **不解释状态**（文案与配色由界面 / 字典负责）
 * ⇒ ⇒ **不构成第二份口径算法**（健康度 / 达成率 / 完成率仍只在 `health.ts`）。
 * ⚠️ 空的 `status_code` 记成 `unknown`（不丢数据）。
 */
function countByStatus(
  items: { status_code?: string | null }[],
): DashboardStatusCount[] {
  const counter = new Map<string, number>();
  for (const item of items) {
    const code = item.status_code ?? 'unknown';
    counter.set(code, (counter.get(code) ?? 0) + 1);
  }
  return [...counter.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** 延期率的文字形态（`12.5%`；无排期 ⇒ 「无排期」） */
export function formatDelayRate(rate: number, noSchedule: boolean): string {
  if (noSchedule) return '无排期';
  return `${(rate * 100).toFixed(1)}%`;
}
