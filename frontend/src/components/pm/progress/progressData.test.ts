import { describe, expect, it, vi } from 'vitest';
import { loadDashboardSnapshot } from '@/components/pm/dashboard/dashboardData';
import { computeHealth } from '@/components/pm/progress/health';
import { loadProjectProgress } from './progressData';

/**
 * **「进度」页签的取数装配单测**（issue #491）。
 *
 * ⭐ **最重要的一条**：**同数据下，#491 的「进度」页签与 #490 的 PM 工作台
 *    算出逐项相等的数**（健康度 / 延期率 / 里程碑达成率）
 *    ⇒ ⇒ 这是「同一套口径」的**证据**（不是靠嘴说）。
 *
 * ⚠️ **vitest 是 browser 模式**（浏览器里没有 `process`）⇒ **必须打桩三个
 *    service 模块**（`project` / `task` / `milestone`）⇒ 否则 `import '@umijs/max'`
 *    直接炸（`ReferenceError: process is not defined`）。
 */
const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(),
  listTasks: vi.fn(),
  listMilestones: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));
vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
}));
vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
}));

/** 时间基准（固定 ⇒ 单测不随日历漂移） */
const TODAY = '2026-03-01';

/** 项目一的任务（2 个 done · 1 个未完成） */
const TASKS_P1 = [
  { id: 1, project_id: 1, status_code: 'done', estimate_hours: 10, actual_hours: 8 },
  { id: 2, project_id: 1, status_code: 'done', estimate_hours: 30, actual_hours: 42 },
  { id: 3, project_id: 1, status_code: 'in_progress', estimate_hours: 100, actual_hours: null },
];

/** 项目一的里程碑（2 个到期 · 1 个未到期 · 1 个未排期） */
const MILESTONES_P1 = [
  { id: 11, project_id: 1, name: 'M1', status_code: 'done', due_date: '2026-01-01' },
  { id: 12, project_id: 1, name: 'M2', status_code: 'in_progress', due_date: '2026-02-01' },
  { id: 13, project_id: 1, name: 'M3', status_code: 'pending', due_date: '2026-12-01' },
  { id: 14, project_id: 1, name: 'M4', status_code: 'pending', due_date: null },
];

/** 项目二的任务与里程碑（**用来验证「不串味」**：它比项目一更红） */
const TASKS_P2 = [
  { id: 4, project_id: 2, status_code: 'pending', estimate_hours: 999, actual_hours: null },
];

const MILESTONES_P2 = [
  {
    id: 21,
    project_id: 2,
    name: 'P2-M1',
    status_code: 'pending',
    due_date: '2025-01-01', // 远远超期 ⇒ 会把项目二判红
  },
];

/** 项目列表（项目一活跃 ⇒ 工作台会算到它；项目二暂停 ⇒ 不进工作台的项目集合） */
const PROJECTS = [
  { id: 1, name: '项目一', code: 'P-001', status_code: 'active' },
  { id: 2, name: '项目二', code: 'P-002', status_code: 'on_hold' },
];

/** 按 `project_id` 过滤的打桩（⚠️ 后端就是按 project_id 过滤的） */
function stubLoaders() {
  mocks.listProjects.mockImplementation(async () => ({
    data: { items: PROJECTS, total: PROJECTS.length, has_next: false },
  }));
  mocks.listTasks.mockImplementation(async (params: { project_id?: number }) => {
    const items =
      params?.project_id == null
        ? [...TASKS_P1, ...TASKS_P2]
        : params.project_id === 1
          ? TASKS_P1
          : TASKS_P2;
    return { data: { items, total: items.length, has_next: false } };
  });
  mocks.listMilestones.mockImplementation(
    async (params: { project_id?: number }) => {
      const items =
        params?.project_id == null
          ? [...MILESTONES_P1, ...MILESTONES_P2]
          : params.project_id === 1
            ? MILESTONES_P1
            : MILESTONES_P2;
      return { data: { items, total: items.length, has_next: false } };
    },
  );
}

