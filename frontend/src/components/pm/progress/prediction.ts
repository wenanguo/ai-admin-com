/**
 * **进度预测（ETA）的纯函数**（issue #525 · PRD §7.2 / §7.6）。
 *
 * ## 这一档预测做什么 / 不做什么
 *
 * - ✅ **做**：**基础速率外推**（burn-down 外推的简化档）—— 剩余估时 · 速率 ·
 *   预计完成日 · **全部在前端算**（数据已有 ⇒ 不依赖 AI、不依赖新后端接口）；
 * - ⛔ **不做**：**P50 / P90 区间**（要历史进度快照 ⇒ 后端）· **MAPE 评测**
 *   （要历史数据 ⇒ 后端）⇒ ⇒ 按 PRD §7.6 的降级表，这一档正是
 *   「LLM 不可用 ⇒ 仅 burn-down 外推（无 P50/P90）」那档。
 *
 * ## 口径
 *
 * | 量 | 口径 |
 * | ---- | ---- |
 * | 剩余估时 | 未完成任务的 `estimate_hours` 之和 ⇒ **复用** `health.ts` 的 `computeRemainingEstimateHours` |
 * | 已交付工时 | done 任务的 `actual_hours` 之和 |
 * | 已耗时（天） | 今天 − **最早任务的创建日** + 1（**没有历史快照 ⇒ 只能用任务创建时间当起点**） |
 * | 速率（小时/天） | 已交付工时 / 已耗时 |
 * | 还需天数 | `ceil(剩余估时 / 速率)` |
 * | 预计完成日 | 今天 + 还需天数 |
 *
 * ⚠️ **算不出来就明说「数据不足，暂无法预测」** ⇒ ⛔ **不许瞎给日期**
 *   （无任务 / 没有已完成任务 / 已完成任务没有实际工时 / 缺少创建时间基准 /
 *   已耗时 ≤ 0 ⇒ 任一命中都不可预测）。
 *
 * ## 为什么「已耗时」用「最早任务的创建日」
 *
 * 后端**没有**进度快照表（`module_pm_progress_snapshot` 不存在）⇒ ⇒ 拿不到
 * 「项目真正开始的那天」⇒ ⇒ 只剩一个**诚实的近似**：这个项目里**最早创建的那个任务**
 * 的创建日 ⇒ ⇒ 从那天到今天算已耗时。
 *
 * ⚠️ 这个近似**会在 note 里写明**（它偏乐观：中途才立项的项目，已耗时被低估）。
 *
 * ## 纯函数
 *
 * - **不依赖 React**（任意环境可 import）⇒ 单测不随日历漂移（`today` 由参数传入）；
 * - 口径的**健康度 / 完成率部分一律 import `@/components/pm/progress/health`**
 *   ⇒ ⇒ **不许出现第二份算法**（仓里有静态守卫盯着）。
 */
import {
  computeRemainingEstimateHours,
  computeTaskCompletion,
  currentDateISO,
  daysBetween,
  toDateKey,
  type TaskLike,
} from '@/components/pm/progress/health';

/** 预测结果的形状（**没有值的量一律 `null`** ⇒ 界面显示「—」/「数据不足」）。 */
export interface ProgressPrediction {
  /** 任务总数 */
  taskCount: number;
  /** 已完成（done）任务数 */
  doneCount: number;
  /** 任务完成率（`null` ⇒ 没有任务） */
  taskCompletionRate: number | null;
  /** **剩余估时**（小时）= 未完成任务的估时之和 */
  remainingHours: number;
  /** **已交付工时**（小时）= done 任务的 `actual_hours` 之和 */
  completedHours: number;
  /** 已交付任务的估时之和（小时） */
  completedEstimateHours: number;
  /** 全部任务的估时之和（小时） */
  totalEstimateHours: number;
  /** **已耗时**（天）= 今天 − 最早任务的创建日 + 1（`null` ⇒ 没有创建时间基准） */
  elapsedDays: number | null;
  /** 起点日（最早任务的创建日 · `YYYY-MM-DD`；`null` ⇒ 没有基准） */
  startDate: string | null;
  /** **速率**（小时/天；`null` ⇒ 算不出来） */
  ratePerDay: number | null;
  /** **还需天数**（`null` ⇒ 算不出来） */
  daysRemaining: number | null;
  /** **预计完成日**（`YYYY-MM-DD`；`null` ⇒ **数据不足，不给假日期**） */
  etaDate: string | null;
  /** 时间基准（`YYYY-MM-DD`）—— AI 说明里**允许**引用这个日期 */
  today: string;
  /** **能不能预测**（`false` ⇒ 界面显示「数据不足，暂无法预测」） */
  predictable: boolean;
  /** 不可预测的**原因**（可预测时为 `null`） */
  reason: string | null;
}

