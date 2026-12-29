import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { PM_TASK_PREFIX } from '../src/services/api/pm/paths';
import { businessErrorBody, mainContent } from './helpers';
import {
  barBox,
  datedTasks,
  dragTaskBar,
  ganttBar,
  listEnvelope,
  okResponse,
  setupGanttPage,
  TASK_UPDATE_URL,
  taskRow,
} from './pm-gantt-fixture';


/**
 * 任务甘特页(/pm/task/gantt)的前端闭环,接口全部拦截。
 *
 * 覆盖这些事(brief 逐条 + 复审的回归点):
 * - 渲染出甘特容器 `.gantt_container`,行数 = 任务条数 + 分组行数;
 * - **被截断**时提示说清「共 N 条,已显示前 M 条」(分页口径),
 *   且 M 只算**真正画进甘特**的任务(不含缺日期被排除的);
 * - **缺计划起止日期**的任务给出提示(不静默丢),并列出被排除的标题;
 * - 列表页工具栏的「甘特」按钮能进甘特页;
 * - 没有 `…:update` 权限时条形不可拖拽;**有**权限时有拖拽手柄(正向对照);
 * - 没有可排期任务时「今天」「适应」是禁用的;
 * - 时间轴被挤窄时给出提示(窄视口有、宽视口没有 —— 与 AI 面板状态无关)。
 *
 * 菜单树:PM 模块挂在「/pm」目录下(helpers.buildCurrentUserResponse 的
 * MenuParent 参数),甘特菜单的相对 route_path 'task/gantt' 会被拼到 /pm 下,
 * 必须与前端路由表对齐。
 */


