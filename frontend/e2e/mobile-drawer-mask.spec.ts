/**
 * **移动端侧栏抽屉的遮罩层**（issue #441 · 上游 ant-design-pro #11597）。
 *
 * ## 这条用例钉的是什么
 *
 * 手机宽度下点开侧边栏：
 * - 遮罩层**固定**在视口上（不随底层内容滚走）；
 * - 遮罩层**不透明**（看得见「底层被压暗了」）；
 * - 侧栏**不透明**、且**盖在遮罩层之上**（不和底层混在一起）。
 *
 * ## 根因与修法
 *
 * 根因在 **`@ant-design/pro-components`** 库里：ProLayout 在窄屏下把侧栏渲染成
 * 一个 **inline Drawer**（`getContainer={false}` ⇒ 根节点带 `ant-drawer-inline`），
 * 而 antd 给 `.ant-drawer-inline` 的定位是 **`position: absolute`**
 * ⇒ 抽屉是按「文档原点」定位的 ⇒ 页面一滚，遮罩层就跟着跑掉（失效）。
 *
 * 上游的**库级修法**（pro-components ≥ **3.1.15-4**）是两条：
 * 1. Drawer 挂上 `rootClassName="ant-pro-drawer-sider-root"`（旧版本**没有**这个类）；
 * 2. 加一条 CSS：`.ant-pro-drawer-sider-root.ant-drawer-inline { position: fixed }`。
 *
 * 顺带：≥ 3.1.15-9 还给抽屉加了**底层滚动锁**（body overflow hidden）
 * ⇒ 手机上开着抽屉时底层滑不动。
 *
 * ⚠️ 本仓**不加 CSS 兜底**（上游 PR #11837 / #11842 都 closed 未合并）
 *    ⇒ **正路是升依赖** ⇒ 本用例就是那道依赖升级的**回归护栏**：
 *    谁把 pro-components 降回 3.1.15-4 以下 ⇒ 下面第一条断言立刻变红。
 *
 * ## 依赖版本守卫（同文件第三条用例）
 *
 * 只看运行时行为还不够 —— 「顶层新、嵌套旧」也会让遮罩层照样不生效
 * ⇒ 另有一条用例**逐字节核**：
 * - `frontend/package.json` 的版本范围能解析到 ≥ 3.1.15-4；
 * - `frontend/package-lock.json` 里**每一个** pro-components 实例都 ≥ 3.1.15-4；
 * - 装出来的那份库的样式文件里**真的有**那条 `position: 'fixed'`。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { MenuNode } from './helpers';
import { mockPmWorkbenchLists, seedAuthState, waitForApp } from './helpers';

/** 手机宽度（iPhone 12/13/14 的逻辑宽度）。 */
const MOBILE_WIDTH = 390;
/** 手机高度。 */
const MOBILE_HEIGHT = 844;

/** 前端仓根（`frontend/`）。 */
const FRONTEND_ROOT = join(__dirname, '..');

/**
 * **库级修法的最低版本**（issue #441）。
 *
 * 逐版本核过 `es/layout/components/SiderMenu/style/index.js`：
 * 3.1.14-7 / 3.1.15-1 / -2 / -3 **没有**那条 `position: fixed`；
 * 3.1.15-4 / -5 / 3.1.16-2 **有**。
 */
const MIN_FIXED_VERSION = '3.1.15-4';

/**
 * 一条**不含**「首页」的 Web 端菜单（= 后端 `client='pc'` 的真实样子）。
 *
 * ⚠️ 菜单不能是空的：ProLayout 在 `menuData` 为空时会**不渲染**移动端那个
 *    「打开侧栏」的按钮（`suppressSiderWhenMenuEmpty`）⇒ 用例点不开抽屉。
 */
const pcMenuTree: MenuNode[] = [
  {
    id: 339,
    parent_id: null,
    name: '项目管理',
    type: 1,
    order: 1,
    route_path: '/module_pm_project/pm_project',
    title: '项目管理',
    permission: null,
    status: 0,
    hidden: false,
    children: [],
  },
];