/** 计算选项 */
export interface PredictionOptions {
  /** 时间基准（`YYYY-MM-DD`）⇒ 单测可固定 */
  today?: string;
}

/**
 * **日期加天数**（`YYYY-MM-DD` ⇒ `YYYY-MM-DD`）。
 *
 * ⚠️ 用 **UTC** 解析/加天数 ⇒ 不受本地时区与夏令时影响（与 `health.ts` 同口径）。
 */
export function addDaysISO(dateKey: string, days: number): string {
  const base = Date.parse(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(base)) return dateKey;
  const next = new Date(base + days * 86_400_000);
  return next.toISOString().slice(0, 10);
}

/** 求和（`null` / `undefined` / 非数字 ⇒ 记 0 ⇒ 不产生 NaN） */
function sumHours(values: (number | null | undefined)[]): number {
  let total = 0;
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) total += value;
  }
  return total;
}

/**
 * **最早的任务创建日**（`YYYY-MM-DD`；没有 ⇒ `null`）。
 *
 * ⚠️ 只认 `created_time` 的**日期部分**（`toDateKey` ⇒ 认不出来的值当「没有」）。
 */
export function earliestTaskDate(tasks: TaskLike[]): string | null {
  let earliest: string | null = null;
  for (const task of tasks) {
    const key = toDateKey(task.created_time);
    if (!key) continue;
    if (earliest == null || key < earliest) earliest = key;
  }
  return earliest;
}

/**
 * **算进度预测**（issue #525 的核心纯函数）。
 *
 * @param tasks 该项目的**全部**任务（**必须已按 `project_id` 过滤**）
 * @param options 时间基准等
 */
