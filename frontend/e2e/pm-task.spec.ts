import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  mainContent,
  modalFormItem,
  pickInModal,
  pickTodayRange,
  setupModulePage,
  tableRows,
  typeTagsInModal,
} from './helpers';

/**
 * 任务管理页(/pm/task)的前端闭环,接口全部拦截。
 *
 * 覆盖五件事(brief 逐条):
 * - 列表渲染:标题/状态字典标签/优先级/类型/负责人/报告人/计划与实际区间
 * - 项目名与里程碑名来自**侧载**列表(任务响应里没有 project_by/milestone_by)
 * - 新增提交的是**线上码**(type_code='feature' / status_code='in_progress' /
 *   priority_code='P1'),不是中文标签
 * - 表单提交**全部必填字段**(project_id/title/type_code/status_code/priority_code)
 * - 计划起止是**一个范围框**，提交给后端的仍是 `start_date` / `due_date`
 *   **两个字段**（issue #327 —— 后端契约零改动）
 * - 新增还要带上后端 NOT NULL 的三列(创建人/排序/创建方式)—— 后端 create 不兜底
 * - 编辑**直接用列表行填表**:不发详情请求,PUT 不带那三列
 *
 * 菜单树:PM 模块挂在「/pm」目录下(helpers.buildCurrentUserResponse 的
 * MenuParent 参数),子菜单的相对 route_path 'task' 会被拼到 /pm 下,
 * 必须与前端路由表对齐。
 */

const TASK_PAGE_PATH = '/pm/task';
const TASK_LIST_URL = `**/api/v1${PM_TASK_PREFIX}/list**`;
const TASK_DETAIL_URL = `**/api/v1${PM_TASK_PREFIX}/detail/**`;
const TASK_CREATE_URL = `**/api/v1${PM_TASK_PREFIX}/create**`;
const TASK_UPDATE_URL = `**/api/v1${PM_TASK_PREFIX}/update/**`;
/** 侧载的项目/里程碑列表(任务响应里没有名字,只能另外拉) */
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
const MILESTONE_LIST_URL = `**/api/v1${PM_MILESTONE_PREFIX}/list**`;
/** 用户列表(负责人/报告人的远程搜索候选) */
const USER_LIST_URL = '**/api/v1/system/user/list**';
/** 字典选项接口(状态/类型/优先级的下拉与标签共用) */
const dictDataUrl = (dictType: string) =>
  `**/api/v1/system/dict/data/info/${dictType}**`;

/**
 * PM 菜单树里的任务菜单(type=2)+ 三个按钮权限节点(type=3)。
 *
 * 权限码与后端 controller 一致:
 * list=query / create=create / update=update / delete=delete,
 * 全部前缀 module_pm_project:pm_task:。
 */
const taskMenu = {
  title: '任务管理',
  routePath: 'task',
  permission: 'module_pm_project:pm_task:query',
  buttons: [
    {
      title: '新增任务',
      permission: 'module_pm_project:pm_task:create',
    },
    {
      title: '编辑任务',
      permission: 'module_pm_project:pm_task:update',
    },
    {
      title: '删除任务',
      permission: 'module_pm_project:pm_task:delete',
    },
  ],
};