/** 后端 `current/info` 的成功信封。 */
function currentUserResponse(menus: MenuNode[]) {
  return {
    code: 0,
    msg: '成功',
    data: {
      id: 1,
      username: 'admin',
      name: '管理员',
      status: 0,
      is_superuser: true,
      role_ids: [],
      roles: [],
      menus,
    },
    status_code: 200,
    success: true,
  };
}

/**
 * 装好受控页面并**点开移动端的侧栏抽屉**。
 *
 * ⚠️ home 页（`/app/home`）现在是 **PM 工作台**（issue #539）⇒ 它会发三个 list
 *   请求 ⇒ 这里打桩掉（⇒ 不打真后端 · 不 401）。
 * @param page Playwright 页面。
 */
async function openMobileDrawer(page: import('@playwright/test').Page) {
  await page.setViewportSize({
    width: MOBILE_WIDTH,
    height: MOBILE_HEIGHT,
  });

  await page.route('**/api/v1/system/user/current/info', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(currentUserResponse(pcMenuTree)),
    }),
  );
  // ⭐ issue #539：home 页就是 PM 工作台 ⇒ 它会发三个 list 请求 ⇒ 打桩（不 401）
  await mockPmWorkbenchLists(page);
  await seedAuthState(page);

  await page.goto('/app/home');
  await waitForApp(page);

  // 窄屏下 ProLayout 才会渲染那个「打开侧栏」的按钮（宽屏下它压根不存在）
  const toggle = page.locator('.ant-pro-global-header-collapsed-button');
  await toggle.waitFor({ state: 'visible', timeout: 30_000 });
  await toggle.click();

  const drawer = page.locator('.ant-pro-drawer-sider-root');
  /*
   * ⚠️ **先断这个类在不在**。
   *
   * `ant-pro-drawer-sider-root` 是 pro-components **3.1.15-4 才加的**
   * （旧版本的 Drawer 连 `rootClassName` 都没传）⇒
   * 这个类不在 ⇒ 库级修法（`position: fixed`）压根没生效。
   */
  await expect(
    drawer,
    '抽屉根节点上少了 `.ant-pro-drawer-sider-root` ⇒ pro-components 版本太老（< 3.1.15-4），库级修法没生效',
  ).toHaveCount(1, { timeout: 15_000 });
  await drawer.waitFor({ state: 'visible', timeout: 30_000 });
  // 抽屉是开着的（不是「关着但残留」）
  await expect(drawer).toHaveClass(/ant-drawer-open/);

  /*
   * ⚠️ **等抽屉的滑入动画结束**。
   *
   * 抽屉是滑进来的（面板从左边滑入、遮罩层淡入）⇒ 动画没结束就量的话：
   * - 面板还在视口左边（`x < 0`）⇒ 量到的位置是假的；
   * - 遮罩层还在淡入（`opacity < 1`）⇒ 「压暗了没有」量不准。
   *
   * 判据：**面板左边贴到 x = 0**（滑到位了）。
   */
  await expect
    .poll(
      async () => {
        const box = await page
          .locator('.ant-pro-drawer-sider-root .ant-drawer-section')
          .boundingBox();
        return box ? Math.round(box.x) : -999;
      },
      { timeout: 15_000, intervals: [100, 100, 100, 100, 100] },
    )
    .toBe(0);

  // 侧栏里的菜单项也渲染出来了（截图留档要好看 ⇒ 等它）
  await expect(
    page.locator('.ant-pro-drawer-sider-root .ant-menu-item').first(),
  ).toBeVisible({ timeout: 15_000 });

  return drawer;
}

/**
 * 把 `rgb()/rgba()` 拆成 `{r, g, b, a}`（`a` 缺省是 1）。
 *
 * @param color 计算出来的 `background-color`。
 */
