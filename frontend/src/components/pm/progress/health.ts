/**
 * **PM 进度指标的口径纯函数**（issue #490 · PMO 工作台）。
 *
 * ⚠️ **这一份是 #490 与 #491 共用的唯一口径实现**
 *    （#491 = 项目详情页的「进度」页签）⇒ ⇒ **不许在工作台与页签里各算一套**
 *    ⇒ ⇒ 改口径只改这里。
 *
 * ## 口径的出处
 *
 * 需求人员在 issue #490 的「PM 口径裁定」评论（2026-12-22）里逐条裁定，
 * 本文件的每个函数对应其中一条 ⇒ **代码注释即口径**。
 *
 * ## 为什么要前端自己算「到期未完成」
 *
 * 后端**不写** `at_risk` / `missed`：需求人员核过 `AiAdmin/backend/app/` 全仓，
 * 搜这两个词只命中 APScheduler 自己的 `EVENT_JOB_MISSED`（与里程碑无关），
 * `app/plugin/` 下**没有**扫里程碑的定时任务 ⇒ ⇒ 这两个状态码在库里**永远是空的**。
 *
 * ⇒ ⇒ PRD §6.4 的红灯条件「任一里程碑 `at_risk`」**永远不会触发**
 * ⇒ ⇒ **前端自己算「到期未完成」**（`due_date ≤ 今天` 且 `status ≠ done`）
 * ⇒ ⇒ **红灯判据与延期率用同一套算法**（同一个集合，两个用途）
 * ⇒ ⇒ 界面上**不显示** `at_risk` / `missed` 徽章（用户看到的是绿 / 黄 / 红）。
 *
 * ## 纯函数
 *
 * - **不依赖 React**（可在任意环境里 import）；
 * - **时间基准由参数传入**（`today`，`YYYY-MM-DD`）⇒ 单测不随日历漂移；
 * - **入参只要求最小的字段形状**（`MilestoneLike`）⇒ 后端出参、测试假数据都能直接喂。
 */

/** 里程碑的最小形状（只要状态与截止日） */
export interface MilestoneLike {
  /** 状态码（字典 `module_pm_milestone_status`） */
  status_code?: string | null;
  /** 计划截止日期（`YYYY-MM-DD`，也接受带时间的 ISO 串） */
  due_date?: string | null;
}

/** 健康度三档（互斥且完备） */
export type HealthLevel = 'red' | 'yellow' | 'green';

/**
 * 红灯的延期率阈值：**> 30%** ⇒ 红。
 *
 * ⚠️ 判据是**严格大于**（`> 0.3`）⇒ 恰好 30% 落**黄**（与裁定一致）。
 */
export const HEALTH_RED_DELAY_THRESHOLD = 0.3;

/**
 * 「到期未完成」（前端算的 `at_risk`）的**宽限天数**（红灯的第一条判据用）。
 *
 * ## 两个集合的分工（★ 别混 · #491 复用时也一样）
 *
 * | 用途 | 判据 | 宽限 |
 * | ---- | ---- | ---- |
 * | **延期率分子** | `due_date ≤ 今天` 且 `status ≠ done` | **0**（到期就算延期） |
 * | **红灯的「到期未完成」** | `today > due_date + grace(3d)` 且 `status ≠ done` | **3** |
 *
 * ⇒ 两者**不是同一个集合** ⇒ ⇒ 三档自洽且**黄档可达**。
 *
 * ## 宽限 3 天的依据
 *
 * PRD-v2 §3.2 的里程碑状态机：`in_progress --cron tick--> guard: today > due_date + grace(3d) --> at_risk`
 * ⇒ ⇒ PRD 自己就是「宽限 3 天」的阶梯（后面还有 `+14d --> missed`）⇒ ⇒
 * **宽限 0 反而等于把 `at_risk` 当成 `missed`** ⇒ ⇒ 取 3 天。
 *
 * ⚠️ **需求人员的裁定原文**（issue #490 评论）里写的是「宽限 0」的写法
 *    （⇒ 那时「延期率 > 0 ⇔ 存在到期未完成」⇒ **黄档不可达**）
 *    ⇒ ⇒ 已向需求人员提问并裁定为 **3 天**（口径裁定记录见 PR 正文与 note）。
 *
 * ⚠️ **本常量 = PRD-v2 §3.2 的 `at_risk` guard `grace(3d)`**（不是随手拍的数字）。
 *
 * ⚠️ **延期率分子仍然是宽限 0 的那个集合**（裁定原样不动）⇒ ⇒ 改宽限**只影响红灯判据**，
 *    **不影响延期率**（也不影响里程碑达成率）。
 */