/** 字典选项的信封(label 给人看,value 是线上码,list_class 决定标签颜色) */
function dictDataResponse(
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

/** 任务状态(后端种子 SQL 的七态:有 cancelled,与里程碑的五态不同) */
const taskStatusDictResponse = dictDataResponse([
  { dict_label: '待规划', dict_value: 'backlog', list_class: 'default' },
  { dict_label: '待办', dict_value: 'todo', list_class: 'info' },
  { dict_label: '进行中', dict_value: 'in_progress', list_class: 'primary' },
  { dict_label: '阻塞', dict_value: 'blocked', list_class: 'warning' },
  { dict_label: '评审', dict_value: 'review', list_class: 'primary' },
  { dict_label: '已完成', dict_value: 'done', list_class: 'success' },
  { dict_label: '已取消', dict_value: 'cancelled', list_class: 'danger' },
]);

/** 任务类型(五类) */
const taskTypeDictResponse = dictDataResponse([
  { dict_label: '功能', dict_value: 'feature', list_class: 'primary' },
  { dict_label: '缺陷', dict_value: 'bug', list_class: 'danger' },
  { dict_label: '运维', dict_value: 'ops', list_class: 'warning' },
  { dict_label: '调研', dict_value: 'research', list_class: 'info' },
  { dict_label: '技术预研', dict_value: 'spike', list_class: 'info' },
]);

/** 优先级(P0–P3) */
const priorityDictResponse = dictDataResponse([
  { dict_label: '紧急', dict_value: 'P0', list_class: 'danger' },
  { dict_label: '高', dict_value: 'P1', list_class: 'warning' },
  { dict_label: '中', dict_value: 'P2', list_class: 'info' },
  { dict_label: '低', dict_value: 'P3', list_class: 'default' },
]);

/** 创建方式(后端种子 SQL 的四项:manual / nl_chat / import / api —— 没有 'web') */
const taskCreatedViaDictResponse = dictDataResponse([
  { dict_label: '手动', dict_value: 'manual', list_class: 'default' },
  { dict_label: 'NL对话', dict_value: 'nl_chat', list_class: 'primary' },
  { dict_label: '导入', dict_value: 'import', list_class: 'info' },
  { dict_label: 'API', dict_value: 'api', list_class: 'info' },
]);

/**
 * 列表里的第一行(形状对齐 TaskOut)。
 *
 * ⚠️ 故意**不带** project_by / milestone_by —— 后端的任务 schema 只有
 * assignee_by 与 reporter_by,项目名与里程碑名得靠侧载列表在户端映射。
 */
const taskRow = {
  id: 21,
  project_id: 1,
  milestone_id: 11,
  parent_id: null,
  title: '输出需求规格说明书',
  description: '需求评审通过后交付',
  type_code: 'feature',
  status_code: 'in_progress',
  priority_code: 'P1',
  estimate_hours: 8,
  actual_hours: 4,
  assignee_id: 1,
  reporter_id: 2,
  reviewers: '3,5',
  labels: '["财务","合规"]',
  start_date: '2026-11-06',
  due_date: '2026-11-15',
  actual_start_date: '2026-11-06',
  actual_end_date: null,
  sort_order: 0,
  created_via_code: 'manual',
  blocked_reason: null,
  assignee_by: { id: 1, name: '张三', username: 'zhangsan' },
  reporter_by: { id: 2, name: '李四', username: 'lisi' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-06 09:00:00',
};

/**
 * 第二行:阻塞中的缺陷任务,没有负责人、没有实际结束时间 ——
 * 空值列要显示占位符而不是空白。
 */
const blockedTaskRow = {
  id: 22,
  project_id: 2,
  milestone_id: 12,
  parent_id: 21,
  title: '修复登录超时',
  description: null,
  type_code: 'bug',
  status_code: 'blocked',
  priority_code: 'P0',
  estimate_hours: 3,
  actual_hours: null,
  assignee_id: null,
  reporter_id: 2,
  reviewers: null,
  labels: null,
  start_date: null,
  due_date: null,
  actual_start_date: null,
  actual_end_date: null,
  sort_order: 1,
  created_via_code: 'manual',
  blocked_reason: '等待三方接口联调',
  assignee_by: null,
  reporter_by: { id: 2, name: '李四', username: 'lisi' },
  created_time: '2026-11-02 09:00:00',
  updated_time: '2026-11-03 09:00:00',
};

const taskListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [taskRow, blockedTaskRow],
    total: 2,
    page_no: 1,
    page_size: 10,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 侧载的项目列表(任务响应里没有项目名,名字从这里来) */
const projectListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      {
        id: 1,
        code: 'AIPM-CORE',
        name: 'AIPM 核心项目',
        status_code: 'planning',
        priority_code: 'P1',
        start_date: '2026-11-01',
        due_date: '2026-12-31',
        owner_id: 1,
        owner_by: { id: 1, name: '张三', username: 'zhangsan' },
        tags: null,
      },
      {
        id: 2,
        code: 'AIPM-EXT',
        name: 'AIPM 扩展项目',
        status_code: 'planning',
        priority_code: 'P1',
        start_date: '2026-12-01',
        due_date: '2027-01-31',
        owner_id: 1,
        owner_by: { id: 1, name: '张三', username: 'zhangsan' },
        tags: null,
      },
    ],
    total: 2,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 侧载的里程碑列表(任务响应里也没有里程碑名) */
const milestoneListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      {
        id: 11,
        project_id: 1,
        name: '需求分析完成',
        description: null,
        start_date: '2026-11-05',
        due_date: '2026-11-20',
        actual_start_date: null,
        actual_end_date: null,
        status_code: 'in_progress',
        deliverables: null,
        sort_order: 1,
        health_score: 80,
        progress: 66,
        project_by: { id: 1, name: 'AIPM 核心项目', code: 'AIPM-CORE' },
        created_time: '2026-11-01 09:00:00',
        updated_time: '2026-11-10 09:00:00',
      },
      {
        id: 12,
        project_id: 2,
        name: '联调准备',
        description: null,
        start_date: '2026-11-21',
        due_date: '2026-12-05',
        actual_start_date: null,
        actual_end_date: null,
        status_code: 'in_progress',
        deliverables: null,
        sort_order: 2,
        health_score: 60,
        progress: 10,
        project_by: { id: 2, name: 'AIPM 扩展项目', code: 'AIPM-EXT' },
        created_time: '2026-11-01 09:00:00',
        updated_time: '2026-11-10 09:00:00',
      },
    ],
    total: 2,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 负责人/报告人的远程搜索候选 */
const userListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [
      { id: 1, username: 'zhangsan', name: '张三' },
      { id: 2, username: 'lisi', name: '李四' },
    ],
    total: 2,
    page_no: 1,
    page_size: 100,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/** 写操作成功后的信封(提示文案由请求层统一弹,这里只让 promise 落地) */
const okResponse = {
  code: 0,
  msg: '操作成功',
  data: null,
  status_code: 200,
  success: true,
};

/**
 * 在弹窗的下拉里选一个候选,并**核对**值真的进去了。
 *
 * 为什么不用 helpers.pickInModal 就完事:它只点一次选项、不核对结果。
 * 实测(6 个 worker 并行时)会偶发「点空」—— 下拉还开着,值却是空的,
 * 于是必填项校验不过、请求发不出去,用例以「没等到请求」的形式挂掉,
 * 而且是偶发的,极难定位(e2e/helpers.ts 是共享夹具,本轮不改它)。
 *
 * 这里在它之后再核对一次显示值,没进去就关掉下拉重选(最多 3 轮)。
 */
