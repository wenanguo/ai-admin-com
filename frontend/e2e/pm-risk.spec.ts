import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
} from '../src/services/api/pm/paths';
import {
  gotoModulePage,
  mainContent,
  mockPmProgressLists,
  modalFormItem,
  pickInModal,
  pickToday,
  seedAuthState,
  setupModulePage,
  tableRows,
} from './helpers';
import {
  CURRENT_INFO_URL,
  pmCurrentUserResponse,
  priorityDictResponse,
  projectRow as projectDetailRow,
  statusDictResponse,
  visibilityDictResponse,
} from './pm-project-fixture';

/**
 * 风险登记册页(/pm/risk)的前端闭环,接口全部拦截。
 *
 * 覆盖七件事(brief 逐条):
 * - 列表渲染:标题/分类字典标签/状态字典标签/分数/等级(本地派生)/负责人/所属项目
 * - 新增提交的是**线上码**(category_code='schedule' / status_code='identified')
 * - 新增提交的**分数 = 概率 × 影响**(3 × 5 = 15)—— 后端只存不算
 * - 新增带上**创建方式 manual**(库里 NOT NULL,后端 create 不兜底)
 * - 表单里**没有**分数输入框(用户填的是概率与影响)
 * - 热力图按格子显示**风险数**,点格子过滤下面的列表
 * - 编辑**直接用列表行填表**:不发详情请求,PUT 带全九个必填列,
 *   分数跟着新的概率走、创建方式原样回传行里的值
 *
 * 菜单树:PM 模块挂在「/pm」目录下(helpers.buildCurrentUserResponse 的
 * MenuParent 参数),子菜单的相对 route_path 'risk' 会被拼到 /pm 下,
 * 必须与前端路由表对齐。
 */

const RISK_PAGE_PATH = '/pm/risk';
const RISK_LIST_URL = `**/api/v1${PM_RISK_PREFIX}/list**`;
const RISK_DETAIL_URL = `**/api/v1${PM_RISK_PREFIX}/detail/**`;
const RISK_CREATE_URL = `**/api/v1${PM_RISK_PREFIX}/create**`;
const RISK_UPDATE_URL = `**/api/v1${PM_RISK_PREFIX}/update/**`;
/** 侧载的项目列表(风险响应里没有 project_by,名字从这里来) */
const PROJECT_LIST_URL = `**/api/v1${PM_PROJECT_PREFIX}/list**`;
/** 用户列表(负责人的远程搜索候选) */
const USER_LIST_URL = '**/api/v1/system/user/list**';
/** 字典选项接口(分类/状态的下拉与标签共用) */
const dictDataUrl = (dictType: string) =>
  `**/api/v1/system/dict/data/info/${dictType}**`;

/**
 * PM 菜单树里的风险菜单(type=2)+ 三个按钮权限节点(type=3)。
 *
 * 权限码与后端 controller 一致:
 * list=query / create=create / update=update / delete=delete,
 * 全部前缀 module_pm_risk:pm_risk:。
 */