export const HEALTH_OVERDUE_GRACE_DAYS = 3;

/** 延期率的计算结果 */
export interface DelayRateResult {
  /** 分子：**到期未完成**的里程碑数（`due_date ≤ 今天` 且 `status ≠ done`） */
  delayed: number;
  /** 分母：**已排期且已到期**的里程碑数（`due_date` 非空且 `≤ 今天`） */
  due: number;
  /** 延期率 = `delayed / due`（分母为 0 ⇒ 记 0） */
  rate: number;
}

/** 健康度的计算结果 */
export interface HealthResult {
  /** 三档之一 */
  level: HealthLevel;
  /** 分母为 0（**无排期**）⇒ true（界面标「无排期」） */
  noSchedule: boolean;
  /** 是否存在「到期未完成」的里程碑（前端算的 `at_risk`） */
  overdue: boolean;
  /** 延期率的明细（分子 / 分母 / 比率） */
  delay: DelayRateResult;
}

/** 里程碑达成率的计算结果 */
export interface AchievementResult {
  /** 分子：已到期的里程碑里 `status_code = done` 的那些 */
  done: number;
  /** 分母：已排期且已到期的里程碑数 */
  due: number;
  /** 达成率 = `done / due`（分母为 0 ⇒ 记 0） */
  rate: number;
}

/** 任务完成率的计算结果 */
export interface TaskCompletionResult {
  /** 分子：done 的任务数 */
  done: number;
  /** 分母：任务总数 */
  total: number;
  /** 完成率 = `done / total`（分母为 0 ⇒ 记 0） */
  rate: number;
}

/**
 * 取「今天」的日期部分（**Asia/Shanghai / 北京时间**，`YYYY-MM-DD`）。
 *
 * ⚠️ **时间基准统一按北京时间**（需求人员的补充裁定②；与 PRD §1.3 的 mock 数据一致）
 *   ⇒ ⇒ 「今天」不能按浏览器本地时区算（跨时区的同事会看到不同的数）。
 * ⚠️ 只在**调用方不传 `today`** 时用它 ⇒ 单测一律显式传 ⇒ 不随日历漂移。
 */
export function currentDateISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * 取日期字符串的**日期部分**（`2026-03-01T08:00:00` ⇒ `2026-03-01`）。
 *
 * ⚠️ 空值 / 认不出来的值 ⇒ `null`（**视为未排期**，不进分母）。
 */
export function toDateKey(value?: string | null): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const key = text.slice(0, 10);
  // ⚠️ 只认 `YYYY-MM-DD` 形状 ⇒ 其它一律当「未排期」（宁可不算，也不算错）
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

/**
 * 里程碑是否**已到期**（`due_date` 非空且 `due_date ≤ 今天`）。
 *
 * ⚠️ 「当天到期」算已到期（`≤`，不是 `<`）—— 与裁定一致。
 */
export function isMilestoneDue(
  milestone: MilestoneLike,
  today: string,
): boolean {
  const due = toDateKey(milestone.due_date);
  if (!due) return false;
  return due <= today;
}

/**
 * 里程碑是否**已完成**（`status_code = done`）。
 *
 * ⚠️ 别的状态码（`missed` / `at_risk` / `in_progress` …）**都不算完成** ⇒
 *    「到期未完成」= 已到期 且 不是这个函数判定的完成。
 */
export function isMilestoneDone(milestone: MilestoneLike): boolean {
  return milestone.status_code === 'done';
}

/**
 * **延期率**（裁定 #4）。
 *
 * - 分母 = 已排期且已到期的里程碑数（`due_date` **非空**且 `≤ 今天`）
 *   ⇒ **未排期（`due_date` 为空）不进分母**；
 * - 分子 = 其中 `status ≠ done` 的那些（**到期未完成**）
 *   ⇒ ⚠️ `at_risk`（还没到期）**不进**分子
 *   ⇒ ⚠️ `missed` 与「到期未完成」是**同一个集合** ⇒ **不得相加**（会重复计数）；
 * - 分母为 0 ⇒ 延期率记 **0**（不报 NaN）。
 */
