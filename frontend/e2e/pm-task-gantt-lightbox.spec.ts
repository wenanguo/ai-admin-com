import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { PM_TASK_PREFIX } from '../src/services/api/pm/paths';
import {
  barBox,
  datedTasks,
  dragTaskBar,
  ganttBar,
  jitterClickTaskBar,
  okResponse,
  setupGanttPage,
  TASK_UPDATE_URL,
} from './pm-gantt-fixture';

/**
 * **甘特视图不许弹 dhtmlx 自带的「任务编辑器」**（issue #422）。
 *
 * ## 背景
 *
 * dhtmlx 社区版的默认 config 里有三个开关：
 * `lightbox`（自带编辑器的区段）/ `drag_lightbox` / `details_on_dblclick`
 * ⇒ 我们从没设过 ⇒ **双击会弹出带「保存 / 取消 / 删除」的编辑框**
 * （实测复现路径：**双击左表格里的任务名**）。
 *
 * 另有一条更要紧的：**按下 → 抖 3px → 松手**（人手最自然的点击姿势）
 * 会被 dhtmlx 判成「拖拽」（它的起手条件是「按住超过 50ms **或** 移动超过 20px」）
 * ⇒ **触发写回**（整对象 PUT）⇒ 一次本该是「查看」的点击变成了改数据。
 *
 * ## 钉死的几条
 *
 * 1. **单击条形** ⇒ 只有我们的 `TaskDetailDrawer`，页面上**没有** `.gantt_cal_light`；
 * 2. **双击条形** ⇒ **也没有** `.gantt_cal_light`；
 * 3. **双击左表格里的任务名** ⇒ **也没有**（这才是实测复现路径）；
 * 4. **抖动点击** ⇒ `PUT …/pm_task/update/**` **计数 = 0**，条形**一动不动**，
 *    也没有 `.gantt_cal_light`；
 * 5. **真拖拽（挪 ≥ 一个格子）** ⇒ 仍然正常写回（整对象 PUT）+ 条形停在新位置
 *    —— **这条不许退化**。
 *
 * ⚠️ 验收必须在**有 `…:update` 权限**的账号下做
 *    （dhtmlx 自带编辑器的弹出条件之一是 `!isReadonly(task)`）
 *    ⇒ 夹具默认就带「编辑任务」权限（`module_pm_project:pm_task:update`）。
 */

/** 记下甘特页上的写回请求（PUT /pm_project/pm_task/update/**） */
function trackUpdateRequests(page: Page) {
  const requests: { method: string; url: string; body: unknown }[] = [];
  page.route(TASK_UPDATE_URL, (route) => {
    const request = route.request();
    requests.push({
      method: request.method(),
      url: request.url(),
      body: request.postDataJSON(),
    });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(okResponse),
    });
  });
  return requests;
}

/** dhtmlx 自带的「任务编辑器」（我们要它永远不出现） */
function dhtmlxLightbox(page: Page) {
  return page.locator('.gantt_cal_light');
}

/**
 * 断言「dhtmlx 自带编辑器没有出现」。
 *
 * ⚠️ **为什么先等一下**：`toHaveCount(0)` 在计数为 0 时**立刻**通过
 *    ⇒ 弹窗是**异步**冒出来的话，这条断言就是空的
 *    ⇒ 先等它有机会冒出来，再断言它没有。
 */
async function expectNoDhtmlxLightbox(page: Page): Promise<void> {
  await page.waitForTimeout(600);
  await expect(dhtmlxLightbox(page)).toHaveCount(0);
  // 「保存 / 取消 / 删除」那套按钮也不许在
  await expect(page.locator('.gantt_btn_set')).toHaveCount(0);
}