test.describe('任务甘特页', () => {
  test('渲染出甘特容器,行数 = 任务条数 + 分组行数', async ({ page }) => {
    await setupGanttPage(page);

    await expect(page.locator('.gantt_container')).toBeVisible();

    // 三条任务 + 一个项目分组行 + 一个里程碑分组行 = 五行
    await expect(page.locator('.gantt_row')).toHaveCount(5);

    // 任务标题在行里(分组行用项目/里程碑名)
    const text = await page.locator('.gantt_row').allInnerTexts();
    expect(text.join('|')).toContain('梳理需求清单');
    expect(text.join('|')).toContain('AIPM 核心项目');
    expect(text.join('|')).toContain('M1 需求');
  });

  /**
   * ⭐ issue #663：状态/优先级两列要显示**中文**（不是 `todo` / `P1` 这类线上码）。
   *
   * 旧实现的根因：列模板是在 dhtmlx **init 时**建的（模板闭包把当时的
   * labels 固化了 ⇒ 当时字典还没回来）⇒ 字典后到后那两列**永远**是线上码。
   *
   * ⚠️ 夹具里那条字典拦截返回的是**状态**字典 ⇒ 优先级要单独拦一条。
   */
  test('状态/优先级两列显示中文（不是线上码）', async ({ page }) => {
    // ⚠️ **字典延迟 1.5s** ⇒ 甘特**先挂载**（init 时字典还是空的）
    //    ⇒ 这就是旧实现坏掉的那个场景（字典后到 ⇒ 模板闭包固化 ⇒ 永远线上码）
    await setupGanttPage(page, { dictDelayMs: 5000 });

    await expect(page.locator('.gantt_container')).toBeVisible();

    /*
      ⛔ **dhtmlx 的单元格没有列名 class**（实测：只有 `gantt_cell` 与
      `gantt_cell_tree`）⇒ ⇒ 按**列位置**取：第 3 格 = 状态 · 第 4 格 = 优先级
      （顺序：标题 · 负责人 · 状态 · 优先级 · 起止 · 操作）。
    */
    const readColumns = async () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('.gantt_row')).map((row) => {
          const cells = Array.from(row.querySelectorAll('.gantt_cell'));
          return {
            status: (cells[2]?.textContent ?? '').trim(),
            priority: (cells[3]?.textContent ?? '').trim(),
          };
        }),
      );

    // 状态列：中文（待规划 / 进行中 / 待办）
    await expect
      .poll(async () => (await readColumns()).map((r) => r.status).join('|'))
      .toContain('待规划');
    const statuses = (await readColumns()).map((r) => r.status);
    expect(statuses.join('|'), '状态列该有中文').toContain('进行中');
    expect(statuses.join('|'), '状态列不该出现线上码 in_progress').not.toContain(
      'in_progress',
    );
    expect(statuses.join('|'), '状态列不该出现线上码 todo').not.toContain('todo');
    expect(statuses.join('|'), '状态列不该出现线上码 backlog').not.toContain(
      'backlog',
    );

    // 优先级列：中文（紧急 / 高）
    await expect
      .poll(async () => (await readColumns()).map((r) => r.priority).join('|'))
      .toContain('高');
    const priorities = (await readColumns()).map((r) => r.priority);
    expect(priorities.join('|'), '优先级列该有中文').toContain('紧急');
    expect(priorities.join('|'), '优先级列不该出现线上码 P1').not.toContain(
      'P1',
    );
    expect(priorities.join('|'), '优先级列不该出现线上码 P0').not.toContain(
      'P0',
    );
  });

  test('被截断时提示说清「共 N 条,已显示前 M 条」', async ({ page }) => {
    // 后端一共 250 个任务,本页只拉回 3 条 ⇒ 只看到了一部分
    await setupGanttPage(page, {
      taskList: listEnvelope(datedTasks, 250),
    });

    // ⚠️ 计数只算**主内容区**里的
    // (窄时间轴的提示是 warning 级的,这里只数 info 级的这两条)
    const alert = mainContent(page).locator('.ant-alert-info');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText('共 250 条');
    await expect(alert).toContainText('已显示前 3 条');
  });

  /**
   * 截断提示里的数字**只算真正画进甘特的任务**。
   *
   * ⚠️ 这条是「两条提示不许互相矛盾」的回归测试:
   *   取回 4 条(3 条有日期 + 1 条缺日期)、后端总数 5 ⇒
   *   - 截断提示说「已显示前 3 条」(真的画了 3 条条形);
   *   - 排除提示说「1 个任务没有计划起止日期,未显示」(取到了但没画)。
   *   以前截断提示把 excludedCount 也加进去 ⇒ 说「已显示前 4 条」,
   *   而实际只画了 3 条 ⇒ 与另一条提示自相矛盾。
   */
  test('截断提示的数字只算画进甘特的任务(不含缺日期被排除的)', async ({
    page,
  }) => {
    const noDate = taskRow({
      id: 34,
      title: '还没排期的任务',
      status_code: 'backlog',
      start_date: null,
      due_date: null,
    });

    await setupGanttPage(page, {
      taskList: listEnvelope([...datedTasks, noDate], 5),
    });

    const alerts = mainContent(page).locator('.ant-alert-info');
    // ⚠️ **只剩一条 Alert**（分页截断那条）—— 未排期那条已降级成一行灰字（issue #66）
    await expect(alerts).toHaveCount(1);

    // 截断提示:M = 真正画出来的条数(3),**不是**取回的条数(4)
    const truncated = alerts.filter({ hasText: '共 5 条' });
    await expect(truncated).toHaveCount(1);
    await expect(truncated).toContainText('已显示前 3 条');
    await expect(truncated).not.toContainText('已显示前 4 条');

    // 未排期那条：**一行灰字**（不再是 Alert），数字仍然是取到了但没显示的条数
    const hint = mainContent(page).locator('[data-role="gantt-unscheduled-hint"]');
    await expect(hint).toHaveCount(1);
    await expect(hint).toContainText('1 个任务未排期');

    // 真的只画了 3 条任务条(3 任务 + 2 分组 = 5 行)
    await expect(page.locator('.gantt_row')).toHaveCount(5);
  });

  test('缺计划起止日期的任务给出提示(不静默丢)', async ({ page }) => {
    // 第四条任务没有计划起止日期 ⇒ 画不出条形,但必须告诉用户
    const noDate = taskRow({
      id: 34,
      title: '还没排期的任务',
      status_code: 'backlog',
      start_date: null,
      due_date: null,
    });

    await setupGanttPage(page, {
      taskList: listEnvelope([...datedTasks, noDate], 4),
    });

    // ⚠️ **不再是占一整行的 Alert**（issue #66）⇒ 主内容区里没有 info 级 Alert
    await expect(mainContent(page).locator('.ant-alert-info')).toHaveCount(0);

    // 而是一行灰字（在工具栏行里）
    const hint = mainContent(page).locator('[data-role="gantt-unscheduled-hint"]');
    await expect(hint).toHaveCount(1);
    await expect(hint).toContainText('1 个任务未排期');

    // 点开 ⇒ 能看到**是哪些任务**
    await hint.click();
    const list = page.locator('[data-role="gantt-unscheduled-list"]');
    await expect(list).toBeVisible();
    await expect(list).toContainText('还没排期的任务');

    // 它确实没进甘特(行数还是 5)
    await expect(page.locator('.gantt_row')).toHaveCount(5);
  });

  test('工具栏行里的 Segmented 能切到甘特视图', async ({ page }) => {
    await setupGanttPage(page);

    // 回列表页,用视图切换器切过去
    // ⚠️ **切换器在列表视图的工具栏行里**（issue #282：不在页面顶上那一行了）
    await page.goto('/pm/task');
    await page
      .locator('.ant-segmented-item', { hasText: '甘特' })
      .first()
      .click();

    await expect(page).toHaveURL(/\/pm\/task\?view=gantt$/);
    await expect(page.locator('.gantt_container')).toBeVisible();
  });

  test('没有 update 权限时条形不可拖拽', async ({ page }) => {
    await setupGanttPage(page, { canUpdate: false });

    // 甘特能读(query),但拖不动(没有 update)
    await expect(page.locator('.gantt_task_drag')).toHaveCount(0);
  });

  /**
   * 权限那条用例的**正向对照**。
   *
   * ⚠️ 只断言「没有权限时 `.gantt_task_drag` 为 0」是不够的:
   *   class 名写错、或者根本没渲染,这条断言照样通过(假绿)。
   *   这里补一条反向对照:有 `…:update` 权限时**必须**有拖拽手柄
   *   ⇒ 前一条的「0」才真的说明「是权限把它关掉了」。
   */
  test('有 update 权限时条形带拖拽手柄(正向对照)', async ({ page }) => {
    await setupGanttPage(page);

    // 三条任务都是叶子行(不是分组汇总行)⇒ 每条都该有拖拽手柄
    await expect(page.locator('.gantt_task_drag')).not.toHaveCount(0);
  });

  /**
   * 没有可排期任务时,「今天」「适应」是死的按钮 ⇒ 必须禁用。
   *
   * 空数据分支里图表压根没挂载 ⇒ 点击只是「点了空气」,
   * 用户还以为图表坏了。
   */
  test('没有可排期任务时禁用「今天」「适应」', async ({ page }) => {
    const noDate = taskRow({
      id: 41,
      title: '还没排期的任务',
      status_code: 'backlog',
      start_date: null,
      due_date: null,
    });

    await setupGanttPage(page, {
      taskList: listEnvelope([noDate], 1),
      // 没有可排期任务 ⇒ 甘特容器不存在,等空状态
      ready: mainContent(page).locator('.ant-empty'),
    });

    // 空状态在
    await expect(mainContent(page).locator('.ant-empty')).toBeVisible();
    // 图表没挂载
    await expect(page.locator('.gantt_container')).toHaveCount(0);

    // 两个按钮都是禁用的
    // ⚠️ antd 会给**两个汉字**的按钮文案中间插一个空格(排版用)
    //    ⇒ 可访问名是「今 天」,不是「今天」⇒ 用正则宽松匹配
    await expect(
      mainContent(page).getByRole('button', { name: /今\s*天/ }),
    ).toBeDisabled();
    await expect(
      mainContent(page).getByRole('button', { name: /适\s*应/ }),
    ).toBeDisabled();
  });

  /**
   * 窄时间轴的提示:窄视口时出现、宽视口时消失。
   *
   * ⚠️ **这条用例不能依赖 AI 工作台的展开/收起状态**:
   *   提示的判据是「图表容器的宽度」,而主内容宽度会变 ⇒ 同一份代码在两种
   *   面板状态下结论相反。
   *
   *   现在 AI 工作台是**浮层** ⇒ **不占布局宽度** ⇒ 主内容宽度**只取决于视口**:
   *   - 1000px:主内容 = 1000 - 左侧菜单 - 内边距 ⇒ 远小于 1200 ⇒ 提示必现;
   *   - 2200px:主内容 > 1200 ⇒ 提示必不现。
   *
   * ⚠️ 提示的文案里**不再有快捷键**：
   *   以前写「按 Ctrl/⌘+B 收起右侧 AI 工作台」⇒ 浮层化之后那句话是错的
   *   （收起面板并不会让主内容变宽）⇒ 改成「拖分隔条」。
   */
  test('窄视口时给提示,宽视口时不出现(与 AI 面板状态无关)', async ({
    page,
  }) => {
    await setupGanttPage(page);

    const hint = mainContent(page).locator('.ant-alert-warning');

    // 窄视口 ⇒ 提示在
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect(hint).toContainText('时间轴空间有限');
    // ⚠️ 文案里**不再提快捷键**（收起浮层不会让主内容变宽）
    await expect(hint).not.toContainText('Ctrl/⌘+B');
    await expect(hint).toContainText('分隔条');

    // 宽视口 ⇒ 提示不在
    await page.setViewportSize({ width: 2200, height: 900 });
    await expect(hint).toHaveCount(0);
  });
});

