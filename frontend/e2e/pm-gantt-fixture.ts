import type { Locator, Page } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, setupModulePage } from './helpers';

/**
 * **任务甘特页的共用夹具**（`/pm/task?view=gantt`）。
 *
 * ⚠️ 为什么单独抽一个文件：`pm-task-gantt.spec.ts` 与
 *    `pm-task-gantt-lightbox.spec.ts`（issue #422）都要「装好一页甘特 +
 *    定位条形 + 真拖拽」⇒ 复制一份 ⇒ 两边迟早走偏 ⇒ 共用这一份。
 *
 * 菜单树：PM 模块挂在「/pm」目录下（helpers.buildCurrentUserResponse 的
 * MenuParent 参数），甘特菜单的相对 route_path 'task/gantt' 会被拼到 /pm 下，
 * 必须与前端路由表对齐。
 */

/** 甘特现在是**同一个页面**的一种视图（`?view=gantt`） */
export const GANTT_PAGE_PATH = '/pm/task?view=gantt';
export const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
export const TASK_UPDATE_URL = `**/api/v1${PM_TASK_PREFIX}/update/**`;
export const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
export const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
/** 字典选项接口（状态/优先级的显示文案） */
export const DICT_DATA_URL = '**/api/v1/system/dict/data/info/**';
/** 列表页「负责人」的远程搜索用（不拦的话会打到真实后端并 401） */
export const USER_LIST_URL = '**/api/v1/system/user/list**';

/**
 * PM 菜单树里的甘特菜单（type=2）+ 一个按钮权限节点（type=3）。
 *
 * 甘特是「读 + 改期」的面：列表要 `…:query`，拖拽改期要 `…:update`。
 * type=3 节点授予权限但不出现在侧边栏。
 */
export const ganttMenu = {
  title: '任务甘特',
  routePath: 'task/gantt',
  permission: 'module_pm_project:pm_task:query',
  buttons: [
    {
      title: '编辑任务',
      permission: 'module_pm_project:pm_task:update',
    },
  ],
};

/** 字典选项的信封（label 给人看，value 是线上码） */
export function dictDataResponse(
  items: { dict_label: string; dict_value: string; list_class: string }[],
) {
  return {
    code: 0,
    msg: '查询成功',
    data: items,
    status_code: 200,
    success: true,
  };
}

/** 任务状态字典（后端种子 SQL 的七态） */
export const taskStatusDictResponse = dictDataResponse([
  { dict_label: '待规划', dict_value: 'backlog', list_class: 'default' },
  { dict_label: '待办', dict_value: 'todo', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '阻塞', dict_value: 'blocked', list_class: 'warning' },
  { dict_label: '评审', dict_value: 'review', list_class: 'primary' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
  { dict_label: '已取消', dict_value: 'cancelled', list_class: 'danger' },
]);

/** 优先级字典（issue #663：甘特那两列要显示中文，不是 P1 / P0 线上码） */
export const priorityDictResponse = dictDataResponse([
  { dict_label: '紧急', dict_value: 'P0', list_class: 'danger' },
  { dict_label: '高', dict_value: 'P1', list_class: 'warning' },
  { dict_label: '中', dict_value: 'P2', list_class: 'info' },
  { dict_label: '低', dict_value: 'P3', list_class: 'default' },
]);

/** 一条任务的数据（形状对齐后端的 TaskOut） */
export function taskRow(row: {
  id: number;
  title: string;
  status_code: string;
  priority_code?: string;
  start_date?: string | null;
  due_date?: string | null;
}): Record<string, unknown> {
  return {
    id: row.id,
    project_id: 1,
    milestone_id: 11,
    parent_id: null,
    title: row.title,
    description: '需求评审通过后交付',
    type_code: 'feature',
    status_code: row.status_code,
    priority_code: row.priority_code ?? 'P1',
    estimate_hours: 8,
    actual_hours: null,
    assignee_id: 1,
    reporter_id: 2,
    reviewers: null,
    labels: null,
    start_date: row.start_date ?? null,
    due_date: row.due_date ?? null,
    actual_start_date: null,
    actual_end_date: null,
    sort_order: 0,
    created_via_code: 'manual',
    blocked_reason: null,
    assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
    reporter_by: { id: 2, name: '李四', username: 'lisi' },
    created_time: '2026-11-01 09:00:00',
    updated_time: '2026-11-04 09:00:00',
  };
}

/** 三条**带日期**的任务（都能画进甘特） */
export const datedTasks = [
  taskRow({
    id: 31,
    title: '梳理需求清单',
    status_code: 'backlog',
    start_date: '2026-11-02',
    due_date: '2026-11-06',
  }),
  taskRow({
    id: 32,
    title: '搭建脚手架',
    status_code: 'in_progress',
    start_date: '2026-11-05',
    due_date: '2026-11-16',
  }),
  taskRow({
    id: 33,
    title: '输出需求规格说明书',
    status_code: 'todo',
    priority_code: 'P0',
    start_date: '2026-11-10',
    due_date: '2026-11-20',
  }),
];

/** 分页信封 */
export function listEnvelope(
  items: Record<string, unknown>[],
  total: number,
) {
  return {
    code: 0,
    msg: '查询成功',
    data: {
      items,
      total,
      page_no: 1,
      page_size: 100,
      has_next: total > items.length,
    },
    status_code: 200,
    success: true,
  };
}

/** 默认的任务列表响应：三条带日期的任务，总数就是 3 */
export const defaultTaskList = listEnvelope(datedTasks, datedTasks.length);

/** 项目/里程碑的侧载列表（甘特页的分组行名字与项目筛选都要它） */
const projectList = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [{ id: 1, name: 'AIPM 核心项目' }],
    total: 1,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

const milestoneList = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [{ id: 11, name: 'M1 需求' }],
    total: 1,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/**
 * 装好受控页面：登录态 + PM 菜单树 + 任务/项目/里程碑列表 + 字典。
 *
 * @param canUpdate 是否授予 `…:update` 权限（没有它条形不可拖拽）
 * @param taskList 任务列表的响应（默认三条带日期的任务）
 * @param ready 「页面真的可用」的内容信号；默认等甘特容器。
 *   ⚠️ 空数据那页**没有**甘特容器 ⇒ 那里要传空状态的定位器。
 */
export async function setupGanttPage(
  page: Page,
  options?: {
    canUpdate?: boolean;
    canDelete?: boolean;
    taskList?: ReturnType<typeof listEnvelope>;
    ready?: Locator;
    /**
     * **字典响应延迟多少毫秒**（issue #663）。
     *
     * ⇒ 用来造「字典后到」那个场景：**甘特先挂载**（init 时字典还是空的）
     * ⇒ 字典后到 ⇒ 旧实现那两列会**永远是线上码**。
     */
    dictDelayMs?: number;
  },
): Promise<void> {
  const canUpdate = options?.canUpdate ?? true;
  const buttons = canUpdate ? [...ganttMenu.buttons] : [];
  if (options?.canDelete) {
    buttons.push({
      title: '删除任务',
      permission: 'module_pm_project:pm_task:delete',
    });
  }

  await setupModulePage(page, {
    menus: [{ ...ganttMenu, buttons }],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: TASK_LIST_URL,
    listBody: options?.taskList ?? defaultTaskList,
  });

  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectList),
    }),
  );
  await page.route(MILESTONE_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(milestoneList),
    }),
  );
  const dictDelayMs = options?.dictDelayMs ?? 0;
  /** 字典响应（可延迟：造「字典后到」那个场景） */
  const delayDict = async () => {
    if (dictDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, dictDelayMs));
    }
  };
  await page.route(DICT_DATA_URL, async (route) => {
    await delayDict();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskStatusDictResponse),
    });
  });
  /*
    ⚠️ **优先级字典要单独给一份**（issue #663）：
      上面那条是**状态**字典 ⇒ 优先级线上码（P0/P1/…）查不到
      ⇒ 甘特的优先级列会**回退显示线上码**（那正是旧行为）。
    ⇒ 这里给一条**更具体**的路由（后注册的先匹配 ⇒ 优先于上面那条通配）。
  */
  await page.route(
    '**/api/v1/system/dict/data/info/module_pm_priority**',
    async (route) => {
      await delayDict();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(priorityDictResponse),
      });
    },
  );
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: { items: [], total: 0, page_no: 1, page_size: 100 },
        status_code: 200,
        success: true,
      }),
    }),
  );
  await gotoModulePage(
    page,
    GANTT_PAGE_PATH,
    options?.ready ?? page.locator('.gantt_container'),
  );
}