function parseColor(color: string): {
  r: number;
  g: number;
  b: number;
  a: number;
} {
  const nums = color.match(/[\d.]+/g)?.map(Number) ?? [];
  const [r = 0, g = 0, b = 0, a = 1] = nums;
  return { r, g, b, a };
}

/**
 * 把 `3.1.15-4` 这种版本拆成可比较的元组。
 *
 * ⚠️ npm 的 semver 把 `3.1.15-4` 当成 **`3.1.15` 的第 4 个预发布** ⇒
 *    `3.1.15-4 < 3.1.15-9 < 3.1.16-2`（这正是我们要的顺序）。
 * @param version 版本号。
 */
function parseVersion(version: string): [number, number, number, number] {
  const [core, pre = '0'] = version.split('-');
  const parts = core.split('.').map((p) => Number(p) || 0);
  const [major = 0, minor = 0, patch = 0] = parts;
  return [major, minor, patch, Number(pre) || 0];
}

/**
 * 版本比较：`a >= b` 吗？
 * @param a 左边的版本。
 * @param b 右边的版本。
 */
function versionGte(a: string, b: string): boolean {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < 4; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l !== r) return l > r;
  }
  return true;
}

test.describe('移动端侧栏抽屉的遮罩层（issue #441）', () => {
  test('窄屏点开侧栏：抽屉是 fixed、遮罩层铺满视口且压暗底层、侧栏不透明且盖在遮罩层之上', async ({
    page,
  }, testInfo) => {
    const drawer = await openMobileDrawer(page);

    // ① **库级修法在位**：抽屉根节点是 `position: fixed`（不是 absolute）
    //
    //    旧版本（3.1.14-7）这里是 `absolute` ⇒ 遮罩层会跟着内容跑。
    const position = await drawer.evaluate(
      (el) => getComputedStyle(el).position,
    );
    expect(
      position,
      '抽屉根节点不是 position:fixed ⇒ 遮罩层会跟着内容滚走（上游 #11597）',
    ).toBe('fixed');

    // ② **遮罩层铺满整个视口**（不透明地压住底层）
    const mask = drawer.locator('.ant-drawer-mask');
    await expect(mask).toBeVisible();

    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const maskBox = (await mask.boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    expect(Math.round(maskBox.x)).toBe(0);
    expect(Math.round(maskBox.y)).toBe(0);
    expect(Math.round(maskBox.width)).toBe(viewport?.width ?? 0);
    expect(Math.round(maskBox.height)).toBe(viewport?.height ?? 0);

    // 遮罩层**淡入完了**（否则「压暗了没有」量不准）
    const maskOpacity = await mask.evaluate(
      (el) => getComputedStyle(el).opacity,
    );
    expect(Number(maskOpacity), '遮罩层还在淡入').toBe(1);

    // ③ **遮罩层不是透明的**（alpha > 0 ⇒ 底层被压暗）
    const maskBg = await mask.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(
      parseColor(maskBg).a,
      `遮罩层是透明的（${maskBg}）⇒ 底层根本没被压暗`,
    ).toBeGreaterThan(0);

    // ④ **侧栏不透明**：抽屉面板自己的底色是实的（alpha = 1）
    const panel = drawer.locator('.ant-drawer-section');
    await expect(panel).toBeVisible();
    const panelBg = await panel.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(
      parseColor(panelBg).a,
      `侧栏面板是透明的（${panelBg}）⇒ 和底层混在一起`,
    ).toBe(1);

    // ⑤ **侧栏盖在遮罩层之上**（不是被遮罩层压住）：
    //    在面板内取一点，看**最上面**的那个元素是谁。
    const topmostInPanel = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return {
        inDrawer: !!el?.closest('.ant-pro-drawer-sider-root'),
        inMask: !!el?.closest('.ant-drawer-mask'),
        tag: el?.tagName ?? null,
        cls:
          (el as HTMLElement | null)?.className?.toString().slice(0, 80) ??
          null,
      };
    }, { x: 100, y: 300 });
    expect(
      topmostInPanel.inDrawer,
      `侧栏面板上面压着的不是抽屉自己的东西（${JSON.stringify(topmostInPanel)}）`,
    ).toBe(true);
    expect(
      topmostInPanel.inMask,
      `遮罩层盖在了侧栏上面 ⇒ 侧栏看着是「透明的、和底层混在一起」（${JSON.stringify(topmostInPanel)}）`,
    ).toBe(false);

    // ⑥ **遮罩层压住底层**：面板右侧（底层露出来的那一块）最上面的元素是遮罩层
    const topmostOutside = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return {
        inMask: !!el?.closest('.ant-drawer-mask'),
        cls:
          (el as HTMLElement | null)?.className?.toString().slice(0, 80) ?? null,
      };
    }, { x: 320, y: 400 });
    expect(
      topmostOutside.inMask,
      `底层没有被遮罩层盖住（${JSON.stringify(topmostOutside)}）`,
    ).toBe(true);

    // 📌 截图留档（进 PR 正文 / artifacts）
    const shot = await page.screenshot({ path: testInfo.outputPath('drawer.png') });
    await testInfo.attach('移动端侧栏抽屉（窄屏 390×844）', {
      body: shot,
      contentType: 'image/png',
    });
  });

  test('窄屏下底层页面滚动时，遮罩层与侧栏**不跟着跑**', async ({ page }) => {
    const drawer = await openMobileDrawer(page);
    const viewport = page.viewportSize();

    // ① 抽屉开着的时候，**底层被锁住**了
    //    （pro-components ≥ 3.1.15-9 的 body 滚动锁；旧版本没有）
    const locked = await page.evaluate(() => ({
      bodyOverflow: document.body.style.overflow,
    }));
    expect(
      locked.bodyOverflow,
      '抽屉开着时底层没被锁住 ⇒ 手机上一划底层就跟着跑',
    ).toBe('hidden');

    /*
     * ② **把滚动锁解掉、并给文档加一段可滚动的高度** ⇒ 再滚一次。
     *
     * ⚠️ 这一步是**故意**把新版本给的「滚动锁」拿掉 ⇒ 只剩
     *    `position: fixed` 这一个变量 ⇒ 断言测的就是**库级修法本身**：
     *    旧版本（absolute）在这里会跟着文档滚走 ⇒ 遮罩层失效。
     */
    await page.evaluate(() => {
      document.body.style.overflow = 'visible';
      const spacer = document.createElement('div');
      spacer.id = 'e2e-scroll-spacer';
      spacer.style.height = '2000px';
      document.body.appendChild(spacer);
    });
    await page.waitForTimeout(300);

    const scrolled = await page.evaluate(() => {
      window.scrollTo(0, 600);
      return {
        scrollY: window.scrollY,
        docScrollH: document.documentElement.scrollHeight,
        docClientH: document.documentElement.clientHeight,
      };
    });
    expect(
      scrolled.scrollY,
      `文档没滚动起来（scrollHeight=${scrolled.docScrollH} / clientHeight=${scrolled.docClientH}）⇒ 这条用例什么也没验到`,
    ).toBeGreaterThan(0);

    // ③ 抽屉与遮罩层**仍然钉在视口上**（不跟着文档跑）
    const box = (await drawer.boundingBox()) ?? {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    expect(
      Math.round(box.y),
      `抽屉跟着文档滚走了（top=${box.y}）⇒ 遮罩层失效（上游 #11597）`,
    ).toBe(0);
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(viewport?.width ?? 0);
    expect(Math.round(box.height)).toBe(viewport?.height ?? 0);

    // ④ 遮罩层也一样（还在视口上、还铺满）
    const maskBox =
      (await drawer.locator('.ant-drawer-mask').boundingBox()) ??
      ({} as { x: number; y: number; width: number; height: number });
    expect(
      Math.round(maskBox.y),
      `遮罩层跟着文档滚走了（top=${maskBox.y}）`,
    ).toBe(0);
    expect(Math.round(maskBox.x)).toBe(0);
    expect(Math.round(maskBox.width)).toBe(viewport?.width ?? 0);
    expect(Math.round(maskBox.height)).toBe(viewport?.height ?? 0);

    // 📌 截图留档（滚到底之后的状态）
    await page.screenshot({
      path: 'e2e-out/screenshots/mobile-drawer-mask-scrolled.png',
    });
  });

  test('依赖守卫：版本范围 / lock 里的每个实例 / 库里的那条 position:fixed 都要到位', async () => {
    // ① `frontend/package.json` 的版本范围能解析到 ≥ 3.1.15-4
    //
    //    ⚠️ 只改 lock 不算数 —— `^3.1.14-2` 根本解析不到 3.1.15+。
    const pkg = JSON.parse(
      readFileSync(join(FRONTEND_ROOT, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    const range = pkg.dependencies['@ant-design/pro-components'];
    expect(range, 'package.json 里没有 @ant-design/pro-components').toBeTruthy();
    // 范围里写的是「下界」，把前缀（^ / ~ / >=）剥掉再比
    const rangeBase = (range ?? '').replace(/^[\^~>=<\s]+/, '');
    expect(
      versionGte(rangeBase, MIN_FIXED_VERSION),
      `package.json 的版本范围是 ${range} ⇒ 解析不到 ≥ ${MIN_FIXED_VERSION}（遮罩层的库级修法拿不到）`,
    ).toBe(true);

    // ② `frontend/package-lock.json` 里**每一个** pro-components 实例都 ≥ 3.1.15-4
    //
    //    ⚠️ 「顶层新、嵌套旧」⇒ 实际被加载的是嵌套那份 ⇒ 遮罩层照样不生效。
    const lock = JSON.parse(
      readFileSync(join(FRONTEND_ROOT, 'package-lock.json'), 'utf8'),
    ) as {
      packages: Record<string, { version?: string }>;
    };
    const instances = Object.entries(lock.packages)
      .filter(([key]) =>
        key.endsWith('node_modules/@ant-design/pro-components'),
      )
      .map(([key, value]) => ({ key, version: value.version ?? '' }));
    expect(
      instances.length,
      'package-lock.json 里一个 pro-components 实例都没有',
    ).toBeGreaterThan(0);
    for (const instance of instances) {
      expect(
        versionGte(instance.version, MIN_FIXED_VERSION),
        `lock 里的 ${instance.key} 是 ${instance.version} ⇒ 低于 ${MIN_FIXED_VERSION}`,
      ).toBe(true);
    }

    // ③ 装出来的那份库的样式文件里**真的有**那条 `position: 'fixed'`
    const stylePath = join(
      FRONTEND_ROOT,
      'node_modules/@ant-design/pro-components/es/layout/components/SiderMenu/style/index.js',
    );
    expect(
      existsSync(stylePath),
      'node_modules 里没有 @ant-design/pro-components ⇒ 没法逐字节核',
    ).toBe(true);
    const style = readFileSync(stylePath, 'utf8');
    expect(
      /drawer-sider-root\$\{token\.antCls\}-drawer-inline`\]\s*:\s*\{\s*position:\s*'fixed'/.test(
        style,
      ),
      '装出来的库里没有那条 `.ant-pro-drawer-sider-root.ant-drawer-inline { position: fixed }`',
    ).toBe(true);

    // 把核到的结果打出来（PR 正文里逐个列版本与文件路径用的就是它）
    console.log(
      '[依赖守卫]',
      JSON.stringify(
        {
          范围: range,
          lock里的实例: instances,
          逐字节核到的文件: stylePath,
        },
        null,
        2,
      ),
    );
  });
});