/**
 * 规格 §6.5:e2e 要覆盖「拖拽写回的是**整对象 PUT**」与「写失败回滚」。
 *
 * 这两条是甘特与看板**同一套纪律**的落点:
 * - 拖一次 ⇒ 请求体是**整个任务对象**(后端没有 PATCH,少一个必填字段就 422),
 *   且**只有两个日期字段变了**(不动状态、负责人、优先级);
 * - 写失败 ⇒ 条形**回到拖动前的位置**(界面上不许留下一个假的成功)。
 */
test.describe('甘特拖拽写回', () => {
  test('拖动任务条 ⇒ 写回的是整对象 PUT(只有两个日期字段变了)', async ({
    page,
  }) => {
    const updateRequests: { method: string; url: string; body: unknown }[] = [];

    await setupGanttPage(page);

    await page.route(TASK_UPDATE_URL, (route) => {
      const request = route.request();
      updateRequests.push({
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

    await dragTaskBar(page, 32, 80);

    await expect.poll(() => updateRequests.length).toBe(1);
    const request = updateRequests[0];

    // 整对象 PUT(后端没有 PATCH)
    expect(request.method).toBe('PUT');
    expect(request.url).toContain(`${PM_TASK_PREFIX}/update/32`);

    const body = request.body as Record<string, unknown>;

    // 必填字段一个都不能少(少一个就是 422)
    expect(body).toMatchObject({
      project_id: 1,
      milestone_id: 11,
      title: '搭建脚手架',
      type_code: 'feature',
      status_code: 'in_progress',
      priority_code: 'P1',
      assignee_id: 1,
      estimate_hours: 8,
    });

    // **只有两个日期字段变了**:其余字段与拖动前完全一致
    const before = datedTasks[1];
    expect(body.start_date).not.toBe(before.start_date);
    expect(body.due_date).not.toBe(before.due_date);
    // 整对象 PUT 携带的字段(载荷层会原样搬回来的那些)一个都不能变
    for (const key of [
      'project_id',
      'milestone_id',
      'parent_id',
      'title',
      'description',
      'type_code',
      'status_code',
      'priority_code',
      'estimate_hours',
      'actual_hours',
      'assignee_id',
      'reviewers',
      'labels',
      'blocked_reason',
    ]) {
      expect(body[key]).toEqual(before[key as keyof typeof before]);
    }

    // 不是用户可编辑的三列(与看板页同一口径)
    expect(body).not.toHaveProperty('reporter_id');
    expect(body).not.toHaveProperty('sort_order');
    expect(body).not.toHaveProperty('created_via_code');
  });

  test('写失败 ⇒ 条形回到拖动前的位置', async ({ page }) => {
    const updateRequests: unknown[] = [];

    await setupGanttPage(page);

    await page.route(TASK_UPDATE_URL, (route) => {
      updateRequests.push(route.request().postDataJSON());
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify(businessErrorBody('保存失败,请重试')),
      });
    });

    const bar = ganttBar(page, 32);
    const before = await barBox(page, 32);

    await dragTaskBar(page, 32, 80);

    await expect.poll(() => updateRequests.length).toBe(1);

    // 条形回到拖动前的位置(界面上不许留下一个假的成功)
    await expect
      .poll(async () => (await bar.boundingBox())?.x ?? 0)
      .toBeCloseTo(before.x, 0);

    // 错误提示由请求层统一弹(页面自己不弹 message)
    await expect(page.getByText('保存失败,请重试')).toBeVisible();
  });

  /**
   * 规格 §5.5:**页面本身不滚**(沿用 app shell 的满高布局)⇒
   * 图表高度跟着可用高度走,滚动条只在左表格/时间轴里。
   */
  test('页面自己不滚(图表高度跟着可用高度走)', async ({ page }) => {
    await setupGanttPage(page);

    await expect(page.locator('.gantt_container')).toBeVisible();

    // 内容区(自己滚的那一层)不该有溢出 ⇒ 页面不滚
    const overflow = await page.evaluate(() => {
      const area = document.querySelector(
        '[data-testid="app-content"]',
      ) as HTMLElement | null;
      if (!area) return null;
      return area.scrollHeight - area.clientHeight;
    });
    expect(overflow).not.toBeNull();
    // 允许 1px 的取整误差,不许出现滚动条
    expect(overflow ?? 0).toBeLessThanOrEqual(1);

    // 图表的高度 ≈ 内容区剩下的高度(不是写死的 520)
    const chartHeight = await page.evaluate(() => {
      const chart = document.querySelector(
        '[data-testid="pm-gantt-box"]',
      ) as HTMLElement | null;
      return chart?.clientHeight ?? 0;
    });
    expect(chartHeight).toBeGreaterThan(300);
  });

  /**
   * **白底卡片**（issue #277）。
   *
   * 甘特视图以前是「裸 div」⇒ 页面灰底直接透出来（与列表视图不一致）。
   * ⇒ 现在用 `ProCard` 包一层（与列表视图**同一个组件** ⇒ 同款同源）。
   *
   * 钉死两件事：
   * 1. 甘特有一张 `ProCard`（白底不透明 ⇒ 不是灰底透出来）；
   * 2. **甘特图在卡里**（卡的内边距没把图表挤到卡外面去）⇒ 图表照旧铺开。
   */
  test('白底卡片：甘特图在卡里正常铺开', async ({ page }) => {
    await setupGanttPage(page);

    const card = page.getByTestId('task-view-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/ant-pro-card/);

    // 白底不透明（透明 = 灰底透出来 = 没有白底）
    const background = await card.evaluate(
      (element) => window.getComputedStyle(element).backgroundColor,
    );
    expect(background).not.toBe('transparent');
    expect(background).not.toBe('rgba(0, 0, 0, 0)');

    // 图表在**卡里面**（不是跑到卡外面去了）
    const chartInsideCard = await page.evaluate(() => {
      const cardElement = document.querySelector(
        '[data-testid="task-view-card"]',
      );
      const chartElement = document.querySelector(
        '[data-testid="pm-gantt-box"]',
      );
      return Boolean(
        cardElement && chartElement && cardElement.contains(chartElement),
      );
    });
    expect(chartInsideCard).toBe(true);
  });
});

/**
 * **甘特左表格的操作列**（issue #417）—— 与**列表视图**统一。
 *
 * 钉死四条：
 * 1. **详情入口**：任务行上有「详情」按钮（与列表同名同序：详情 / 编辑 / 删除）
 *    ⇒ 点它打开**同一个** `TaskDetailDrawer`；
 * 2. **点条形仍能开详情**（issue #375 的行为不许退化）；
 * 3. **按钮观感与列表操作列一致**（主色文字 / 无边框 / hover 浅色底 /
 *    危险项错误色）⇒ **用 computed style 跟列表的按钮逐项比**
 *    （不许只靠肉眼说"像"）；
 * 4. **删除二次确认**的文案与按钮语义与列表一致。
 */
test.describe('甘特操作列（issue #417）', () => {
  /** 甘特左表格里某个任务行的操作按钮 */
  function actionButtons(page: Page, title: string): Locator {
    return page
      .locator('.gantt_row')
      .filter({ hasText: title })
      .locator('.pm-gantt-action');
  }

  /** 取一个链接按钮的关键 computed style（观感就是这些） */
  async function linkStyles(
    button: Locator,
  ): Promise<{
    color: string;
    borderWidth: string;
    borderStyle: string;
    background: string;
  }> {
    return button.evaluate((element) => {
      const style = window.getComputedStyle(element);
      return {
        color: style.color,
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        background: style.backgroundColor,
      };
    });
  }

  /**
   * 把 `rgb(...)` / `rgba(...)` 归一化成「r,g,b」三个通道。
   *
   * ⚠️ **为什么要归一化**：同一个 token（`colorPrimaryBg`）在两边的
   *    computed style 里可能一边带 alpha 一边不带
   *    （甘特那边是 CSS 变量直出，列表那边被 antd 展平过）
   *    ⇒ 比 RGB 通道才是「同一个颜色」的准确口径。
   */
  function rgbChannels(color: string): string {
    const nums = (color.match(/[\d.]+/g) ?? []).map(Number);
    return nums.slice(0, 3).join(',');
  }

  test('操作列有「详情 / 编辑 / 删除」三个按钮（顺序与列表一致）', async ({
    page,
  }) => {
    await setupGanttPage(page, { canDelete: true });

    const buttons = actionButtons(page, '梳理需求清单');
    await expect(buttons).toHaveCount(3);
    // ⚠️ **同名同序**：详情 / 编辑 / 删除（列表操作列就是这个顺序）
    await expect(buttons).toHaveText(['详情', '编辑', '删除']);
  });

  test('点「详情」⇒ 打开**同一个**详情抽屉（与列表同一个组件）', async ({
    page,
  }) => {
    await setupGanttPage(page);

    await actionButtons(page, '梳理需求清单')
      .filter({ hasText: '详情' })
      .click();

    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    // 抽屉标题与内容：与列表视图打开的是**同一个**抽屉
    // ⚠️ 用 class 定位标题（正文里也有「任务详情接口」这几个字 ⇒ 文案定位会歧义）
    await expect(page.locator('.ant-drawer-title')).toHaveText('任务详情');
    await expect(drawer).toContainText('梳理需求清单');
  });

  test('点条形仍然能开详情（issue #375 的行为不许退化）', async ({ page }) => {
    await setupGanttPage(page);

    await ganttBar(page, 31).click();

    const drawer = page.getByTestId('task-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('梳理需求清单');
  });

  test('按钮观感与列表操作列一致（computed style 逐项比）', async ({
    page,
  }) => {
    await setupGanttPage(page, { canDelete: true });

    const ganttDetail = actionButtons(page, '梳理需求清单').filter({
      hasText: '详情',
    });
    const ganttEdit = actionButtons(page, '梳理需求清单').filter({
      hasText: '编辑',
    });
    const ganttDelete = actionButtons(page, '梳理需求清单').filter({
      hasText: '删除',
    });

    // ① **主色文字** + **无边框**
    const detailStyle = await linkStyles(ganttDetail);
    expect(detailStyle.borderWidth).toBe('0px');
    expect(detailStyle.borderStyle).toBe('none');
    expect(detailStyle.background).toBe('rgba(0, 0, 0, 0)');

    // ② **hover 有浅色底**（不是透明）
    await ganttDetail.hover();
    await page.waitForTimeout(150);
    const hoverBackground = await ganttDetail.evaluate(
      (element) => window.getComputedStyle(element).backgroundColor,
    );
    expect(hoverBackground).not.toBe('rgba(0, 0, 0, 0)');
    expect(hoverBackground).not.toBe('transparent');

    // ③ **危险项用错误色**（与「详情 / 编辑」不同色）
    const deleteStyle = await linkStyles(ganttDelete);
    const editStyle = await linkStyles(ganttEdit);
    expect(deleteStyle.color).not.toBe(editStyle.color);
    // 「详情」与「编辑」是同一个主色
    expect(detailStyle.color).toBe(editStyle.color);

    // ④ **与列表操作列逐项一致**：颜色 / 边框 / hover 底色
    //    ⇒ 切到列表视图量一遍同样几个按钮
    await page.goto('/pm/task');
    await expect(page.locator('.ant-table-tbody').first()).toBeVisible();

    const listDetail = page
      .locator('.ant-table-tbody')
      .first()
      .getByRole('button', { name: '详情' })
      .first();
    const listDelete = page
      .locator('.ant-table-tbody')
      .first()
      .getByRole('button', { name: '删除' })
      .first();

    const listDetailStyle = await linkStyles(listDetail);
    // 主色文字：两边**同一个色值**
    expect(detailStyle.color).toBe(listDetailStyle.color);
    // 危险项：两边**同一个色值**
    expect(deleteStyle.color).toBe((await linkStyles(listDelete)).color);
    // hover 底色：两边**同一个色值**
    await listDetail.hover();
    await page.waitForTimeout(150);
    const listHover = await listDetail.evaluate(
      (element) => window.getComputedStyle(element).backgroundColor,
    );
    expect(rgbChannels(hoverBackground)).toBe(rgbChannels(listHover));
  });

  test('删除的二次确认：标题 / 内容 / 危险按钮「删除」+「取消」', async ({
    page,
  }) => {
    await setupGanttPage(page, { canDelete: true });

    await actionButtons(page, '梳理需求清单')
      .filter({ hasText: '删除' })
      .click();

    const modal = page.locator('.ant-modal-confirm');
    await expect(modal).toBeVisible();
    // 标题：与列表的 Popconfirm **逐字一致**
    await expect(modal).toContainText('确认删除该任务?');
    // 内容：带任务名
    await expect(modal).toContainText('梳理需求清单');

    // 按钮语义：危险的「删除」+「取消」
    // ⚠️ antd 会在**两个汉字**中间插一个空格（排版用）⇒ 用正则宽松匹配
    const ok = modal.locator('.ant-modal-confirm-btns .ant-btn-primary');
    await expect(ok).toHaveText(/删\s*除/);
    await expect(ok).toHaveClass(/ant-btn-dangerous/);
    const cancel = modal.locator(
      '.ant-modal-confirm-btns .ant-btn:not(.ant-btn-primary)',
    );
    await expect(cancel).toHaveText(/取\s*消/);
  });
});