export function computeProgressPrediction(
  tasks: TaskLike[],
  options: PredictionOptions = {},
): ProgressPrediction {
  const today = options.today ?? currentDateISO();

  const doneTasks = tasks.filter((task) => task.status_code === 'done');
  const completion = computeTaskCompletion(tasks.length, doneTasks.length);

  // 剩余估时 ⇒ **复用**共享口径（不许自己再算一遍）
  const remainingHours = computeRemainingEstimateHours(tasks);
  const completedHours = sumHours(doneTasks.map((task) => task.actual_hours));
  const completedEstimateHours = sumHours(
    doneTasks.map((task) => task.estimate_hours),
  );
  const totalEstimateHours = sumHours(tasks.map((task) => task.estimate_hours));

  const startDate = earliestTaskDate(tasks);
  const elapsedDays =
    startDate == null ? null : daysBetween(startDate, today) + 1;

  const base = {
    taskCount: tasks.length,
    doneCount: doneTasks.length,
    taskCompletionRate: tasks.length === 0 ? null : completion.rate,
    remainingHours,
    completedHours,
    completedEstimateHours,
    totalEstimateHours,
    elapsedDays,
    startDate,
    today,
  };

  // ── 情形 ①：一个任务都没有 ⇒ 数据不足 ─────────────────────────────
  if (tasks.length === 0) {
    return {
      ...base,
      ratePerDay: null,
      daysRemaining: null,
      etaDate: null,
      predictable: false,
      reason: '项目还没有任务',
    };
  }

  // ── 情形 ②：全部做完 ⇒ 预计完成日 = 今天（不需要速率） ─────────────
  if (remainingHours === 0) {
    return {
      ...base,
      ratePerDay:
        completedHours > 0 && elapsedDays && elapsedDays > 0
          ? completedHours / elapsedDays
          : null,
      daysRemaining: 0,
      etaDate: today,
      predictable: true,
      reason: null,
    };
  }

  // ── 情形 ③：没有已完成的任务 ⇒ 算不出速率 ───────────────────────
  if (doneTasks.length === 0) {
    return {
      ...base,
      ratePerDay: null,
      daysRemaining: null,
      etaDate: null,
      predictable: false,
      reason: '还没有已完成的任务，算不出速率',
    };
  }

  // ── 情形 ④：已完成的任务没有记录实际工时 ⇒ 算不出速率 ─────────────
  if (completedHours <= 0) {
    return {
      ...base,
      ratePerDay: null,
      daysRemaining: null,
      etaDate: null,
      predictable: false,
      reason: '已完成任务没有记录实际工时，算不出速率',
    };
  }

  // ── 情形 ⑤：缺少「已耗时」基准（没有任务创建时间） ⇒ 数据不足 ──────
  if (elapsedDays == null) {
    return {
      ...base,
      ratePerDay: null,
      daysRemaining: null,
      etaDate: null,
      predictable: false,
      reason: '缺少任务创建时间，无法确定已耗时',
    };
  }

  // ── 情形 ⑥：已耗时 ≤ 0（创建时间在未来 / 非法） ⇒ 数据不足 ────────
  if (elapsedDays <= 0) {
    return {
      ...base,
      ratePerDay: null,
      daysRemaining: null,
      etaDate: null,
      predictable: false,
      reason: '已耗时基准无效',
    };
  }

  // ── 情形 ⑦：算得出来 ⇒ 给出速率 / 还需天数 / 预计完成日 ───────────
  const ratePerDay = completedHours / elapsedDays;
  // ⚠️ 减一个极小量 ⇒ 避免浮点误差把「刚好 58.0 天」进成 59 天
  const daysRemaining = Math.ceil(remainingHours / ratePerDay - 1e-9);
  return {
    ...base,
    ratePerDay,
    daysRemaining,
    etaDate: addDaysISO(today, daysRemaining),
    predictable: true,
    reason: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 数字校验（AI 不许编数字）                                                    */
/* -------------------------------------------------------------------------- */

/** 把一个数**归一到两位小数**（用来比较「1.7」与「1.70」）。 */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 一个数字的**可接受写法**（原值 + 一位小数 + 四舍五入）。 */
function variants(value: number): number[] {
  if (!Number.isFinite(value)) return [];
  return [
    round2(value),
    round2(Number(value.toFixed(1))),
    round2(Math.round(value)),
  ];
}

/**
 * **前端算出来的数字白名单**（AI 的说明里只许出现这些数字）。
 *
 * ⚠️ 白名单**只由前端算出的量生成** ⇒ ⇒ AI 只要编一个数字（哪怕看起来合理）
 *   就不在白名单里 ⇒ ⇒ 被拦下 ⇒ 降级为「AI 说明暂不可用」。
 */
export function collectAllowedNumbers(prediction: ProgressPrediction): Set<number> {
  const allowed = new Set<number>();

  const push = (value: number | null | undefined) => {
    if (value == null || !Number.isFinite(value)) return;
    for (const variant of variants(value)) allowed.add(variant);
  };

  // 工时 / 天数 / 计数（**原值** ⇒ AI 写「100」或「100.0」都算数）
  push(prediction.remainingHours);
  push(prediction.completedHours);
  push(prediction.completedEstimateHours);
  push(prediction.totalEstimateHours);
  push(prediction.daysRemaining);
  push(prediction.elapsedDays);
  push(prediction.taskCount);
  push(prediction.doneCount);

  // 速率（小时/天）
  push(prediction.ratePerDay);

  // 完成率（**比率与百分数两种写法**都算数 ⇒ 「66.7%」「0.67」都许）
  // ⚠️ 比率**不许**四舍五入成整数（否则「1」会进白名单 ⇒ AI 写「1.」也放行）
  if (prediction.taskCompletionRate != null) {
    const ratio = prediction.taskCompletionRate;
    if (Number.isFinite(ratio)) {
      allowed.add(round2(ratio));
      allowed.add(round2(Number(ratio.toFixed(1))));
    }
    push(ratio * 100);
  }

  // 预计完成日 / 今天的日期三段（年 / 月 / 日）
  // ⇒ AI 可以写「2026-04-28」或「4 月 28 日」
  for (const date of [prediction.etaDate]) {
    if (!date) continue;
    const [year, month, day] = date.split('-');
    push(Number(year));
    push(Number(month));
    push(Number(day));
  }
  return allowed;
}

/** 日期形状（`2026-04-28` / `2026/4/28` / `2026年4月28日`） */
const DATE_PATTERN =
  /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/g;

/**
 * **抽出文字里的日期**（归一成 `YYYY-MM-DD`）。
 *
 * ⚠️ AI 只许写**前端给过的日期**（预计完成日 / 今天）⇒ ⇒ 别的日期一律不可靠。
 */
export function extractDates(text: string): string[] {
  const out: string[] = [];
  const pattern = new RegExp(DATE_PATTERN.source, 'g');
  let match = pattern.exec(text);
  while (match) {
    const [, year, month, day] = match;
    out.push(
      `${year}-${String(Number(month)).padStart(2, '0')}-${String(
        Number(day),
      ).padStart(2, '0')}`,
    );
    match = pattern.exec(text);
  }
  return out;
}

/**
 * **从一段文字里抽出所有数字**（**先摘掉日期** ⇒ 日期由白名单另行管）。
 *
 * @returns 数字列表（`12.5` 这种带小数的也认）。
 */
export function extractNumbers(text: string): number[] {
  const withoutDates = text.replace(new RegExp(DATE_PATTERN.source, 'g'), ' ');
  const matches = withoutDates.match(/\d+(?:\.\d+)?/g);
  if (!matches) return [];
  const out: number[] = [];
  for (const raw of matches) {
    const value = Number(raw);
    if (Number.isFinite(value)) out.push(value);
  }
  return out;
}

/** 数字校验的结果 */
export interface NarrativeNumberCheck {
  /** 是不是可靠（没有越界数字 / 没有越界日期） */
  reliable: boolean;
  /** 越界的数字（去重后的） */
  unexpected: number[];
}

/**
 * **校验 AI 说明里的数字**（issue #525 的核心纪律）。
 *
 * ⇒ **AI 返回文本里出现的每一个数字，都必须在前端算出来的白名单里**
 * ⇒ ⇒ 编数字 ⇒ `reliable = false` ⇒ 上层降级为「AI 说明暂不可用」。
 *
 * ⚠️ **日期也查**：AI 只许写**前端给过的日期**（预计完成日 / 今天）
 *   ⇒ ⇒ 编一个别的日期（比如把 ETA 提前一周）⇒ 也算越界。
 *
 * @param text AI 返回的文本
 * @param prediction 前端算出来的预测（数字的唯一出处）
 */
export function validateNarrativeNumbers(
  text: string,
  prediction: ProgressPrediction,
): NarrativeNumberCheck {
  const allowed = collectAllowedNumbers(prediction);
  const unexpected: number[] = [];

  const report = (value: number) => {
    if (!unexpected.some((item) => round2(item) === round2(value))) {
      unexpected.push(value);
    }
  };

  for (const value of extractNumbers(text)) {
    if (allowed.has(round2(value))) continue;
    report(value);
  }

  // ① 日期：只许「预计完成日」与「今天」
  const allowedDates = new Set<string>();
  if (prediction.etaDate) allowedDates.add(prediction.etaDate);
  if (prediction.today) allowedDates.add(prediction.today);
  for (const date of extractDates(text)) {
    if (allowedDates.has(date)) continue;
    // ⇒ 把越界日期的三段报出来（年 / 月 / 日）⇒ 便于测试与排查
    const [year, month, day] = date.split('-');
    for (const part of [Number(year), Number(month), Number(day)]) {
      if (allowed.has(round2(part))) continue;
      report(part);
    }
  }

  return { reliable: unexpected.length === 0, unexpected };
}