async function pickChecked(
  page: Page,
  label: string,
  optionText: string,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await pickInModal(page, label, optionText);
    try {
      // 选中后表单项里会出现这个文案
      await expect(modalFormItem(page, label)).toContainText(optionText, {
        timeout: 3000,
      });
      return;
    } catch {
      // 没进去:可能下拉还开着(卡住的 portal),先关掉再重选
      await page.keyboard.press('Escape');
    }
  }
  throw new Error(`下拉「${label}」没能选中「${optionText}」`);
}

/**
 * 装好受控页面:登录态 + PM 菜单树 + 任务列表 + 三个字典 + 侧载的项目/里程碑列表。
 * 返回侧载请求的收集器(断言「只拉一次」用)。
 */
async function setupTaskPage(page: Page): Promise<{
  projectRequests: string[];
  milestoneRequests: string[];
}> {
  const projectRequests: string[] = [];
  const milestoneRequests: string[] = [];

  await setupModulePage(page, {
    menus: [taskMenu],
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl: TASK_LIST_URL,
    listBody: taskListResponse,
  });

  // 侧载的项目/里程碑列表:各拉一次,页面在列的 render 里查表映射成名字
  await page.route(PROJECT_LIST_URL, (route) => {
    projectRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectListResponse),
    });
  });

  await page.route(MILESTONE_LIST_URL, (route) => {
    milestoneRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(milestoneListResponse),
    });
  });

  // 负责人/报告人的远程搜索候选
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(userListResponse),
    }),
  );

  // 字典:列表标签与表单下拉共用(模块级缓存只发一次)
  await page.route(dictDataUrl('module_pm_task_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskStatusDictResponse),
    }),
  );
  await page.route(dictDataUrl('module_pm_task_type'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskTypeDictResponse),
    }),
  );
  await page.route(dictDataUrl('module_pm_priority'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(priorityDictResponse),
    }),
  );

  await page.route(dictDataUrl('module_pm_task_created_via'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(taskCreatedViaDictResponse),
    }),
  );

  return { projectRequests, milestoneRequests };
}