const riskMenu = {
  title: '风险登记册',
  routePath: 'risk',
  permission: 'module_pm_risk:pm_risk:query',
  buttons: [
    {
      title: '新增风险',
      permission: 'module_pm_risk:pm_risk:create',
    },
    {
      title: '编辑风险',
      permission: 'module_pm_risk:pm_risk:update',
    },
    {
      title: '删除风险',
      permission: 'module_pm_risk:pm_risk:delete',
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

/** 风险分类(后端种子 SQL 的五类) */
const riskCategoryDictResponse = dictDataResponse([
  { dict_label: '进度', dict_value: 'schedule', list_class: 'primary' },
  { dict_label: '范围', dict_value: 'scope', list_class: 'info' },
  { dict_label: '质量', dict_value: 'quality', list_class: 'warning' },
  { dict_label: '资源', dict_value: 'resource', list_class: 'warning' },
  { dict_label: '合规', dict_value: 'compliance', list_class: 'danger' },
]);

/** 风险状态(后端种子 SQL 的五态) */
const riskStatusDictResponse = dictDataResponse([
  { dict_label: '已识别', dict_value: 'identified', list_class: 'info' },
  { dict_label: '分析中', dict_value: 'analyzing', list_class: 'primary' },
  { dict_label: '缓解中', dict_value: 'mitigating', list_class: 'warning' },
  { dict_label: '已发生', dict_value: 'realized', list_class: 'danger' },
  { dict_label: '已关闭', dict_value: 'closed', list_class: 'success' },
]);

/**
 * 列表里的第一行(形状对齐 RiskOut)。
 *
 * probability=3 / impact=5 ⇒ score=15 ⇒ 等级 HIGH(9-15,阈值见共享件 riskLevel)。
 * ⚠️ 响应里**没有** project_by —— 后端只随行返回 owner_by,
 * 项目名要靠侧载的项目列表在户端映射。
 */
const riskRow = {
  id: 31,
  project_id: 1,
  title: '第三方接口交付延期',
  description: '供应商反馈需要额外两周',
  category_code: 'schedule',
  probability: 3,
  impact: 5,
  score: 15,
  status_code: 'identified',
  owner_id: 1,
  mitigation_plan: '每周跟一次进度',
  contingency_plan: '启用备用供应商',
  due_date: '2026-11-20',
  trigger_date: '2026-11-15 09:00:00',
  created_via_code: 'manual',
  ai_suggestion: null,
  owner_by: { id: 1, name: '张三', username: 'zhangsan' },
  created_time: '2026-11-01 09:00:00',
  updated_time: '2026-11-06 09:00:00',
};

/**
 * 第二行:AI 建议登记的风险(created_via_code='ai_suggested'),分数 4 ⇒ 等级 MEDIUM。
 * 编辑它时要能证明「创建方式原样回传行里的值」,而不是硬编码 'manual'。
 */
const aiRiskRow = {
  id: 32,
  project_id: 2,
  title: '合规审计不通过',
  description: null,
  category_code: 'compliance',
  probability: 2,
  impact: 2,
  score: 4,
  status_code: 'mitigating',
  owner_id: 2,
  mitigation_plan: null,
  contingency_plan: null,
  due_date: null,
  trigger_date: null,
  created_via_code: 'ai_suggested',
  ai_suggestion: { source: 'rule-engine' },
  owner_by: { id: 2, name: '李四', username: 'lisi' },
  created_time: '2026-11-02 09:00:00',
  updated_time: '2026-11-03 09:00:00',
};

const riskRows = [riskRow, aiRiskRow];

/** 侧载的项目列表(风险响应里没有项目名,名字从这里来) */
const PROJECT_DETAIL_URL = `**/api/v1${PM_PROJECT_PREFIX}/detail/1`;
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

/** 负责人的远程搜索候选 */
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
 * 而且是偶发的,极难定位(与任务页同一个坑,本轮不改共享夹具)。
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
 * 在弹窗的**日期时间**表单项里选「今天」。
 *
 * 与 helpers.pickToday 的区别:日期时间面板选完日期**不会自动关闭**
 * (antd 的 showTime 面板要按「确定」才把值交给表单)—— 不点确定,
 * 表单里的值是空的(提交出去是 null)。
 */
async function pickTodayDateTime(page: Page, label: string): Promise<void> {
  await expect(page.locator('.ant-picker-dropdown:visible')).toHaveCount(0);
  await modalFormItem(page, label).locator('.ant-picker input').click();
  // ⚠️ `ant-picker-cell-in-view` 不能少（详见 helpers.ts 的 TODAY_CELL_SELECTOR 注释）：
  //   antd 的双面板（本月 + 下月）在**月末**会让下月面板的前置占位格也带上
  //   `ant-picker-cell-today` ⇒ 不加 `in-view` 就会匹配到 2 个 ⇒ 严格模式报错。
  const todayCell = page.locator(
    '.ant-picker-dropdown:visible .ant-picker-cell-in-view.ant-picker-cell-today',
  );
  await expect(todayCell).toBeVisible();
  await todayCell.click();
  // 面板里的「确定」(antd 面板是 portal,按钮文案随 locale 变,按 class 找)
  //
  // ⚠️ **antd 6.7.2 起这个 class 的位置变了**（实测踩到）：
  //   旧版是「外层 wrapper 带 `.ant-picker-ok`、按钮在里面」⇒ 选择器是 `.ant-picker-ok button`；
  //   新版（`@rc-component/picker` 1.12.2 ⇒ **1.17.0**）把 class **直接放在按钮自己身上**
  //   （源码：`React.createElement(OkButton, { className: `${prefixCls}-ok` })`）
  //   ⇒ ⇒ 选择器要改成 `.ant-picker-ok`（**不再有里面的 button**），
  //   ⇒ ⇒ 否则点不到 ⇒ 用例超时（实测：antd 升级后 `pm-risk.spec.ts` 这条红）。
  await page.locator('.ant-picker-dropdown:visible .ant-picker-ok').click();
}

/**
 * 装好受控页面:登录态 + PM 菜单树 + 列表 + 字典 + 侧载列表。
 *
 * 列表路由**自己注册**(不走 setupModulePage 的固定响应):
 * 热力图点格子会带上 probability/impact 过滤,响应得随查询参数变。
 */
async function setupRiskPage(page: Page): Promise<{ listRequests: string[] }> {
  const listRequests: string[] = [];

  await setupModulePage(page, {
    menus: [riskMenu],
    parent: { routePath: '/pm', title: '项目管理' },
    // 列表路由在下面自己注册(响应随查询参数变),这里给一个不匹配的 glob
    listUrl: `**/api/v1${PM_RISK_PREFIX}/__not_used__**`,
    listBody: riskListResponse,
  });

  // 风险列表:按后端的查询参数过滤(标题模糊/分类/状态/概率/影响…)
  await page.route(RISK_LIST_URL, (route) => {
    const url = new URL(route.request().url());
    listRequests.push(url.toString());

    const probability = url.searchParams.get('probability');
    const impact = url.searchParams.get('impact');
    const pageNo = Number(url.searchParams.get('page_no') ?? '1');
    const pageSize = Number(url.searchParams.get('page_size') ?? '10');

    let items = riskRows;
    if (probability) {
      items = items.filter((row) => row.probability === Number(probability));
    }
    if (impact) {
      items = items.filter((row) => row.impact === Number(impact));
    }
    const start = (pageNo - 1) * pageSize;

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: {
          items: items.slice(start, start + pageSize),
          total: items.length,
          page_no: pageNo,
          page_size: pageSize,
          has_next: false,
        },
        status_code: 200,
        success: true,
      }),
    });
  });

  // 侧载的项目列表:页面在列的 render 里查表映射成名字;
  // 表单的「所属项目」下拉也是远程搜它(带 name 参数)
  await page.route(PROJECT_LIST_URL, (route) => {
    const url = new URL(route.request().url());
    const name = url.searchParams.get('name');
    const all = projectListResponse.data.items;
    const items = name
      ? all.filter((project) => project.name.includes(name))
      : all;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...projectListResponse,
        data: { ...projectListResponse.data, items, total: items.length },
      }),
    });
  });

  // 负责人的远程搜索候选
  await page.route(USER_LIST_URL, (route) => {
    const url = new URL(route.request().url());
    const name = url.searchParams.get('name');
    const all = userListResponse.data.items;
    const items = name ? all.filter((user) => user.name.includes(name)) : all;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...userListResponse,
        data: { ...userListResponse.data, items, total: items.length },
      }),
    });
  });

  await page.route(dictDataUrl('module_pm_risk_category'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(riskCategoryDictResponse),
    }),
  );

  await page.route(dictDataUrl('module_pm_risk_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(riskStatusDictResponse),
    }),
  );

  return { listRequests };
}

