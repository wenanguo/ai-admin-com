import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  PM_MILESTONE_PREFIX,
  PM_PROJECT_PREFIX,
  PM_RISK_PREFIX,
  PM_TASK_PREFIX,
} from '../src/services/api/pm/paths';
import { gotoModulePage, modalFormItem, setupModulePage } from './helpers';

/**
 * 表单控件的配色（issue #322）。
 *
 * 人 2026-12-10 的原话：「现在录入框背景是灰色的，我不需要这个灰色，跟界面颜色一致就行」。
 *
 * 根因不是某个组件写错了，而是 `frontend/config/config.ts` 的全局
 * `antd.configProvider.variant: 'filled'` ⇒ antd 6 的 `filled` 变体背景是
 * `token.colorFillTertiary` = `rgba(0,0,0,0.04)` ⇒ **全站**的输入框 / 下拉 /
 * 日期 / 数字框都是灰底。改法（人已拍板方案「甲」）：全局改成 `outlined`。
 *
 * ## 这里量的是什么
 *
 * ⚠️ **量 computed 的 `backgroundColor`，不看类名**。
 *
 * 「控件看起来是什么颜色」= **控件自己画出来的那层背景**（半透明的要跟它底下的
 * 背景合起来算）。所以这里：
 *
 * 1. 在控件的子树里找**最深**的那个「有背景」的节点（`filled` 时是
 *    `.ant-select-selector` / `.ant-input` / `.ant-picker` 自己），
 * 2. 把它自己的背景**逐层合成**到不透明为止 ⇒ 得到「眼睛看到的颜色」，
 * 3. 再跟「控件背后那层背景」比 ⇒ 差 ≤ 2 才算「跟界面同色」。
 *
 * ⇒ 改之前：控件画的是 `rgba(0,0,0,0.04)` ⇒ 合成后 ≈ `rgb(245,245,245)`
 *    跟背后的白差 10 ⇒ **红**；
 * ⇒ 改之后：控件没有底色 ⇒ 合成的结果就是白 ⇒ **绿**。
 *
 * ## 覆盖面
 *
 * - 入口一：**任务列表工具栏**的搜索框（带 prefix 的 `ant-input-affix-wrapper`）
 *   + 表格里的**筛选下拉**；
 * - 入口二：**新增任务弹窗**里的四类录入控件（文本 / 下拉 / 日期 / 数字）；
 * - 另外扫一遍**四个列表页**的工具栏搜索框 ⇒ 全站生效。
 */

/** PM 的四个列表页（工具栏搜索框 + 各自的列表接口）。 */
const PAGES = [
  {
    name: '任务',
    path: '/pm/task',
    listUrl: `**/api/v1${PM_TASK_PREFIX}/list**`,
    searchTestId: 'task-search-input',
  },
  {
    name: '项目',
    path: '/pm/project',
    listUrl: `**/api/v1${PM_PROJECT_PREFIX}/list**`,
    searchTestId: 'project-search-input',
  },
  {
    name: '里程碑',
    path: '/pm/milestone',
    listUrl: `**/api/v1${PM_MILESTONE_PREFIX}/list**`,
    searchTestId: 'milestone-search-input',
  },
  {
    name: '风险',
    path: '/pm/risk',
    listUrl: `**/api/v1${PM_RISK_PREFIX}/list**`,
    searchTestId: 'risk-search-input',
  },
];

/** 菜单树（PM 目录挂在 `/pm` 下）—— 只需要「能进页面 + 有新增按钮」。 */
const pmMenus = [
  {
    title: '任务管理',
    routePath: 'task',
    permission: 'module_pm_project:pm_task:query',
    buttons: [
      { title: '新增任务', permission: 'module_pm_project:pm_task:create' },
    ],
  },
  {
    title: '项目管理',
    routePath: 'project',
    permission: 'module_pm_project:pm_project:query',
  },
  {
    title: '里程碑',
    routePath: 'milestone',
    permission: 'module_pm_project:pm_milestone:query',
  },
  {
    title: '风险管理',
    routePath: 'risk',
    permission: 'module_pm_risk:pm_risk:query',
  },
];

/** 空列表的信封（侧载的项目 / 里程碑 / 用户 / 字典都走它）。 */
const emptyListBody = {
  code: 0,
  msg: '查询成功',
  data: {
    items: [],
    total: 0,
    page_no: 1,
    page_size: 10,
    has_next: false,
  },
  status_code: 200,
  success: true,
};

/**
 * 装好受控页面。
 *
 * ⚠️ **路由的注册顺序**：Playwright 的匹配是「后注册的先匹配」
 * ⇒ 兜底的「所有 `/api/v1/` 开头的请求」必须**先**注册，`setupModulePage` 的
 * 「当前用户 / 列表」两个更精确的路由**后**注册 ⇒ 它们优先生效。
 */