test.describe('任务管理页', () => {
  test('渲染任务列表', async ({ page }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    // 侧边栏来自后端菜单:PM 目录挂在 /pm 下(不是 /system)
    await expect(page.locator('.ant-menu').getByText('项目管理')).toBeVisible();
    await expect(page.locator('.ant-menu').getByText('任务管理')).toBeVisible();

    const rows = tableRows(page);
    await expect(rows).toHaveCount(2);

    const row = rows.filter({ hasText: '输出需求规格说明书' });
    await expect(row).toContainText('输出需求规格说明书');
    // 字典线上码渲染成中文标签(不是原始的 in_progress / feature / P1)
    await expect(row).toContainText('进行中');
    await expect(row).toContainText('功能');
    await expect(row).toContainText('高');
    // 负责人/报告人读 assignee_by / reporter_by 冗余字段
    await expect(row).toContainText('张三');
    await expect(row).toContainText('李四');
    // 计划区间与实际区间(实际结束日期为空时用占位符)
    await expect(row).toContainText('2026-11-06 ~ 2026-11-15');
    await expect(row).toContainText('2026-11-06 ~ -');
    // 估时 / 实际工时 / 排序
    await expect(row.getByText('8', { exact: true })).toBeVisible();
    await expect(row.getByText('4', { exact: true })).toBeVisible();
    await expect(row.getByText('0', { exact: true })).toBeVisible();
    // 创建方式有字典:渲染成中文标签(「手动」)
    await expect(row).toContainText('手动');

    // 第二行:阻塞原因与占位符
    const blockedRow = rows.filter({ hasText: '修复登录超时' });
    await expect(blockedRow).toContainText('阻塞');
    await expect(blockedRow).toContainText('等待三方接口联调');
    await expect(blockedRow).toContainText('- ~ -');
  });

  test('项目名与里程碑名来自侧载列表,不是按行发请求', async ({ page }) => {
    const { projectRequests, milestoneRequests } = await setupTaskPage(page);

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    // 前提:任务的响应里**根本没有**项目名与里程碑名 ——
    // 页面上能显示名字,只能来自另外两次列表请求
    expect(taskRow).not.toHaveProperty('project_by');
    expect(taskRow).not.toHaveProperty('milestone_by');

    const row = tableRows(page).filter({ hasText: '输出需求规格说明书' });
    await expect(row).toContainText('AIPM 核心项目');
    await expect(row).toContainText('需求分析完成');

    // 侧载**一次**就够:两行任务不是两次请求(不是每行一次)
    await expect.poll(() => projectRequests.length).toBeGreaterThan(0);
    await expect.poll(() => milestoneRequests.length).toBeGreaterThan(0);
    expect(projectRequests).toHaveLength(1);
    expect(milestoneRequests).toHaveLength(1);
  });

  test('侧载的项目/里程碑只覆盖最新的 100 条时给出提示', async ({ page }) => {
    await setupTaskPage(page);

    // 侧载的项目列表:后端一共 250 个,但只回了 2 条 ⇒ 侧载被截断了
    await page.unroute(PROJECT_LIST_URL);
    await page.route(PROJECT_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...projectListResponse,
          data: { ...projectListResponse.data, total: 250 },
        }),
      }),
    );

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    // 上限**不静默**:页面上有一条提示说清侧载盖了什么
    // ⚠️ 计数只算**主内容区**里的
    const alert = mainContent(page).locator('.ant-alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText('后端一次最多给 100 条');
    await expect(alert).toContainText('250 个项目');
    // 描述说的是**实际拿到几个**,不是把上限当成实际值
    await expect(alert).toContainText('侧载只拿到最新的 2 个');
    // 里程碑没被截断(夹具里只有 2 个)⇒ 提示里**不**说里程碑被截断了,
    // 说了就是夸大(「所属里程碑」那句是例外说明,不是截断)
    await expect(alert).not.toContainText('个里程碑');
  });

  test('里程碑下拉按所选项目单独拉,不是全局侧载的那 100 条', async ({
    page,
  }) => {
    const milestoneRequests: string[] = [];

    await setupTaskPage(page);

    // 里程碑列表:带 project_id 就只回那个项目的(与后端一样)
    await page.unroute(MILESTONE_LIST_URL);
    await page.route(MILESTONE_LIST_URL, (route) => {
      const url = new URL(route.request().url());
      milestoneRequests.push(url.toString());
      const projectId = url.searchParams.get('project_id');
      const items = projectId
        ? milestoneListResponse.data.items.filter(
            (milestone) => String(milestone.project_id) === projectId,
          )
        : milestoneListResponse.data.items;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...milestoneListResponse,
          data: { ...milestoneListResponse.data, items },
        }),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    await pickChecked(page, '所属项目', 'AIPM 核心项目');

    // 里程碑的请求带了 project_id(而不是全局那一百条)
    await expect
      .poll(() => milestoneRequests.some((url) => url.includes('project_id=1')))
      .toBe(true);

    // 下拉里只有所选项目的里程碑(另一个项目的「联调准备」不在)
    await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
    await modalFormItem(page, '所属里程碑')
      .locator('input[role="combobox"]')
      .click();
    const options = page.locator(
      '.ant-select-dropdown:visible .ant-select-item-option',
    );
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('需求分析完成');
  });

  test('编辑时负责人显示名字,不是裸 id', async ({ page }) => {
    await setupTaskPage(page);

    // 用户列表里**没有**任务的负责人(张三):远程搜索只回一页,
    // 负责人不在候选里时编辑框里就只是个裸 id —— 行里的 assignee_by 把它补上
    await page.unroute(USER_LIST_URL);
    await page.route(USER_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...userListResponse,
          data: {
            items: [userListResponse.data.items[1]],
            total: 1,
            page_no: 1,
            page_size: 100,
            has_next: false,
          },
        }),
      }),
    );

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await tableRows(page)
      .filter({ hasText: '输出需求规格说明书' })
      .getByRole('button', { name: '编辑' })
      .click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 负责人显示的是名字(不是 id 1)
    const assignee = modalFormItem(page, '负责人').locator(
      '.ant-select-content',
    );
    await expect(assignee).toContainText('张三');
    await expect(assignee).not.toContainText('1');
  });

  test('新增任务提交 type_code/status_code/priority_code 的线上码', async ({
    page,
  }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    await page.route(TASK_CREATE_URL, (route) => {
      const request = route.request();
      createRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 所属项目:侧载的项目列表(表单不再单独发请求)
    await pickChecked(page, '所属项目', 'AIPM 核心项目');

    await modalFormItem(page, '任务标题').locator('input').fill('E2E 任务');

    // 类型/状态/优先级:字典下拉,提交的是线上码
    await pickChecked(page, '类型', '功能');
    await pickChecked(page, '状态', '进行中');
    await pickChecked(page, '优先级', '高');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    expect(createRequests[0].method).toBe('POST');
    expect(createRequests[0].url).toContain(`${PM_TASK_PREFIX}/create`);

    const body = createRequests[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      project_id: 1,
      title: 'E2E 任务',
      type_code: 'feature',
      status_code: 'in_progress',
      priority_code: 'P1',
    });
    // 表单里看到的中文标签没有混进请求体
    expect(JSON.stringify(body)).not.toContain('功能');
    expect(JSON.stringify(body)).not.toContain('进行中');
  });

  test('新增任务：默认值 + 预估工时自动算 + 没有评审人（issue #365）', async ({
    page,
  }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    // 候选里**没有**当前登录用户（id 1）⇒ 负责人默认值只能来自「当前登录用户」
    // ⇒ 框里显示的是**当前用户的名字**（管理员），不是一个裸 id
    await page.unroute(USER_LIST_URL);
    await page.route(USER_LIST_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...userListResponse,
          data: {
            items: [userListResponse.data.items[1]],
            total: 1,
            page_no: 1,
            page_size: 100,
            has_next: false,
          },
        }),
      }),
    );

    await page.route(TASK_CREATE_URL, (route) => {
      const request = route.request();
      createRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // ① 独立任务页没有「当前项目」⇒ 所属项目**不预填**（只剩占位提示）
    await expect(modalFormItem(page, '所属项目')).toContainText('选择所属项目');

    // ② 类型/状态/优先级：默认就是「功能 / 待办 / 低」（issue #365）
    await expect(
      modalFormItem(page, '类型').locator('.ant-select-content'),
    ).toContainText('功能');
    await expect(
      modalFormItem(page, '状态').locator('.ant-select-content'),
    ).toContainText('待办');
    await expect(
      modalFormItem(page, '优先级').locator('.ant-select-content'),
    ).toContainText('低');

    // ③ 负责人：默认当前登录用户（显示名字）
    await expect(
      modalFormItem(page, '负责人').locator('.ant-select-content'),
    ).toContainText('管理员');

    // ④ 预估工时：只读 + 还没填日期 ⇒ 空
    const estimateInput = modalFormItem(page, '预估工时').locator('input');
    await expect(estimateInput).toHaveJSProperty('readOnly', true);
    await expect(estimateInput).toHaveValue('');

    // ⑤ 弹窗里没有「评审人」这个字段
    await expect(modalFormItem(page, '评审人')).toHaveCount(0);

    // ⑥ 填完必填项提交 ⇒ 请求体里是**线上码**的默认值
    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '任务标题').locator('input').fill('E2E 默认值任务');
    // 计划起止：今天 ~ 今天 = **1 天** ⇒ 预估工时自动算成 **8**
    await pickTodayRange(page, '计划起止');
    await expect(estimateInput).toHaveValue('8');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    const body = createRequests[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      project_id: 1,
      title: 'E2E 默认值任务',
      type_code: 'feature',
      status_code: 'todo',
      priority_code: 'P3',
      assignee_id: 1,
      estimate_hours: 8,
      reviewers: null,
    });
    // 表单里看到的中文标签没有混进请求体
    expect(JSON.stringify(body)).not.toContain('待办');
  });

  test('月末时选「今天」不歧义（回归 · antd 双面板重复 today 单元格）', async ({
    page,
  }) => {
    /*
     * 回归用例（2026-12-28 main 上 e2e 红的那两条的根因）。
     *
     * ## 现象
     *   `.ant-picker-dropdown:visible .ant-picker-cell-today` **匹配到 2 个**
     *   ⇒ Playwright 严格模式报错 ⇒ 「新增任务：默认值…（issue #365）」与
     *   「任务表单提交全部必填字段」两条用例红。
     *
     * ## 根因（不是功能 bug，是**测试定位器**的 bug）
     *   antd 的**范围选择器**下拉渲染**两个月份面板**（本月 + 下月），
     *   而**下月面板的前置占位格**（上个月末尾那几天）**也会被标上
     *   `ant-picker-cell-today`** —— 当「今天」正好落在**月末**那几天时。
     *   实测 2026-12-28：下月面板（2027年1月）的首行前置格里就有一个
     *   `title="2026-12-28"` 的 today 单元格 ⇒ 两个都带 today class。
     *
     * ## 为什么这个用例是**确定性**的
     *   把时钟**固定**到 2026-12-28（月末窗口里）⇒ 不管哪天跑，
     *   都会命中「下月前置格里也有今天」这个场景 ⇒ ⇒
     *   **改回旧定位器（去掉 `in-view`）这个用例必红**。
     */
    // ⚠️ 固定时钟要在**打开弹窗之前**设好：面板渲染「今天」时读的就是 Date.now()
    await page.clock.setFixedTime(new Date('2026-12-28T10:00:00Z'));
    await setupTaskPage(page);
    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );
    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '任务标题').locator('input').fill('E2E 月末选今天');
    // 计划起止：今天 ~ 今天 = **1 天** ⇒ 预估工时自动算成 **8**
    await pickTodayRange(page, '计划起止');
    const estimateInput = modalFormItem(page, '预估工时').locator('input');
    await expect(estimateInput).toHaveValue('8');

    // 面板里应该**只有一个**「今天」（本月面板里的那个）
    await modalFormItem(page, '计划起止').locator('.ant-picker input').first().click();
    await expect(
      page.locator(
        '.ant-picker-dropdown:visible .ant-picker-cell-in-view.ant-picker-cell-today',
      ),
    ).toHaveCount(1);
  });

  test('任务表单提交全部必填字段', async ({ page }) => {
    /*
      这个用例最重:连开 6 个下拉(项目/里程碑/类型/状态/优先级/负责人)
      + 1 个日期面板(计划起止的范围框),每次开下一个之前还要等上一个关完。
      默认 30s 的用例超时在机器并行跑的时候不够(实测会超时),
      这里单独放宽 —— 放宽的是**用例预算**,不是断言的等待时长。
    */
    test.setTimeout(60_000);

    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    await page.route(TASK_CREATE_URL, (route) => {
      const request = route.request();
      createRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    // 里程碑候选按所选项目过滤(选的是 AIPM 核心项目 → 只有它的里程碑)
    await pickChecked(page, '所属里程碑', '需求分析完成');

    await modalFormItem(page, '任务标题').locator('input').fill('E2E 任务');
    await modalFormItem(page, '任务描述')
      .locator('textarea')
      .fill('需求评审通过后交付');

    await pickChecked(page, '类型', '功能');
    await pickChecked(page, '状态', '进行中');
    await pickChecked(page, '优先级', '高');

    // 负责人:远程搜索下拉,候选来自 listUsers
    await pickChecked(page, '负责人', '张三');

    // ⚠️ **issue #365**：预估工时**只读**（按计划起止自动算 · 每天 8 小时）
    //    ⇒ 这里**不许手填** ⇒ 值在下面断言（今天~今天 = 1 天 ⇒ 8 小时）
    await expect(
      modalFormItem(page, '预估工时').locator('input'),
    ).toHaveJSProperty('readOnly', true);

    // 实际工时是数字(后端是 Decimal);排序不再由人填(见下面的创建载荷断言)
    await modalFormItem(page, '实际工时').locator('input').fill('4');

    // ⚠️ **issue #365**：「评审人」这个字段**已从弹窗里去掉** ⇒ 弹窗里没有这一项
    await expect(modalFormItem(page, '评审人')).toHaveCount(0);

    // 标签:标签输入框(issue #607)—— 输入文字按回车 ⇒ 出一个 chip
    // ⚠️ 提交给后端的仍是 **JSON 数组字符串**(形状与改动前完全一致)
    await typeTagsInModal(page, '标签', ['财务', '合规']);

    // ⭐ 计划起止：今天 ~ 今天 = **1 天** ⇒ 预估工时自动算成 **8**
    await pickTodayRange(page, '计划起止');
    await expect(
      modalFormItem(page, '预估工时').locator('input'),
    ).toHaveValue('8');

    await modalFormItem(page, '阻塞原因')
      .locator('textarea')
      .fill('等待三方接口联调');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    const body = createRequests[0].body as Record<string, unknown>;

    // 必填字段一个都不能少(后端 CreateSchema 缺一个就 422)
    for (const key of [
      'project_id',
      'title',
      'type_code',
      'status_code',
      'priority_code',
    ]) {
      expect(body).toHaveProperty(key);
    }

    expect(body).toMatchObject({
      project_id: 1,
      milestone_id: 11,
      title: 'E2E 任务',
      description: '需求评审通过后交付',
      type_code: 'feature',
      status_code: 'in_progress',
      priority_code: 'P1',
      // ⭐ **issue #365**：预估工时是**自动算**的（今天~今天 = 1 天 × 8 小时）
      //    ⇒ 不是人填的 8，是算出来的 8
      estimate_hours: 8,
      actual_hours: 4,
      assignee_id: 1,
      // ⚠️ **issue #365**：评审人字段**已从弹窗里去掉** ⇒ 新增时没有原值
      //    ⇒ 载荷里是 null（编辑时才是行里的原值）
      reviewers: null,
      labels: '["财务","合规"]',
      blocked_reason: '等待三方接口联调',
    });
    // 日期提交为 YYYY-MM-DD 字符串(后端 date 协议),不是时间戳
    expect(String(body.start_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.start_date).toBe(body.due_date);
    // ⭐ **计划起止是一个范围框，但提交给后端的仍是两个字段**（issue #327）
    //    ⇒ 后端契约一个字都没改（表单里那个 `date_range` 是纯前端字段）
    expect(body).toHaveProperty('start_date');
    expect(body).toHaveProperty('due_date');
    expect(body).not.toHaveProperty('date_range');
    // 后端 NOT NULL 的三列:创建人(当前登录用户)/排序/创建方式
    expect(body).toMatchObject({
      reporter_id: 1,
      sort_order: 0,
      created_via_code: 'manual',
    });
  });

  test('新增任务补齐后端 NOT NULL 的创建人/排序/创建方式', async ({ page }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    await page.route(TASK_CREATE_URL, (route) => {
      const request = route.request();
      createRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 只填必填项:报告人与排序**不由人填**(库里 NOT NULL,前端按固定规则补)
    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '任务标题').locator('input').fill('E2E 任务');
    await pickChecked(page, '类型', '功能');
    await pickChecked(page, '状态', '进行中');
    await pickChecked(page, '优先级', '高');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    expect(createRequests[0].method).toBe('POST');
    expect(createRequests[0].url).toContain(`${PM_TASK_PREFIX}/create`);

    const body = createRequests[0].body as Record<string, unknown>;

    // 这三列在库里都是 NOT NULL,后端 create 也不兜底 ⇒ 不带就是 INSERT NULL
    expect(body).toMatchObject({
      // 创建人 = 当前登录用户(夹具的 current/info 里 id 是 1),
      // 不是列表行里的那个报告人(行里是 2)
      reporter_id: 1,
      // 新建的任务排序一律 0
      sort_order: 0,
      // 创建方式用字典里的真值(没有 'web' 这一项)
      created_via_code: 'manual',
    });
  });

  test('编辑任务直接用列表行填表:不发详情请求,PUT 不带创建三列', async ({
    page,
  }) => {
    const detailRequests: string[] = [];
    const updateRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    // 详情接口**不该被调用**:行里的字段已经够填表了。
    // 这里仍然把它拦下来并记录 —— 实现一旦退回「读-改-写」就会被这条断言抓住。
    await page.route(TASK_DETAIL_URL, (route) => {
      detailRequests.push(route.request().url());
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          code: -1,
          msg: '没有任务详情权限',
          data: null,
          status_code: 403,
          success: false,
        }),
      });
    });

    await page.route(TASK_UPDATE_URL, (route) => {
      const request = route.request();
      updateRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await tableRows(page)
      .filter({ hasText: '输出需求规格说明书' })
      .getByRole('button', { name: '编辑' })
      .click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 表单是用**列表行**填的:标题、字典字段、里程碑都回显
    await expect(modalFormItem(page, '任务标题').locator('input')).toHaveValue(
      '输出需求规格说明书',
    );
    await expect(
      modalFormItem(page, '状态').locator('.ant-select-content'),
    ).toContainText('进行中');
    await expect(
      modalFormItem(page, '类型').locator('.ant-select-content'),
    ).toContainText('功能');
    await expect(
      modalFormItem(page, '所属里程碑').locator('.ant-select-content'),
    ).toContainText('需求分析完成');

    // ⭐ 计划起止：**一个**范围框里显示这两个日期（issue #327）
    const planRange = modalFormItem(page, '计划起止').locator(
      '.ant-picker-range input',
    );
    await expect(planRange.first()).toHaveValue('2026-11-06');
    await expect(planRange.last()).toHaveValue('2026-11-15');

    // ⭐ **issue #376**：编辑时「预估工时」显示**行里的原值** 8
    //    （2026-11-06 → 2026-11-15 是 10 天 ⇒ 自动算会是 80 ⇒ **编辑态不重算**）
    const estimateInput = modalFormItem(page, '预估工时').locator('input');
    await expect(estimateInput).toHaveValue('8');
    // 编辑态**可手改**（只读 + 不重算 ⇒ 用户永远改不了工时）
    await expect(estimateInput).toHaveJSProperty('readOnly', false);

    // 没有详情请求:后端的详情接口要 `…:detail` 权限,编辑只要 `…:update` ——
    // 发了详情请求,有 update 没 detail 的角色就会打开一个用不了的弹窗
    expect(detailRequests).toHaveLength(0);

    // 改个标题提交(写)
    await modalFormItem(page, '任务标题')
      .locator('input')
      .fill('输出需求规格说明书(改名)');
    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => updateRequests.length).toBe(1);
    expect(updateRequests[0].method).toBe('PUT');
    expect(updateRequests[0].url).toContain(`${PM_TASK_PREFIX}/update/21`);

    // 整对象 PUT(后端没有 PATCH):必填字段一个都不能少
    const body = updateRequests[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      project_id: 1,
      title: '输出需求规格说明书(改名)',
      type_code: 'feature',
      status_code: 'in_progress',
      priority_code: 'P1',
    });
    // 读回来的其它字段原样带回(读-改-写不是只发改的那个字段)
    expect(body).toMatchObject({
      milestone_id: 11,
      // ⚠️ **issue #376**：编辑时**保留原值**（不按日期重算）
      //    ⇒ 行里那个手填的 8 原样带回
      //    （2026-11-06 → 2026-11-15 是 10 天 × 8 = 80 —— **编辑态不重算**）
      estimate_hours: 8,
      actual_hours: 4,
      // ⚠️ **issue #365**：弹窗里没有「评审人」这个字段了
      //    ⇒ 但**原值不许丢**（编辑保存时照旧带回去）
      reviewers: '3,5',
      labels: '["财务","合规"]',
      start_date: '2026-11-06',
      due_date: '2026-11-15',
    });
    // 创建三列不是用户可编辑的:更新时**一个都不带** ——
    // 后端 `model_dump(exclude_unset=True)` 会原样保留库里的值
    expect(body).not.toHaveProperty('reporter_id');
    expect(body).not.toHaveProperty('sort_order');
    expect(body).not.toHaveProperty('created_via_code');
    // ⭐ 计划起止是一个范围框,但请求体里仍是**两个字段**（issue #327）
    expect(body).not.toHaveProperty('date_range');
  });

  /**
   * **编辑时保留历史预估工时**（issue #376）。
   *
   * 人 2026-12-16 拍板：
   *
   * 1. **编辑时保留原值**（不被按日期算出来的值覆盖）
   * 2. ⭐ **编辑时字段可手改**（否则「只读 + 不重算」⇒ 用户永远改不了工时）
   * 3. **新增时照旧自动算**（新增时仍不可手改）
   *
   * ⇒ 这里钉死编辑态那两条：**显示原值** · **手改后保存的是改后的值**。
   */
  test('编辑任务：预估工时保留原值且可手改（issue #376）', async ({ page }) => {
    const updateRequests: { url: string; method: string; body: unknown }[] = [];

    await setupTaskPage(page);

    await page.route(TASK_UPDATE_URL, (route) => {
      const request = route.request();
      updateRequests.push({
        url: request.url(),
        method: request.method(),
        body: request.postDataJSON(),
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await tableRows(page)
      .filter({ hasText: '输出需求规格说明书' })
      .getByRole('button', { name: '编辑' })
      .click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // ① 显示的是**行里的原值** 8（不是按 10 天算出来的 80）
    const estimateInput = modalFormItem(page, '预估工时').locator('input');
    await expect(estimateInput).toHaveValue('8');

    // ② 编辑态**可手改**（不是只读）
    await expect(estimateInput).toHaveJSProperty('readOnly', false);

    // ③ 手改成 20 ⇒ 保存后**后端拿到的是改后的值**
    await estimateInput.fill('20');
    await expect(estimateInput).toHaveValue('20');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => updateRequests.length).toBe(1);
    const body = updateRequests[0].body as Record<string, unknown>;
    expect(body.estimate_hours, '后端拿到的是改后的值').toBe(20);
  });
});

/**
 * 任务列表的**搜索与筛选工具栏**（issue #246）。
 *
 * 搜索与筛选从 ProTable 自带的查询表单收进了表格上方的**一行**工具栏：
 * `[🔍 搜索框] [查询] [筛选]` ⇒ 点「筛选」弹出一列字段的面板。
 *
 * 钉死四件事：
 * 1. 表格上方**只有一行**工具栏（搜索框 + 查询 + 筛选），
 *    ProTable 自带的查询表单（`.ant-pro-query-filter`）**不存在**；
 * 2. 搜索框输入标题关键词 ⇒ 点「查询」⇒ 表格按标题过滤；
 *    点搜索框的「×」⇒ **立刻**恢复全部（不只是清空输入框）；
 * 3. 点「筛选」⇒ 面板里五个字段（状态/优先级/任务类型/所属项目/处理人）⇒
 *    选一个状态 ⇒ 点「确定」⇒ 表格按该状态过滤；
 * 4. 面板里的「重置」**立即**生效（草稿与已生效一起清）⇒ 不用再点「确定」。
 *
 * ⚠️ 筛选语义仍由 `filterTasks` 决定（条件经 ProTable 的 `params` 传进 `request`）
 * ⇒ 这里断言的是**行数与内容**，不是另起一套筛选逻辑。
 */

/** 在筛选面板的某个下拉里选一个候选（面板在 portal 里，用 data-testid 定位字段）。 */
async function pickFilterOption(
  page: Page,
  fieldTestId: string,
  optionText: string,
): Promise<void> {
  // 上一个下拉可能还在关闭动画里（仍 display:block）⇒ 先等它关完
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
  await page
    .locator(`[data-testid="${fieldTestId}"] input[role="combobox"]`)
    .click();
  const escaped = optionText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page
    .locator('.ant-select-dropdown:visible .ant-select-item-option')
    .filter({ hasText: new RegExp(`^\\s*${escaped}\\s*$`) })
    .first()
    .click();
}

test.describe('任务列表的搜索与筛选工具栏', () => {
  test('表格上方只有一行工具栏：搜索框（右侧放大镜）+ 筛选；查询表单不见了', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    // 三个控件各**只有一个**（ProTable 自带的查询表单要是还在，
    // 页面上就会有两个搜索框、两个「查询」按钮）
    await expect(page.getByTestId('task-search-input')).toHaveCount(1);
    await expect(page.getByTestId('task-search-button')).toHaveCount(1);
    await expect(page.getByTestId('task-filter-button')).toHaveCount(1);
    await expect(page.getByTestId('task-search-input')).toBeVisible();
    await expect(page.getByTestId('task-search-button')).toBeVisible();
    await expect(page.getByTestId('task-filter-button')).toBeVisible();

    // ⚠️ issue #342：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）
    await expect(page.getByTestId('task-query-button')).toHaveCount(0);

    // ⚠️ 左侧**没有**放大镜图标了（人 2026-12-11 的截图里没有）
    await expect(
      page.getByTestId('task-search-input').locator('.ant-input-prefix'),
    ).toHaveCount(0);

    // ⚠️ ProTable 自带的那一整块查询表单**不存在**
    await expect(page.locator('.ant-pro-query-filter')).toHaveCount(0);
  });

  test('输入标题关键词点右侧的放大镜按标题过滤；点「×」立刻恢复全部', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    // ⚠️ `data-testid` 挂在 `Input.Search` 的**根节点**上 ⇒ 要往里找一层
    const input = page.getByTestId('task-search-input').locator('input');
    await input.fill('输出');
    await page.getByTestId('task-search-button').click();

    // 只剩标题命中的那一行
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('输出需求规格说明书');

    // 点「×」⇒ **立刻**恢复全部（不只是清空输入框）
    // ⚠️ **用 class 定位，不用 aria-label**：antd 的清除按钮的 aria-label
    //    跟着界面语言走（en-US 是「Clear」，本仓的 zh-CN 是「清除」）
    //    ⇒ 写死文案会在 CI（中文界面）上永远等不到那个按钮。
    //    `.ant-input-clear-icon` 是 antd 的稳定类名（没值时它带 `-hidden`）。
    await page.locator('.ant-input-clear-icon').first().click();

    await expect(tableRows(page)).toHaveCount(2);
    await expect(input).toHaveValue('');
  });

  test('点「×」只清空，**不**额外再查一次（antd 6 的 onSearch 在清空时也会触发）', async ({
    page,
  }) => {
    await setupTaskPage(page);

    // 数一数列表接口被调了几次（GET ⇒ 关键词在 query 上）
    const listRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes(`/api/v1${PM_TASK_PREFIX}/list`)) {
        listRequests.push(req.url());
      }
    });
    /** 带着关键词的请求（= 「查了一次」） */
    const keywordRequests = () =>
      listRequests.filter(
        (url) => new URL(url).searchParams.get('title') !== null,
      ).length;

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    const input = page.getByTestId('task-search-input').locator('input');
    await input.fill('输出');
    await page.getByTestId('task-search-button').click();
    await expect(tableRows(page)).toHaveCount(1);

    const before = keywordRequests();
    await page.locator('.ant-input-clear-icon').first().click();

    // ⭐ 清空 ⇒ **立刻**恢复全部（已生效的关键词真被清掉了）
    await expect(tableRows(page)).toHaveCount(2);
    await expect(input).toHaveValue('');

    // ⭐ 「×」**没有**再多查一次（带关键词的请求数不变）
    //    ⚠️ antd 6 的 `Input.Search` 在清空时也会触发 `onSearch`（source='clear'）
    //    ⇒ 不按 source 分流的话，这里会多出一次查询。
    await expect.poll(() => keywordRequests()).toBe(before);

    // 最后那次请求**不带**关键词了（= 清空之后重新拉的那一次）
    expect(
      new URL(listRequests.at(-1) ?? 'http://localhost/').searchParams.get(
        'title',
      ),
    ).toBeNull();
  });

  test('筛选面板五个字段；选状态点「确定」按状态过滤；「重置」立即生效', async ({
    page,
  }) => {
    await setupTaskPage(page);

    await gotoModulePage(
      page,
      TASK_PAGE_PATH,
      page.locator('.ant-menu').getByText('任务管理'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    await page.getByTestId('task-filter-button').click();

    // 五个筛选项都在
    for (const field of [
      'filter-status',
      'filter-priority',
      'filter-type',
      'filter-project',
      'filter-assignee',
    ]) {
      await expect(page.getByTestId(field)).toBeVisible();
    }

    // 选一个状态 ⇒ 点「确定」⇒ 表格按该状态过滤
    await pickFilterOption(page, 'filter-status', '进行中');
    await page.getByTestId('filter-apply').click();

    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('输出需求规格说明书');

    // 「重置」**立即**生效（不用再点「确定」）
    await page.getByTestId('task-filter-button').click();
    await page.getByTestId('filter-reset').click();

    await expect(tableRows(page)).toHaveCount(2);
  });
});