/** 列表的固定响应(给 setupModulePage 占位用,真正的路由自己注册) */
const riskListResponse = {
  code: 0,
  msg: '查询成功',
  data: {
    items: riskRows,
    total: 2,
    page_no: 1,
    page_size: 10,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

test.describe('风险登记册页', () => {
  test('渲染风险列表与等级标签', async ({ page }) => {
    await setupRiskPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    // 侧边栏来自后端菜单:PM 目录挂在 /pm 下(不是 /system)
    await expect(page.locator('.ant-menu').getByText('项目管理')).toBeVisible();
    await expect(
      page.locator('.ant-menu').getByText('风险登记册'),
    ).toBeVisible();

    const rows = tableRows(page);
    await expect(rows).toHaveCount(2);

    const row = rows.filter({ hasText: '第三方接口交付延期' });
    await expect(row).toContainText('第三方接口交付延期');
    // 字典线上码渲染成中文标签(不是原始的 schedule / identified)
    await expect(row).toContainText('进度');
    await expect(row).toContainText('已识别');
    // 分数随行展示(等级的推导依据)
    await expect(row).toContainText('15');
    // 等级是**派生量**:后端没有 level 字段,前端按 score 算(15 ⇒ 高)
    await expect(row).toContainText('高');
    // 负责人读后端随行返回的 owner_by
    await expect(row).toContainText('张三');
    // 项目名来自侧载列表(风险响应里没有 project_by)
    await expect(row).toContainText('AIPM 核心项目');
    // 缓解截止
    await expect(row).toContainText('2026-11-20');
    // 创建方式没有字典(库里只有 manual / ai_suggested),显示原值
    await expect(row).toContainText('manual');

    // 第二行:分数 4 ⇒ 等级 中;创建方式是 AI 建议
    const aiRow = rows.filter({ hasText: '合规审计不通过' });
    await expect(aiRow).toContainText('合规');
    await expect(aiRow).toContainText('缓解中');
    await expect(aiRow).toContainText('中');
    await expect(aiRow).toContainText('李四');
    await expect(aiRow).toContainText('AIPM 扩展项目');
    await expect(aiRow).toContainText('ai_suggested');
  });

  test('项目侧载只覆盖最新的 100 个项目时给出提示', async ({ page }) => {
    await setupRiskPage(page);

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
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    // 上限**不静默**:页面上有一条提示说清侧载盖了什么
    // (热力图那一条不在 —— 风险没截断)
    // ⚠️ 计数只算**主内容区**里的
    const alerts = mainContent(page).locator('.ant-alert');
    await expect(alerts).toHaveCount(1);
    await expect(alerts.first()).toContainText('后端一次最多给 100 个');
    await expect(alerts.first()).toContainText('250 个项目');
    // 描述说的是**实际拿到几个**,不是把上限当成实际值
    await expect(alerts.first()).toContainText('侧载只拿到最新的 2 个');
  });

  test('编辑时负责人显示名字,不是裸 id', async ({ page }) => {
    await setupRiskPage(page);

    // 用户列表里**没有**风险的负责人(张三):远程搜索只回一页,
    // 负责人不在候选里时编辑框里就只是个裸 id —— 行里的 owner_by 把它补上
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
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await tableRows(page)
      .filter({ hasText: '第三方接口交付延期' })
      .getByRole('button', { name: '编辑' })
      .click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 负责人显示的是名字(不是 id 1)
    const owner = modalFormItem(page, '负责人').locator('.ant-select-content');
    await expect(owner).toContainText('张三');
    await expect(owner).not.toContainText('1');
  });

  test('新增风险提交 score(概率 × 影响)', async ({ page }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupRiskPage(page);

    await page.route(RISK_CREATE_URL, (route) => {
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
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 所属项目:远程搜项目
    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '风险标题').locator('input').fill('E2E 风险');
    await pickChecked(page, '分类', '进度');
    // 概率 3 × 影响 5 ⇒ 分数 15
    await pickChecked(page, '概率', '3');
    await pickChecked(page, '影响', '5');
    await pickChecked(page, '状态', '已识别');
    await pickChecked(page, '负责人', '张三');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    expect(createRequests[0].method).toBe('POST');
    expect(createRequests[0].url).toContain(`${PM_RISK_PREFIX}/create`);

    const body = createRequests[0].body as Record<string, unknown>;
    // 分数由前端算好送进去(后端只存不算,少这一列就 422)
    expect(body.score).toBe(15);
    expect(body).toMatchObject({
      project_id: 1,
      title: 'E2E 风险',
      category_code: 'schedule',
      probability: 3,
      impact: 5,
      status_code: 'identified',
    });
    // 表单里看到的中文标签没有混进请求体
    expect(JSON.stringify(body)).not.toContain('进度');
    expect(JSON.stringify(body)).not.toContain('已识别');
  });

  test('表单提交 created_via_code=manual 与 owner_id', async ({ page }) => {
    const createRequests: { url: string; method: string; body: unknown }[] = [];

    await setupRiskPage(page);

    await page.route(RISK_CREATE_URL, (route) => {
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
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '风险标题').locator('input').fill('E2E 风险');
    await pickChecked(page, '分类', '进度');
    await pickChecked(page, '概率', '3');
    await pickChecked(page, '影响', '5');
    await pickChecked(page, '状态', '已识别');
    // 负责人是必填的(库里 NOT NULL)
    await pickChecked(page, '负责人', '张三');

    await modalFormItem(page, '缓解措施')
      .locator('textarea')
      .fill('每周跟一次进度');
    await modalFormItem(page, '应急计划')
      .locator('textarea')
      .fill('启用备用供应商');

    await pickToday(page, '缓解截止');
    await pickTodayDateTime(page, '升级触发');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    const body = createRequests[0].body as Record<string, unknown>;

    // 库里九个 NOT NULL 列一个都不能少
    for (const key of [
      'project_id',
      'title',
      'category_code',
      'probability',
      'impact',
      'score',
      'status_code',
      'owner_id',
      'created_via_code',
    ]) {
      expect(body).toHaveProperty(key);
    }
    expect(body).toMatchObject({
      owner_id: 1,
      // 人登记的风险:创建方式是「手动」(字典里的 manual / ai_suggested)
      created_via_code: 'manual',
      mitigation_plan: '每周跟一次进度',
      contingency_plan: '启用备用供应商',
    });
    // 截止日期是 YYYY-MM-DD;升级触发时间是 datetime
    expect(String(body.due_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(body.trigger_date)).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );
  });

  test('表单不出现 score 输入框', async ({ page }) => {
    await setupRiskPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 用户看到的是概率与影响,分数由前端算 —— 表单里没有分数这一项
    await expect(modalFormItem(page, '分数')).toHaveCount(0);
    await expect(page.locator('.ant-modal')).not.toContainText('score');
    // 概率与影响都在
    await expect(modalFormItem(page, '概率')).toHaveCount(1);
    await expect(modalFormItem(page, '影响')).toHaveCount(1);
  });

  /**
   * ⭐ issue #671：第一行 = **风险标题在左 · 所属项目在右**（同一行 · 两列栅格）。
   *
   * ⇒ 与里程碑弹窗 #618 的口径一致（名称在左 · 所属项目在右）。
   */
  test('第一行：风险标题在左 · 所属项目在右（issue #671）', async ({ page }) => {
    await setupRiskPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    const labels = (
      await page.locator('.ant-modal .ant-form-item label').allTextContents()
    ).map((text) => text.trim());
    const titleAt = labels.indexOf('风险标题');
    const projectAt = labels.indexOf('所属项目');

    expect(titleAt, '要有「风险标题」').toBeGreaterThanOrEqual(0);
    expect(projectAt, '要有「所属项目」').toBeGreaterThanOrEqual(0);
    expect(
      titleAt,
      '风险标题必须在「所属项目」之前（同一行里标题在左）',
    ).toBeLessThan(projectAt);
    // 两者挨着（中间不夹别的字段）
    expect(projectAt, '两者要挨着（中间不夹别的字段）').toBe(titleAt + 1);
  });

  test('新增时默认值已预选（分类 进度 / 概率 1 / 影响 1 / 状态 已识别 / 负责人 当前用户），且「风险描述」是最后一项（issue #644）', async ({
    page,
  }) => {
    const createRequests: unknown[] = [];

    await setupRiskPage(page);

    await page.route(RISK_CREATE_URL, (route) => {
      createRequests.push(route.request().postDataJSON());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(okResponse),
      });
    });

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 五个下拉**都显示**（用户可改），只是**已预选**默认值
    await expect(
      modalFormItem(page, '分类').locator('.ant-select-content-value'),
    ).toHaveText('进度');
    await expect(
      modalFormItem(page, '概率').locator('.ant-select-content-value'),
    ).toHaveText('1');
    await expect(
      modalFormItem(page, '影响').locator('.ant-select-content-value'),
    ).toHaveText('1');
    await expect(
      modalFormItem(page, '状态').locator('.ant-select-content-value'),
    ).toHaveText('已识别');
    // 负责人 = 当前登录用户（e2e 的当前用户 id = 1 ⇒ 候选里是「张三」）
    await expect(
      modalFormItem(page, '负责人').locator('.ant-select-content-value'),
    ).toHaveText('张三');

    // 「风险描述」挪到了最后一项
    const labels = (
      await page.locator('.ant-modal .ant-form-item label').allTextContents()
    ).map((text) => text.trim());
    expect(labels[labels.length - 1], '「风险描述」要排在最后').toBe('风险描述');

    // 默认值真的进提交体（不点下拉也能提交）
    await pickChecked(page, '所属项目', 'AIPM 核心项目');
    await modalFormItem(page, '风险标题').locator('input').fill('E2E 默认值');
    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => createRequests.length).toBe(1);
    expect(createRequests[0]).toMatchObject({
      category_code: 'schedule',
      probability: 1,
      impact: 1,
      status_code: 'identified',
      owner_id: 1,
      score: 1,
    });
  });

  test('热力图按格子显示风险数', async ({ page }) => {
    await setupRiskPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    // 5×5 网格:概率 3 × 影响 5 那一格里有一条风险
    await expect(page.locator('[data-risk-cell="3-5"]')).toContainText('1');
    // 概率 2 × 影响 2 那一格也有一条
    await expect(page.locator('[data-risk-cell="2-2"]')).toContainText('1');
    // 没有风险的格子照样渲染(零)
    await expect(page.locator('[data-risk-cell="5-5"]')).toContainText('0');
    // 整张网格是 25 个格子
    await expect(page.locator('[data-risk-cell]')).toHaveCount(25);
  });

  test('点热力图格子过滤下面的列表', async ({ page }) => {
    const { listRequests } = await setupRiskPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    // 点「概率 3 × 影响 5」那一格
    await page.locator('[data-risk-cell="3-5"]').click();

    // 列表请求带上了概率与影响(后端就是按这两个字段等值过滤的)
    await expect
      .poll(() =>
        listRequests.some(
          (url) => url.includes('probability=3') && url.includes('impact=5'),
        ),
      )
      .toBe(true);

    // 下面只剩那一格里的风险
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page)).toContainText('第三方接口交付延期');

    // 再点一次取消过滤
    await page.locator('[data-risk-cell="3-5"]').click();
    await expect(tableRows(page)).toHaveCount(2);

    // 点**空格子**也一样过滤(不是什么也不做):过滤出空列表
    await page.locator('[data-risk-cell="5-5"]').click();
    await expect
      .poll(() =>
        listRequests.some(
          (url) => url.includes('probability=5') && url.includes('impact=5'),
        ),
      )
      .toBe(true);
    await expect(tableRows(page)).toHaveCount(0);
  });

  test('编辑用列表行填表:不发详情请求,PUT 带全九个必填列', async ({ page }) => {
    const detailRequests: string[] = [];
    const updateRequests: { url: string; method: string; body: unknown }[] = [];

    await setupRiskPage(page);

    // 详情接口**不该被调用**:行里的字段已经够填表了。
    // 这里仍然把它拦下来并记录 —— 实现一旦退回「读-改-写」就会被这条断言抓住。
    await page.route(RISK_DETAIL_URL, (route) => {
      detailRequests.push(route.request().url());
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          code: -1,
          msg: '没有风险详情权限',
          data: null,
          status_code: 403,
          success: false,
        }),
      });
    });

    await page.route(RISK_UPDATE_URL, (route) => {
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
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await tableRows(page)
      .filter({ hasText: '合规审计不通过' })
      .getByRole('button', { name: '编辑' })
      .click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 表单是用**列表行**填的:标题、字典字段、概率与影响都回显
    await expect(modalFormItem(page, '风险标题').locator('input')).toHaveValue(
      '合规审计不通过',
    );
    await expect(
      modalFormItem(page, '分类').locator('.ant-select-content'),
    ).toContainText('合规');
    await expect(
      modalFormItem(page, '状态').locator('.ant-select-content'),
    ).toContainText('缓解中');
    await expect(
      modalFormItem(page, '概率').locator('.ant-select-content'),
    ).toContainText('2');

    // 没有详情请求:后端的详情接口要 `…:detail` 权限,编辑只要 `…:update`
    expect(detailRequests).toHaveLength(0);

    // 改概率(2 → 4):分数必须跟着走(4 × 2 = 8)
    await pickChecked(page, '概率', '4');
    await modalFormItem(page, '风险标题')
      .locator('input')
      .fill('合规审计不通过(已跟进)');

    await page.locator('.ant-modal-footer button.ant-btn-primary').click();

    await expect.poll(() => updateRequests.length).toBe(1);
    expect(updateRequests[0].method).toBe('PUT');
    expect(updateRequests[0].url).toContain(`${PM_RISK_PREFIX}/update/32`);

    const body = updateRequests[0].body as Record<string, unknown>;

    // 整对象 PUT(后端 UpdateSchema 继承 CreateSchema):九个必填列一个都不能少
    for (const key of [
      'project_id',
      'title',
      'category_code',
      'probability',
      'impact',
      'score',
      'status_code',
      'owner_id',
      'created_via_code',
    ]) {
      expect(body).toHaveProperty(key);
    }
    expect(body).toMatchObject({
      project_id: 2,
      title: '合规审计不通过(已跟进)',
      category_code: 'compliance',
      probability: 4,
      impact: 2,
      // 分数跟着新的概率走(后端只存不算)
      score: 8,
      status_code: 'mitigating',
      owner_id: 2,
      // 创建方式不是用户可编辑的:原样回传行里的值(这一行是 AI 建议登记的)
      created_via_code: 'ai_suggested',
    });
  });
});