test.describe('甘特不许弹 dhtmlx 自带编辑器（issue #422）', () => {
  test('单击任务条形 ⇒ 只有我们的详情抽屉,没有 .gantt_cal_light', async ({
    page,
  }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page);

    await ganttBar(page, 31).click();

    // 我们的抽屉照常打开（issue #375 的行为不许退化）
    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('梳理需求清单');

    // ⚠️ dhtmlx 自带的编辑器**不许**出现
    await expectNoDhtmlxLightbox(page);

    // 单击只是「查看」⇒ 不许有任何写回
    await page.waitForTimeout(600);
    expect(updates).toHaveLength(0);
  });

  test('双击任务条形 ⇒ 也不出现 .gantt_cal_light', async ({ page }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page);

    await ganttBar(page, 31).dblclick();

    // 双击可能开我们的抽屉（两次单击）⇒ 不管它，
    // **只**要求 dhtmlx 自带的编辑器不许出现
    await expectNoDhtmlxLightbox(page);

    // 双击同样只是「查看」⇒ 不许有写回
    expect(updates).toHaveLength(0);
  });

  /**
   * **双击左表格里的任务名** —— 这才是 dhtmlx 自带编辑器的实测复现路径。
   *
   * ⚠️ 条形的双击会被我们的抽屉挡住（第一次单击就把抽屉开出来了）
   *    ⇒ 真正能打到 dhtmlx 的是**左表格**的双击 ⇒ 必须单独钉。
   */
  test('双击左表格里的任务名 ⇒ 也不出现 .gantt_cal_light', async ({
    page,
  }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page);

    await page
      .locator('.gantt_row')
      .filter({ hasText: '梳理需求清单' })
      .first()
      .dblclick();

    await expectNoDhtmlxLightbox(page);
    expect(updates).toHaveLength(0);
  });

  test('点击带轻微抖动（按下 → 移 3px → 松手）⇒ 零写回,条形不动,也没有 .gantt_cal_light', async ({
    page,
  }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page);

    const bar = ganttBar(page, 31);
    const before = await barBox(page, 31);

    await jitterClickTaskBar(page, 31, 3);

    // ⚠️ 抖动也只是一个「查看」⇒ **一次写回都不许有**
    await page.waitForTimeout(800);
    expect(updates).toHaveLength(0);

    // 条形**一动不动**（dhtmlx 原本会按天取整挪一天 ⇒ 改数据）
    await expect
      .poll(async () => (await bar.boundingBox())?.x ?? 0)
      .toBeCloseTo(before.x, 0);

    // 这一下仍然算「点」⇒ 我们的只读抽屉照常打开
    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('梳理需求清单');

    // 也不许弹自带编辑器
    await expectNoDhtmlxLightbox(page);
  });

  test('真拖拽改期 ⇒ 仍然正常写回（整对象 PUT）+ 条形停在新位置', async ({    page,
  }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page);

    const bar = ganttBar(page, 32);
    const before = await barBox(page, 32);

    await dragTaskBar(page, 32, 80);

    // 写回照旧发生（整对象 PUT）
    await expect.poll(() => updates.length).toBe(1);
    expect(updates[0].method).toBe('PUT');
    expect(updates[0].url).toContain(`${PM_TASK_PREFIX}/update/32`);

    const body = updates[0].body as Record<string, unknown>;
    expect(body.start_date).not.toBe(datedTasks[1].start_date);
    expect(body.due_date).not.toBe(datedTasks[1].due_date);

    // 条形停在新位置（不是弹回原位）
    await expect
      .poll(async () => (await bar.boundingBox())?.x ?? 0)
      .not.toBeCloseTo(before.x, 0);

    // 拖拽也不许弹自带编辑器
    await expectNoDhtmlxLightbox(page);
  });

  /**
   * **`readonly` 与「我们的抽屉权限」两条路径互不影响**（issue #422 的范围要求）。
   *
   * - 没有 `…:update` ⇒ dhtmlx 的 `config.readonly` ⇒ 条形**不可拖**；
   * - 有 `…:query` ⇒ 单击条形**照常**开我们的只读抽屉；
   * - 两条路径各管各的 ⇒ 只读角色也**看不到** dhtmlx 自带的编辑器。
   */
  test('只读角色（没有 update 权限）⇒ 单击仍开只读抽屉,也没有自带编辑器', async ({
    page,
  }) => {
    const updates = trackUpdateRequests(page);
    await setupGanttPage(page, { canUpdate: false });

    await ganttBar(page, 31).click();

    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('梳理需求清单');

    await expectNoDhtmlxLightbox(page);
    expect(updates).toHaveLength(0);
  });
});