async function setupPmPage(page: Page, listUrl: string): Promise<void> {
  await page.route('**/api/v1/**', (route) => {
    const url = route.request().url();
    // 字典的候选是数组，其余列表是 { items, total, … }
    const body = url.includes('/system/dict/data/')
      ? { ...emptyListBody, data: [] }
      : emptyListBody;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await setupModulePage(page, {
    menus: pmMenus,
    parent: { routePath: '/pm', title: '项目管理' },
    listUrl,
    listBody: emptyListBody,
  });
}

/** 量出来的颜色（RGB 三通道）。 */
type Rgb = { r: number; g: number; b: number };

/** 一层背景色（RGB + alpha）—— 合成时用。 */
type Layer = { r: number; g: number; b: number; a: number };

/** 一个控件的测量结果。 */
type Measurement = {
  /** 控件自己画出来的那层背景（computed 原值） */
  own: string;
  /** 控件「看起来」的颜色（自己那层跟背后的背景合成之后） */
  visible: Rgb;
  /** 控件背后那层背景的颜色 */
  behind: Rgb;
};

/**
 * 在页面里量一个控件的背景。
 *
 * @param root 控件的最外层元素（如 `.ant-select`、`.ant-input-affix-wrapper`）。
 */
async function measure(root: Locator): Promise<Measurement> {
  return root.evaluate((element) => {
    const parse = (value: string): Layer | null => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1]
        .split(',')
        .map((part) => Number.parseFloat(part.trim()));
      const [r, g, b] = parts;
      const a = parts.length > 3 ? parts[3] : 1;
      return { r, g, b, a };
    };

    /**
     * 逐层往上合成 ⇒ 不透明的颜色（眼睛看到的那层）。
     *
     * ⚠️ **合成顺序**：越往上（越靠近元素）的那层画在**上面**
     *    ⇒ 合成时是「上层盖在下层上面」。
     *    顺序反了会把 `rgba(0,0,0,0.04)` 的灰底算成白色（实测踩过）。
     *
     * ⚠️ 实现上把每一层的颜色**先收集成数组**再从上层往下合成：
     *    直接在 `let acc = null` 上累加会让 TS 的控制流分析绕成圈
     *    （TS7022：隐式 any）。
     */
    const resolve = (start: Element | null): Layer => {
      const layers: Layer[] = [];
      let node: Element | null = start;
      while (node) {
        const color = parse(getComputedStyle(node).backgroundColor);
        if (color && color.a > 0) {
          layers.push(color);
          if (color.a >= 1) break;
        }
        node = node.parentElement;
      }
      const first = layers[0];
      // 一路透明到底 ⇒ 兜底白（页面底色）
      if (!first) return { r: 255, g: 255, b: 255, a: 1 };
      let result: Layer = first;
      for (let index = 1; index < layers.length; index += 1) {
        const top = result;
        const bottom = layers[index];
        const outA: number = top.a + bottom.a * (1 - top.a);
        result = {
          r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / outA,
          g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / outA,
          b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / outA,
          a: outA,
        };
      }
      return result;
    };

    // 子树里**最深**的那个「有背景」的节点 —— filled 时它才是画灰底的那个
    //
    // ⚠️ **零尺寸的元素要跳过**（issue #327 的范围框踩到过）：
    //    范围选择器（RangePicker）里有一条 `.ant-picker-active-bar`
    //    （选中日期时贴着输入框的那条蓝线），它是**装饰**的 ——
    //    没选中日期时宽度是 0 ⇒ 眼睛看不见，但它的 background-color
    //    是 primary 蓝 ⇒ 不跳过的话会把它当成「控件画的背景」⇒ 误报。
    //    （单日期框也有这条蓝线，只是它排在输入框后面，靠「同深度取第一个」
    //     才没出错 —— 那是运气，不是道理。）
    const all = [element, ...element.querySelectorAll('*')];
    let deepest: Element = element;
    let deepestDepth = -1;
    for (const candidate of all) {
      const color = parse(getComputedStyle(candidate).backgroundColor);
      if (!color || color.a <= 0) continue;
      // 看不见的东西（零尺寸）不算「画出来的背景」
      const rect = candidate.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      let depth = 0;
      let node: Element | null = candidate;
      while (node && node !== element) {
        depth += 1;
        node = node.parentElement;
      }
      if (depth > deepestDepth) {
        deepestDepth = depth;
        deepest = candidate;
      }
    }

    const visible = resolve(deepest);
    const behind = resolve(element.parentElement);
    return {
      own: getComputedStyle(deepest).backgroundColor,
      visible: { r: visible.r, g: visible.g, b: visible.b },
      behind: { r: behind.r, g: behind.g, b: behind.b },
    };
  });
}

/** 两个颜色的最大通道差。 */
function colorDiff(a: Rgb, b: Rgb): number {
  return Math.max(
    Math.abs(a.r - b.r),
    Math.abs(a.g - b.g),
    Math.abs(a.b - b.b),
  );
}

/**
 * 断言「这个控件跟它背后的背景同色」。
 *
 * 断言失败时把**实测数字**打出来（PR 正文要贴的就是这两个）。
 */