export function computeDelayRate(
  milestones: MilestoneLike[],
  today: string = currentDateISO(),
): DelayRateResult {
  let due = 0;
  let delayed = 0;
  for (const milestone of milestones) {
    if (!isMilestoneDue(milestone, today)) continue;
    due += 1;
    if (!isMilestoneDone(milestone)) delayed += 1;
  }
  return { delayed, due, rate: due === 0 ? 0 : delayed / due };
}

/**
 * **里程碑达成率**（裁定 #3）。
 *
 * - 分母 = 已排期且已到期的里程碑数（同延期率的分母）；
 * - 分子 = 其中 `status_code = done` 的那些；
 * - 分母为 0 ⇒ 达成率记 **0**。
 */
export function computeMilestoneAchievement(
  milestones: MilestoneLike[],
  today: string = currentDateISO(),
): AchievementResult {
  let due = 0;
  let done = 0;
  for (const milestone of milestones) {
    if (!isMilestoneDue(milestone, today)) continue;
    due += 1;
    if (isMilestoneDone(milestone)) done += 1;
  }
  return { done, due, rate: due === 0 ? 0 : done / due };
}

/**
 * **两个日期之间相差的自然日**（`today - due`；`due` 在未来 ⇒ 负数）。
 *
 * ⚠️ 用 **UTC** 解析 `YYYY-MM-DD` ⇒ 不受本地时区 / 夏令时影响。
 */
export function daysBetween(due: string, today: string): number {
  const from = Date.parse(`${due}T00:00:00Z`);
  const to = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return Number.NaN;
  return Math.round((to - from) / 86_400_000);
}

/**
 * **健康度三档**（issue #490 的口径裁定 + 宽限 3 天的补充裁定）—— 互斥且完备。
 *
 * - 🔴 **红** = 任一里程碑「**超期 3 天未完成**」**或** 延期率 **> 30%**；
 * - 🟡 **黄** = 无「超期 3 天未完成」**且** **0 < 延期率 ≤ 30%**（= 到期了但还没超 3 天）；
 * - 🟢 **绿** = 无「超期 3 天未完成」**且** 延期率 **= 0**；
 * - 分母为 0（**无排期**）⇒ 延期率 0 ⇒ 落**绿** + `noSchedule = true`。
 *
 * ⚠️ **「无 missed」这个判据整个去掉**（依赖后端那个**永远是空的**死字段 ⇒ 会漏判）。
 *
 * ⚠️ **红灯的「到期未完成」与延期率的分子不是同一个集合**：
 *    前者宽限 **3 天**（PRD §3.2 的 `at_risk` guard），后者宽限 **0**（到期就算延期）
 *    ⇒ ⇒ **黄档可达** ⇒ 三档互斥且完备。
 *
 * @param milestones 里程碑集合
 * @param today  时间基准（`YYYY-MM-DD`）
 * @param graceDays 「到期未完成」的宽限天数（默认取 `HEALTH_OVERDUE_GRACE_DAYS`）
 *                 ⇒ 判据是 `today > due_date + graceDays`（**严格大于**）
 */
export function computeHealth(
  milestones: MilestoneLike[],
  today: string = currentDateISO(),
  graceDays: number = HEALTH_OVERDUE_GRACE_DAYS,
): HealthResult {
  const delay = computeDelayRate(milestones, today);

  /*
    「到期未完成」（前端算的 `at_risk`）= 已到期且未完成，且**逾期天数 > 宽限天数**。
    ⚠️ 宽限 3 ⇒ `today > due_date + 3 天`（与 PRD §3.2 的 guard 一致）。
    ⚠️ 与延期率的分子（宽限 0）**不是同一个集合** ⇒ ⇒ 黄档可达。
  */
  let overdueCount = 0;
  for (const milestone of milestones) {
    const due = toDateKey(milestone.due_date);
    if (!due) continue;
    if (isMilestoneDone(milestone)) continue;
    const overdueDays = daysBetween(due, today);
    if (Number.isNaN(overdueDays)) continue;
    if (overdueDays <= 0) continue; // 还没到期
    if (overdueDays > graceDays) overdueCount += 1;
  }

  const overdue = overdueCount > 0;
  const noSchedule = delay.due === 0;

  let level: HealthLevel;
  if (overdue || delay.rate > HEALTH_RED_DELAY_THRESHOLD) {
    level = 'red';
  } else if (delay.rate > 0) {
    level = 'yellow';
  } else {
    level = 'green';
  }

  return { level, noSchedule, overdue, delay };
}