describe('取数装配（loadProjectProgress）', () => {
  it('任务完成率 = done 任务数 / 该项目任务总数（**只算本项目**）', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.taskCompletion?.done).toBe(2);
    expect(result.taskCompletion?.total).toBe(3);
    expect(result.taskCompletion?.rate).toBeCloseTo(2 / 3);
  });

  it('估时完成率按已交付任务算（分母只算 done 任务的估时）', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.effortCompletion?.actualHours).toBe(50);
    expect(result.effortCompletion?.estimateHours).toBe(40);
    expect(result.effortCompletion?.usedProjectAverage).toBe(false);
    expect(result.effortCompletion?.rate).toBeCloseTo(1.25);
  });

  it('里程碑达成率 = 已 done 里程碑 / 截止日 ≤ 今天的里程碑（未排期不进分母）', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.milestoneAchievement?.done).toBe(1);
    expect(result.milestoneAchievement?.due).toBe(2);
    expect(result.milestoneAchievement?.rate).toBeCloseTo(0.5);
  });

  it('健康度用共享口径（红灯单信号 = 超期 3 天未完成）', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.health?.level).toBe('red');
    expect(result.health?.delay.rate).toBeCloseTo(0.5);
    expect(result.health?.noSchedule).toBe(false);
  });

  it('**不串味**：取数**带上了 project_id** ⇒ 项目二的里程碑不进项目一的分母', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    // ⚠️ 打桩是**按 project_id 过滤**的 ⇒ 若实现忘了传 project_id
    //    ⇒ 会拿到全局集合（5 个里程碑）⇒ 下面的断言会红 ⇒ 这条用例**有牙**。
    expect(mocks.listMilestones).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 1 }),
    );
    expect(mocks.listTasks).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 1 }),
    );
    expect(result.health?.delay.due).toBe(2);
    expect(result.health?.delay.delayed).toBe(1);
    expect(result.milestoneAchievement?.due).toBe(2);
  });

  it('最近里程碑 = 最近的未完成里程碑', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.nearestMilestone?.name).toBe('M2');
  });

  it('剩余估时 = 未完成任务的估时之和（**当前值，非燃尽**）', async () => {
    stubLoaders();

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.remainingHours).toBe(100);
  });

  it('取数失败 ⇒ 该指标为 null（界面显示「—」）+ 记一条错误，不抛', async () => {
    stubLoaders();
    mocks.listTasks.mockRejectedValue(new Error('boom'));

    const result = await loadProjectProgress(1, { today: TODAY });

    expect(result.taskCompletion).toBeNull();
    expect(result.effortCompletion).toBeNull();
    expect(result.remainingHours).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
    // 里程碑那一路照常出数
    expect(result.health?.level).toBe('red');
  });
});

/**
 * ⭐ **「同一套口径」的证据**：**同样数据**下，
 *    #491 的「进度」页签（`loadProjectProgress`）与
 *    #490 的 PM 工作台（`loadDashboardSnapshot`）**逐项相等**。
 *
 * - **健康度**（三档）相等；
 * - **延期率**相等；
 * - **里程碑达成率**相等（工作台是「活跃项目合计」⇒ 这里只有一个活跃项目有里程碑）。
 *
 * ⚠️ 任务完成率**故意不比**（#490 的裁定 #2：工作台是**全局**口径，
 *    页签是**单项目**口径 ⇒ 两个口径分别写明）。
 */
describe('⭐ 同一套口径：#491 页签与 #490 工作台在同样数据下逐项相等', () => {
  it('健康度 / 延期率 / 里程碑达成率三项全等', async () => {
    stubLoaders();

    const loaders = {
      listProjects: mocks.listProjects,
      listTasks: mocks.listTasks,
      listMilestones: mocks.listMilestones,
    };

    const progress = await loadProjectProgress(1, { today: TODAY, loaders });
    const dashboard = await loadDashboardSnapshot({ today: TODAY, loaders });

    const row = dashboard.rows.find((item) => item.id === 1);

    // ① 健康度三档
    expect(progress.health?.level).toBe(row?.health);
    // ② 延期率
    expect(progress.health?.delay.rate).toBe(row?.delayRate);
    // ③ 里程碑达成率
    expect(progress.milestoneAchievement?.rate).toBe(
      dashboard.kpis.milestoneAchievement?.rate,
    );

    // ④ 再与共享纯函数直接对齐（口径**只有一份实现**）
    const direct = computeHealth(MILESTONES_P1, TODAY);
    expect(progress.health?.level).toBe(direct.level);
    expect(progress.health?.delay.rate).toBe(direct.delay.rate);
  });
});