/* -------------------------------------------------------------------------- */
/* 风险列表的搜索与筛选工具栏（issue #295）                                       */
/* -------------------------------------------------------------------------- */

/**
 * **风险列表的搜索与筛选工具栏**（issue #295）。
 *
 * 搜索与筛选从 ProTable 自带的查询表单收进了表格上方的**一行**工具栏：
 * `[🔍 搜索框] [查询] [筛选]` ⇒ 点「筛选」弹出一列字段的面板。
 *
 * 钉死五件事：
 * 1. 表格上方**只有一行**工具栏（搜索框 + 查询 + 筛选），
 *    ProTable 自带的查询表单（`.ant-pro-query-filter`）**不存在**；
 * 2. 关键词**回车/点「查询」才生效**（打字过程中**不**发请求）⇒
 *    且请求带的是**后端 API 的参数名** `title`；
 * 3. 搜索框的「×」⇒ **立刻**恢复全部（不只是清空输入框）；
 * 4. 面板里**只有 4 个**字段（所属项目 / 分类 / 状态 / 负责人 —— 不多不少）⇒
 *    选一个分类 ⇒ 点「确定」⇒ 请求带上 `category_code`；面板里的「重置」**立即**生效；
 * 5. ⚠️ **热力图格子的过滤不许丢** ⇒ 每一个列表请求都仍然带着
 *    `probability` / `impact`；⚠️ **项目详情页的「风险」页签不许变成
 *    「全部项目的风险」** ⇒ 那里的请求**每一个**都带着 `project_id`。
 *
 * ⚠️ 风险列表的筛选**在后端跑**（后端分页）⇒ 这里断言的是
 *    「**参数有没有按后端 API 的名字送到后端**」⇒ 假后端按收到的参数过滤，
 *    行数的变化就成了「参数名对了」的证据。
 */