/** 甘特上的某条任务条（叶子行，不是分组汇总条） */
export function ganttBar(page: Page, taskId: number): Locator {
  return page.locator(`.gantt_task_line[data-task-id="t-${taskId}"]`);
}

/**
 * 取一条任务条的位置（等图表先稳定下来）。
 *
 * ⚠️ dhtmlx 首次布局后还会再算一次左表格的宽度 ⇒ 条形会挪一两像素 ⇒
 * 这时 `boundingBox()` 可能拿不到（元素正在动）⇒ 等它稳定。
 */
export async function barBox(
  page: Page,
  taskId: number,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const bar = ganttBar(page, taskId);
  await bar.waitFor({ state: 'visible' });
  let box = await bar.boundingBox();
  for (let attempt = 0; attempt < 30 && !box; attempt += 1) {
    await page.waitForTimeout(100);
    box = await bar.boundingBox();
  }
  if (!box) throw new Error('拿不到任务条的位置');
  return box;
}

/**
 * **真的用鼠标**拖一条任务条（规格 §6.5：拖拽写回的是整对象 PUT）。
 *
 * ⚠️ 不能用接口层模拟：dhtmlx 的拖拽是靠 mousedown/mousemove/mouseup
 * 做的，只有真拖才会触发 `onBeforeTaskDrag` / `onAfterTaskDrag`
 * ⇒ 写回链路（整对象 PUT + 失败回滚）才会被真正走到。
 */
export async function dragTaskBar(
  page: Page,
  taskId: number,
  deltaX: number,
): Promise<void> {
  const box = await barBox(page, taskId);
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // 分几步移：dhtmlx 的拖拽按 mousemove 的位移累积
  await page.mouse.move(startX + deltaX, startY, { steps: 12 });
  await page.mouse.up();
}

/**
 * **按下 → 抖一下 → 松手**（人手最自然的点击姿势，issue #422）。
 *
 * ⚠️ 只抖 3px ⇒ 位移在**一个格子以内** ⇒ 条形的日期没变 ⇒
 *    这一下**不该**有任何写回（一次「查看」不该变成改数据）。
 *
 * ⚠️ **中间按住 120ms**：dhtmlx 的拖拽起手条件是
 *    「按住超过 50ms **或** 移动超过 20px」⇒ 人手点击时按住的时长
 *    本来就超过 50ms ⇒ 不按住就测不到那条分支。
 */
export async function jitterClickTaskBar(
  page: Page,
  taskId: number,
  deltaX = 3,
): Promise<void> {
  const box = await barBox(page, taskId);
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.move(startX + deltaX, startY, { steps: 3 });
  await page.mouse.up();
}

/** 写操作成功后的信封（提示文案由请求层统一弹，这里只让 promise 落地） */
export const okResponse = {
  code: 0,
  msg: '操作成功',
  data: null,
  status_code: 200,
  success: true,
};