/**
 * **任务完成率** = done 任务数 / 总任务数。
 *
 * ⚠️ 分母为 0 ⇒ 记 0。
 */
export function computeTaskCompletion(
  total: number,
  done: number,
): TaskCompletionResult {
  const safeTotal = Math.max(0, total);
  const safeDone = Math.max(0, Math.min(done, safeTotal));
  return {
    done: safeDone,
    total: safeTotal,
    rate: safeTotal === 0 ? 0 : safeDone / safeTotal,
  };
}

/**
 * 取「**最近里程碑**」= 最近的**未完成**里程碑（按 `due_date` 升序）。
 *
 * ⚠️ 没有未完成的 ⇒ 取已完成里 `due_date` 最近的一个；
 * ⚠️ `due_date` 为空的排在最后（未排期 ⇒ 不该当「最近」）；
 * ⚠️ 空集合 ⇒ `null`。
 */
export function pickNearestMilestone<T extends MilestoneLike>(
  milestones: T[],
): T | null {
  if (milestones.length === 0) return null;
  const sorted = [...milestones].sort((a, b) => {
    const keyA = toDateKey(a.due_date);
    const keyB = toDateKey(b.due_date);
    // ⚠️ 未排期的排后面
    if (keyA == null && keyB == null) return 0;
    if (keyA == null) return 1;
    if (keyB == null) return -1;
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  });
  const pending = sorted.find((m) => !isMilestoneDone(m));
  if (pending) return pending;
  return sorted[sorted.length - 1] ?? null;
}

/** 四张 KPI 卡的定义（**口径文案只有这一处** ⇒ #491 复用同一套） */
export interface KpiDefinition {
  /** 卡的标题 */
  title: string;
  /** 卡的**口径说明**（界面上放在卡下方的小字） */
  caliber: string;
}

/**
 * **四张 KPI 卡的口径文案常量**（issue #490）。
 *
 * ⚠️ **不许把这些文案散落到各组件里** ⇒ 改口径时只改这里（#491 也用这一份）。
 */
export const KPI_DEFINITIONS: {
  activeProjects: KpiDefinition;
  taskCompletion: KpiDefinition;
  milestoneAchievement: KpiDefinition;
  redProjects: KpiDefinition;
} = {
  activeProjects: {
    title: '活跃项目数',
    caliber:
      '状态为「规划中 / 进行中」的项目数（暂停不算活跃，副文案另给暂停数）',
  },
  taskCompletion: {
    title: '任务完成率',
    caliber: 'done 任务数 / 全部任务数（全局口径 · 实时取 total，不抽样）',
  },
  milestoneAchievement: {
    title: '里程碑达成率',
    caliber: '已 done 里程碑 / 截止日 ≤ 今天的里程碑（未排期不进分母）',
  },
  redProjects: {
    title: '红灯项目数',
    caliber: '健康度判红的项目数（超期 3 天未完成 或 延期率 > 30%）',
  },
};

/** 三档健康度的中文标签（界面上给用户看的） */
export const HEALTH_LEVEL_LABELS: Record<HealthLevel, string> = {
  red: '红',
  yellow: '黄',
  green: '绿',
};

/**
 * 健康度分档的规则文案（界面上的口径说明 ⇒ 与本文件的实现逐条对应）。
 *
 * ⚠️ **必须把「两个定义不一样」写清楚**（需求人员的补充裁定①）：
 *    「延期率」是**到期就算**（宽限 0 ⇒ 灵敏），红灯的**单个信号**是**超期 3 天**
 *    （PRD §3.2 的 `at_risk`）⇒ ⇒ 「都没超 3 天却判红」是可能的（延期率 > 30%）
 *    ⇒ ⇒ 不说清楚用户会懵。
 */
export const HEALTH_RULE_LINES: string[] = [
  '红：任一里程碑超期 3 天仍未完成（PRD 的 at_risk 判定），或延期率 > 30%',
  '黄：无超期 3 天未完成的里程碑，且 0 < 延期率 ≤ 30%',
  '绿：无超期 3 天未完成的里程碑，且延期率 = 0',
  '延期率 = 到期未完成数 / 已到期里程碑数（到期即计入，未排期不进分母）',
  '两个定义不一样：延期率灵敏（到期就算），红灯的单个信号是超期 3 天 ⇒ 大面积轻微延期也会判红',
  '「今天」按北京时间（Asia/Shanghai）算',
];