/** 在筛选面板的某个下拉里选一个候选（面板在 portal 里，用 data-testid 定位字段）。 */
async function pickRiskFilterOption(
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

/**
 * **表格**的列表请求（**排除**热力图的全量侧载：它 `page_size` = 100）。
 *
 * ⚠️ `listRisks` 被调了两次：一次是热力图的全量侧载（`page_size` = 100），
 *    一次是表格的请求（`page_size` = 10）⇒ 只认后者。
 */
function tableListRequests(requests: string[]): URL[] {
  return requests
    .map((url) => new URL(url))
    .filter((url) => url.searchParams.get('page_size') === '10');
}

test.describe('风险列表的搜索与筛选工具栏', () => {
  /**
   * 装好风险列表页，并把列表接口换成**按收到的参数过滤**的假后端
   * （模拟后端的 `title` LIKE + `project_id` / `category_code` / `status_code`
   * / `owner_id` / `probability` / `impact` 相等）。
   */
  async function setupRiskToolbarPage(page: Page): Promise<string[]> {
    await setupRiskPage(page);

    const listRequests: string[] = [];
    await page.unroute(RISK_LIST_URL);
    await page.route(RISK_LIST_URL, (route) => {
      const url = route.request().url();
      listRequests.push(url);
      const params = new URL(url).searchParams;
      const title = params.get('title');
      const projectId = params.get('project_id');
      const categoryCode = params.get('category_code');
      const statusCode = params.get('status_code');
      const ownerId = params.get('owner_id');
      const probability = params.get('probability');
      const impact = params.get('impact');

      let items = riskRows;
      if (title) items = items.filter((row) => row.title.includes(title));
      if (projectId) {
        items = items.filter((row) => row.project_id === Number(projectId));
      }
      if (categoryCode) {
        items = items.filter((row) => row.category_code === categoryCode);
      }
      if (statusCode) {
        items = items.filter((row) => row.status_code === statusCode);
      }
      if (ownerId) {
        items = items.filter((row) => row.owner_id === Number(ownerId));
      }
      if (probability) {
        items = items.filter((row) => row.probability === Number(probability));
      }
      if (impact) {
        items = items.filter((row) => row.impact === Number(impact));
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...riskListResponse,
          data: {
            ...riskListResponse.data,
            items,
            total: items.length,
          },
        }),
      });
    });

    return listRequests;
  }

  test('表格上方只有一行工具栏：搜索框 + 查询 + 筛选；查询表单不见了', async ({
    page,
  }) => {
    await setupRiskToolbarPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    // 三个控件各**只有一个**（ProTable 自带的查询表单要是还在，
    // 页面上就会有两个搜索框、两个「查询」按钮）
    await expect(page.getByTestId('risk-search-input')).toHaveCount(1);
    await expect(page.getByTestId('risk-search-button')).toHaveCount(1);
    await expect(page.getByTestId('risk-filter-button')).toHaveCount(1);
    await expect(page.getByTestId('risk-search-input')).toBeVisible();
    await expect(page.getByTestId('risk-search-button')).toBeVisible();
    await expect(page.getByTestId('risk-filter-button')).toBeVisible();

    // ⚠️ issue #342：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）
    await expect(page.getByTestId('risk-query-button')).toHaveCount(0);

    // ⚠️ 左侧**没有**放大镜图标了（人 2026-12-11 的截图里没有）
    await expect(
      page.getByTestId('risk-search-input').locator('.ant-input-prefix'),
    ).toHaveCount(0);

    // ⚠️ ProTable 自带的那一整块查询表单**不存在**
    await expect(page.locator('.ant-pro-query-filter')).toHaveCount(0);

    // 「新增」按钮仍在工具栏右侧（位置与权限判断没变）
    await expect(page.getByRole('button', { name: '新增' })).toBeVisible();
  });

  test('关键词回车/点右侧放大镜才生效；请求带 title；点「×」立刻恢复全部', async ({
    page,
  }) => {
    const listRequests = await setupRiskToolbarPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    // ⚠️ `data-testid` 挂在 `Input.Search` 的**根节点**上 ⇒ 要往里找一层
    const input = page.getByTestId('risk-search-input').locator('input');
    await input.fill('交付延期');

    // ⚠️ 打字过程中**不**生效 ⇒ 没有任何请求带着 title
    await page.waitForTimeout(600);
    expect(
      listRequests.filter(
        (url) => new URL(url).searchParams.get('title') !== null,
      ),
    ).toHaveLength(0);

    await page.getByTestId('risk-search-button').click();

    // 只剩标题命中的那一行
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('第三方接口交付延期');

    // ⚠️ 参数名照后端 API（`RiskListParams.title`）
    const applied = tableListRequests(listRequests).at(-1);
    expect(applied?.searchParams.get('title')).toBe('交付延期');

    // 点「×」⇒ **立刻**恢复全部（不只是清空输入框）
    // ⚠️ **用 class 定位，不用 aria-label**：antd 的清除按钮的 aria-label
    //    跟着界面语言走（en-US 是「Clear」，本仓的 zh-CN 是「清除」）
    //    ⇒ 写死文案会在 CI（中文界面）上永远等不到那个按钮。
    await page.locator('.ant-input-clear-icon').first().click();

    await expect(tableRows(page)).toHaveCount(2);
    await expect(input).toHaveValue('');
    const afterClear = tableListRequests(listRequests).at(-1);
    expect(afterClear?.searchParams.get('title')).toBeNull();
  });

  test('筛选面板只有 4 个字段；选分类点「确定」带上 category_code；「重置」立即生效', async ({
    page,
  }) => {
    const listRequests = await setupRiskToolbarPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    await page.getByTestId('risk-filter-button').click();

    // ⚠️ 面板里**只有 4 个**筛选项（不多不少）
    await expect(page.getByTestId('risk-filter-project')).toBeVisible();
    await expect(page.getByTestId('risk-filter-category')).toBeVisible();
    await expect(page.getByTestId('risk-filter-status')).toBeVisible();
    await expect(page.getByTestId('risk-filter-owner')).toBeVisible();
    await expect(
      page.locator('[data-testid^="risk-filter-"]'),
    ).toHaveCount(7); // 4 个字段 + 筛选/确定/重置 三个按钮

    // 选一个分类 ⇒ 点「确定」⇒ 请求带上 category_code
    await pickRiskFilterOption(page, 'risk-filter-category', '合规');
    await page.getByTestId('risk-filter-apply').click();

    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('合规审计不通过');

    const applied = tableListRequests(listRequests).at(-1);
    expect(applied?.searchParams.get('category_code')).toBe('compliance');

    // 「重置」**立即**生效（不用再点「确定」）
    await page.getByTestId('risk-filter-button').click();
    await page.getByTestId('risk-filter-reset').click();

    await expect(tableRows(page)).toHaveCount(2);
    const afterReset = tableListRequests(listRequests).at(-1);
    expect(afterReset?.searchParams.get('category_code')).toBeNull();
  });

  test('⚠️ 热力图格子的过滤不许丢：请求仍然带着 probability / impact', async ({
    page,
  }) => {
    const listRequests = await setupRiskToolbarPage(page);

    await gotoModulePage(
      page,
      RISK_PAGE_PATH,
      page.locator('.ant-menu').getByText('风险登记册'),
    );

    await expect(tableRows(page)).toHaveCount(2);

    // 先应用一个筛选条件（**筛选条件与格子过滤同时**在 params 里）
    await page.getByTestId('risk-filter-button').click();
    await pickRiskFilterOption(page, 'risk-filter-category', '进度');
    await page.getByTestId('risk-filter-apply').click();
    await expect(tableRows(page)).toHaveCount(1);

    // 点「概率 3 × 影响 5」那一格
    await page.locator('[data-risk-cell="3-5"]').click();

    // ⚠️ **最后那一发**请求**同时**带着筛选条件与格子过滤（两样都不许丢）
    //    ⚠️ 用 `expect.poll` 等请求落地：
    //       - 只看**最后**那一发（进页面时那一发**没有**格子过滤 ——
    //         那是「还没点格子」的正常状态，拿它断言必然红）；
    //       - 行数在点格子前后都是 1 ⇒ 光等行数**等不到**新请求 ⇒ 得等参数。
    await expect
      .poll(() => {
        const last = tableListRequests(listRequests).at(-1);
        if (!last) return '';
        return [
          last.searchParams.get('category_code'),
          last.searchParams.get('probability'),
          last.searchParams.get('impact'),
        ].join('|');
      })
      .toBe('schedule|3|5');
  });

  test('⚠️ 项目详情页的「风险」页签：请求带着 project_id（不许变成全部项目的风险）', async ({
    page,
  }) => {
    const listRequests = await setupRiskDetailPage(page);

    await gotoModulePage(page, '/pm/project/1', page.getByText('AIPM 核心项目'));
    await page.getByRole('tab', { name: '风险' }).click();

    // ⚠️ 页签限定 = 项目 1 ⇒ 只有它名下的那一条风险（**不是**全部两条）
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('第三方接口交付延期');

    // ⚠️ **每一个**列表请求都带着 project_id（丢了就会显示全部项目的风险）
    expect(listRequests.length).toBeGreaterThan(0);
    for (const url of listRequests) {
      expect(new URL(url).searchParams.get('project_id')).toBe('1');
    }
  });
});