async function expectSameColorAsBehind(
  label: string,
  root: Locator,
): Promise<Measurement> {
  await expect(root.first()).toBeVisible();
  const measured = await measure(root.first());
  const diff = colorDiff(measured.visible, measured.behind);
  console.log(
    `  · ${label}：控件画的背景 ${measured.own} → 看起来 rgb(${Math.round(
      measured.visible.r,
    )}, ${Math.round(measured.visible.g)}, ${Math.round(
      measured.visible.b,
    )})；背后 rgb(${Math.round(measured.behind.r)}, ${Math.round(
      measured.behind.g,
    )}, ${Math.round(measured.behind.b)})；差 ${diff}`,
  );
  expect(
    diff,
    `${label}：控件背景 ${measured.own} 跟背后的颜色差 ${diff}（要 ≤ 2）`,
  ).toBeLessThanOrEqual(2);
  return measured;
}

/** 页面上所有「filled 变体」的类名（`ant-select-filled` 之类）。 */
async function filledVariantClasses(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set<string>();
    document.querySelectorAll('*').forEach((element) => {
      element.classList.forEach((className) => {
        if (className.startsWith('ant-') && className.endsWith('-filled')) {
          found.add(className);
        }
      });
    });
    return [...found].sort();
  });
}

test.describe('表单控件的配色（issue #322）', () => {
  test('任务列表工具栏的搜索框：跟界面同色（不再是灰底）', async ({ page }) => {
    await setupPmPage(page, `**/api/v1${PM_TASK_PREFIX}/list**`);

    await gotoModulePage(
      page,
      '/pm/task',
      page.getByTestId('task-search-input'),
    );

    // 带 prefix 的搜索框：背景画在 `.ant-input-affix-wrapper` 上
    await expectSameColorAsBehind(
      '任务列表工具栏的搜索框',
      page.locator('.ant-input-affix-wrapper'),
    );

    // 焦点态：改后是**边框高亮**，不是白底突变 ⇒ 聚焦后颜色不变
    // ⚠️ issue #342：`data-testid` 挂在 `Input.Search` 的**根节点**上
    //    ⇒ 要点的是**里面那个真正的 `<input>`**
    const search = page.getByTestId('task-search-input').locator('input');
    await search.click();
    await expect(page.locator('.ant-input-affix-wrapper-focused')).toHaveCount(1);
    await expectSameColorAsBehind(
      '任务列表工具栏的搜索框（聚焦后）',
      page.locator('.ant-input-affix-wrapper'),
    );
  });

  test('新增任务弹窗里的四类录入控件：跟界面同色', async ({ page }) => {
    await setupPmPage(page, `**/api/v1${PM_TASK_PREFIX}/list**`);

    await gotoModulePage(
      page,
      '/pm/task',
      page.getByTestId('task-search-input'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // 文本（普通 Input）
    await expectSameColorAsBehind(
      '弹窗里的文本输入框（任务标题）',
      modalFormItem(page, '任务标题').locator('.ant-input'),
    );
    // 下拉
    await expectSameColorAsBehind(
      '弹窗里的下拉（所属项目）',
      modalFormItem(page, '所属项目').locator('.ant-select'),
    );
    // 日期（**一个**范围框 —— issue #327：开始日期与截止日期合成一个输入口）
    await expectSameColorAsBehind(
      '弹窗里的日期范围（计划起止）',
      modalFormItem(page, '计划起止').locator('.ant-picker'),
    );
    // 数字
    await expectSameColorAsBehind(
      '弹窗里的数字（预估工时）',
      modalFormItem(page, '预估工时').locator('.ant-input-number'),
    );
  });

  test('表格里的筛选下拉：跟界面同色', async ({ page }) => {
    await setupPmPage(page, `**/api/v1${PM_TASK_PREFIX}/list**`);

    await gotoModulePage(
      page,
      '/pm/task',
      page.getByTestId('task-search-input'),
    );

    await page.getByTestId('task-filter-button').click();
    await expect(page.getByTestId('filter-status')).toBeVisible();

    await expectSameColorAsBehind(
      '筛选面板里的下拉（状态）',
      page.getByTestId('filter-status').locator('.ant-select'),
    );
  });

  test('四个列表页的工具栏搜索框：跟界面同色', async ({ page }) => {
    for (const target of PAGES) {
      await setupPmPage(page, target.listUrl);

      await gotoModulePage(
        page,
        target.path,
        page.getByTestId(target.searchTestId),
      );

      await expectSameColorAsBehind(
        `${target.name}列表工具栏的搜索框`,
        page.locator('.ant-input-affix-wrapper'),
      );
    }
  });

  test('页面上不再出现 filled 变体的类名', async ({ page }) => {
    await setupPmPage(page, `**/api/v1${PM_TASK_PREFIX}/list**`);

    await gotoModulePage(
      page,
      '/pm/task',
      page.getByTestId('task-search-input'),
    );

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    const filled = await filledVariantClasses(page);
    expect(filled, `页面上还有 filled 变体：${filled.join(', ')}`).toEqual([]);
  });
});