/**
 * 装好**项目详情页**（/pm/project/1）的「风险」页签。
 *
 * ⚠️ 详情页与独立列表页**共用同一个组件**（`RiskListView`）⇒ 唯一的差别是
 *    `projectId` ⇒ 页签限定**优先**于筛选面板里选的「所属项目」。
 *
 * 需要拦的接口：项目详情（页头）、两个项目字典（页头的字典标签）、
 * 风险列表（页签）、侧载的项目列表与负责人的候选。
 */
async function setupRiskDetailPage(page: Page): Promise<string[]> {
  const listRequests: string[] = [];

  // 菜单树：项目菜单（详情页从列表页进，路由本身不带 access）
  await page.route(CURRENT_INFO_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(pmCurrentUserResponse),
    }),
  );

  // 项目详情（页头的标题与两个字典标签）
  await page.route(PROJECT_DETAIL_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '查询成功',
        data: projectDetailRow,
        status_code: 200,
        success: true,
      }),
    }),
  );
  await page.route(dictDataUrl('module_pm_project_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(statusDictResponse),
    }),
  );
  await page.route(dictDataUrl('module_pm_priority'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(priorityDictResponse),
    }),
  );
  // 概览 tab 的「可见性」标签（不拦 ⇒ 会 404 ⇒ 弹一个错误提示，干扰用例）
  await page.route(dictDataUrl('module_pm_visibility'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(visibilityDictResponse),
    }),
  );

  // 风险列表（页签）—— 按 project_id 过滤 ⇒ 只有项目 1 名下的那一条
  await page.route(RISK_LIST_URL, (route) => {
    const url = route.request().url();
    listRequests.push(url);
    const projectId = new URL(url).searchParams.get('project_id');
    const items = projectId
      ? riskRows.filter((row) => row.project_id === Number(projectId))
      : riskRows;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...riskListResponse,
        data: { ...riskListResponse.data, items, total: items.length },
      }),
    });
  });

  // 侧载的项目列表（列里显示项目名）+ 负责人的候选
  await page.route(PROJECT_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(projectListResponse),
    }),
  );
  await page.route(USER_LIST_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(userListResponse),
    }),
  );

  // 风险页签自己的两个字典
  await page.route(dictDataUrl('module_pm_risk_category'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(riskCategoryDictResponse),
    }),
  );
  await page.route(dictDataUrl('module_pm_risk_status'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(riskStatusDictResponse),
    }),
  );

  await seedAuthState(page);

  // ⚠️ issue #543：「进度」内容并进了「概览」页签 ⇒ 进详情页就会拉任务/里程碑列表
  // ⇒ ⇒ 不打桩 ⇒ 401 ⇒ 全局跳登录页 ⇒ 断言全落空。
  await mockPmProgressLists(page);

  return listRequests;
}
