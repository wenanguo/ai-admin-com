/**
 * **项目状态推进弹窗**的测试（issue #436 · Phase 1）。
 *
 * 钉死五件事：
 *
 * 1. 目标状态候选**来自字典** `module_pm_project_status`（前端不造状态码常量）；
 * 2. **当前状态那一个选项 disabled**（纯 UX：别让人白点一次必然失败）；
 * 3. 变更原因 **≤256 字**（超出 ⇒ 校验报错，不提交）；
 * 4. 提交调 **`transitionProject(id, { status_code, reason })`**
 *    （**不是** `updateProject`）—— 断言入参；
 * 5. 后端说「**状态未变化**」⇒ **弹窗不关闭** + **有提示** + **不触发 onSuccess**；
 *    成功 ⇒ 触发 `onSuccess` + 关闭弹窗。
 *
 * ⚠️ **为什么是浏览器模式**：要量的是**真实 DOM**（下拉选项的 disabled 类名、
 *    弹窗关没关），jsdom 没有布局引擎 ⇒ 本仓的 vitest 跑的是 browser mode。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { useState } from 'react';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import ProjectTransitionModal from './ProjectTransitionModal';

const mocks = vi.hoisted(() => ({
  transitionProject: vi.fn(),
  getDictDataByType: vi.fn(),
  hasPermission: vi.fn<(code: string) => boolean>(),
  /** 提示（getMessage 的三个方法） */
  warning: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

vi.mock('@/services/api/pm/project', () => ({
  transitionProject: mocks.transitionProject,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

// 提示走 getMessage（**不是**静态 message API）⇒ 这里换成可控的双桩
vi.mock('@/utils/appMessage', () => ({
  getMessage: () => ({
    warning: mocks.warning,
    error: mocks.error,
    success: mocks.success,
  }),
}));

/** 状态字典（线上码 = 提交给后端的 value） */
const STATUS_DICT = [
  { dict_label: '规划中', dict_value: 'planning' },
  { dict_label: '进行中', dict_value: 'in_progress' },
  { dict_label: '已完成', dict_value: 'completed' },
];

/* -------------------------------------------------------------------------- */
/* 定位小工具                                                                  */
/* -------------------------------------------------------------------------- */

/** 弹窗里的表单项（按 label 文案**精确**匹配）。 */
function formItem(label: string): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
    ).find(
      (item) => item.querySelector('label')?.textContent?.trim() === label,
    ) ?? null
  );
}

/** 等弹窗真的挂上（ModalForm 是 portal 渲染的 ⇒ 看 document）。 */
async function waitForModal(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(formItem('目标状态')).toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/* -------------------------------------------------------------------------- */
/* 「能不能安全点」的判定（issue #516 的核心）                                  */
/* -------------------------------------------------------------------------- */

/**
 * rc-motion 的**动效类名**（与 `tests/modal-submit.ts` 同一口径）。
 *
 * ⚠️ antd 的弹窗入场/离场是 **CSS 动效**（`ant-zoom-appear*` / `ant-zoom-leave*`）
 *    ⇒ 动效期间元素盒子**每帧都在变** ⇒ Playwright 的可操作性检查
 *    （要求「连续两帧盒子不变」，而那两帧是用 **rAF** 采的）过不去。
 */
const MOTION_CLASS = /(?:^|-)(appear|enter|leave)(?:-|$)/;

/**
 * rc-motion 的**「准备态」**（`-prepare`）—— 动画**还没开始**。
 *
 * ⚠️ rc-motion 挂载时先加 `-prepare`，靠 **rAF** 在下一帧换成 `-active`
 *    （动画才真正开始）⇒ **浏览器不出帧时它永远停在准备态**。
 *    而准备态里元素**已经在最终位置、不动**
 *    （`.ant-zoom-appear-prepare { transform: none }`）⇒ 点下去照样点得准。
 */
const PREPARE_CLASS = /-(?:appear|enter)-prepare$/;

/**
 * 「准备态」卡住这么久 ⇒ 认定「动画永远不会开始」（浏览器压根不出帧）。
 *
 * ⚠️ 这个阈值只影响「**什么时候**放行」，不影响「**放不放行**」：
 *    准备态里元素本来就在最终位置 ⇒ 点下去照样点得准。
 */
const PREPARE_STALE_MS = 2_000;

/** 睡一会儿（等的是「状态」，这个只是轮询间隔，不是「多等一会儿」） */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 元素的盒子（取整，免得亚像素抖动被当成「在动」；看不见 ⇒ null） */
function boxOf(el: Element): string | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  return `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(
    rect.width,
  )},${Math.round(rect.height)}`;
}

/**
 * 等弹窗的**入场动效结束** —— 等的是**状态**，不是时间（issue #516）。
 *
 * ⚠️ **为什么必须等**（本文件既有 flaky 的根因）：
 *   1. 弹窗入场是 **CSS 动效**，由 **rAF / 合成器出帧**推进；
 *      本仓跑的是 **browser mode（headless Chromium）** ⇒ **出帧会被节流**
 *      （实测：机器一忙时动效能卡在「准备态 / 离场开始态」**十几秒**不动）
 *      ⇒ 动效耗时从几百毫秒到十几秒不等（机器越忙越久）。
 *   2. 动效没结束就点下拉 ⇒ 弹窗还在缩放 ⇒ **点下去会点偏**
 *      ⇒ 而 Playwright 的「元素必须稳定」判定又是用 **rAF 连采两帧**做的
 *      ⇒ 帧来得慢时它就一直挂着 ⇒ 用例被 vitest 的 15s 用例超时打死
 *      （实测失败形态：`Error: Test timed out in 15000ms while waiting for click.`）。
 *
 * ⚠️ **为什么这里不直接用共享助手 `@root/tests/modal-submit`**：
 *    那个助手的「还在动」判据是「**动效类被摘掉**」⇒ 它其实在等
 *    「**浏览器出帧把 CSS 动画跑完**」⇒ 浏览器不出帧时**永远达不成**
 *    （issue #517 已把这条记进仓里的 note）⇒ 本文件**另写一份本地判定**，
 *    ⛔ **不改共享助手**（那是别的测试文件也在用的公共语义 ⇒ 越界）。
 */
async function waitForModalSettled(timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout;
  // 「准备态」是从什么时候开始的（同一个弹窗算同一段）
  let prepareSince: number | null = null;
  let prepareModal: Element | null = null;

  for (;;) {
    const modal = document.querySelector('.ant-modal');
    if (modal) {
      const classes = [...modal.classList];
      const preparing = classes.some((name) => PREPARE_CLASS.test(name));
      const animating = classes.some((name) => MOTION_CLASS.test(name));
      const now = Date.now();

      if (preparing) {
        // ⚠️ **准备态先按住**：下一帧动画就要开始、弹窗就要缩放 ⇒ 此刻不能点
        if (prepareModal !== modal) {
          prepareModal = modal;
          prepareSince = now;
        }
        // ⚠️ **一直卡在准备态** ⇒ 动画永远不会开始 ⇒ 弹窗停在最终位置、不动
        //    ⇒ 可以点（这是「浏览器不出帧」时唯一能放行的窗口）
        if (now - (prepareSince ?? now) >= PREPARE_STALE_MS) return;
      } else if (!animating) {
        // 没有动效类了 ⇒ 入场/离场都结束了
        return;
      }
    }
    if (Date.now() >= deadline) {
      throw new Error(`等了 ${timeout}ms，弹窗的入场动效还没结束（此刻不能点）`);
    }
    await sleep(30);
  }
}

/** 弹窗里的「确定」按钮（按文案找；antd 会在两个汉字之间插空格 ⇒ 「确 认」） */
function findConfirmButton(
  scope: ParentNode = document,
): HTMLButtonElement | null {
  for (const button of scope.querySelectorAll<HTMLButtonElement>('button')) {
    if (/确\s*认/.test(button.textContent ?? '')) return button;
  }
  return null;
}

/**
 * 等「确定」按钮可以安全点 —— **等的是「按钮不动了」，不是「入场动画跑完了」**。
 *
 * ## 判据（与动画无关，与「点得准」有关）
 *
 * 1. 按钮**在 footer 里**（⇒ 点到的是最终那个节点，不是 inline 的那个）；
 * 2. 按钮**没被禁用**（⇒ 点下去真的会提交）；
 * 3. 按钮的**盒子不再变**（⇒ 弹窗不在缩放 ⇒ 这一下点得准）。
 *
 * ⚠️ **「准备态」先按住**（`PREPARE_STALE_MS` 之后才放行）：准备态里按钮
 *    已经在最终位置、盒子恒定 ⇒ 只看「盒子不变」会**误判成可以点**，
 *    而下一帧动画就要开始、按钮要缩放 ⇒ 点了会点偏。
 *
 * ⛔ **没有**加长超时、**没有**加重试、**没有**放松任何既有断言。
 */
async function waitForConfirmClickable(timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout;
  let lastBox: string | null = null;
  let prepareSince: number | null = null;
  let prepareModal: Element | null = null;

  for (;;) {
    const button = findConfirmButton();
    const inFooter = Boolean(button?.closest('.ant-modal-footer'));
    const enabled = button ? !button.disabled : false;
    const box = button ? boxOf(button) : null;
    const modal = button?.closest('.ant-modal') ?? null;
    const classes = modal ? [...modal.classList] : [];
    const preparing = classes.some((name) => PREPARE_CLASS.test(name));
    const animating = classes.some((name) => MOTION_CLASS.test(name));
    const now = Date.now();

    if (button && inFooter && enabled && box !== null) {
      if (preparing) {
        // 准备态先按住（见 `waitForModalSettled` 的同一套口径）
        if (prepareModal !== modal) {
          prepareModal = modal;
          prepareSince = now;
        }
        if (now - (prepareSince ?? now) >= PREPARE_STALE_MS) return;
        lastBox = null;
      } else if (!animating) {
        // 动效结束了 ⇒ 盒子连续两次采样一样 ⇒ 它真的停下来了
        if (box === lastBox) return;
        lastBox = box;
      } else {
        // 动画在跑 ⇒ 盒子每帧都在变 ⇒ 不放行
        lastBox = null;
      }
    } else {
      lastBox = null;
    }

    if (now >= deadline) {
      throw new Error(`等了 ${timeout}ms，「确定」按钮仍然不能点`);
    }
    await sleep(30);
  }
}

/**
 * 点「确定」。
 *
 * ⚠️ **为什么用 `force: true`**：Playwright 的 `click()` 的 actionability 里
 *    有一条「**元素必须稳定**」，而「稳定」是**用 rAF 连采两帧**判定的
 *    ⇒ **浏览器不出帧/帧来得慢时这一关永远过不去** ⇒ `click()` 一直挂着
 *    ⇒ 用例被 `testTimeout(15s)` 打死（实测失败形态：
 *    `Error: Test timed out in 15000ms while waiting for click.`）。
 *    `force` 只**跳过 actionability 检查**；点击本身**仍是真·鼠标点击**
 *    （照样走 hit-test 与事件派发）⇒ 既有断言的真实性不受影响。
 *    ⇒ 「稳不稳」由**我们自己**的 `waitForConfirmClickable()` 判（不依赖 rAF）。
 */
async function clickConfirm(): Promise<void> {
  await waitForConfirmClickable();
  await page.getByRole('button', { name: /确\s*[定认]/ }).click({
    force: true,
    timeout: 30_000,
  });
}

/** 当前打开的下拉里的选项（按文案找）。 */
function dropdownOption(text: string): HTMLElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
    ),
  ).find((option) => option.textContent?.trim() === text);
}

/** 打开「目标状态」下拉。 */
async function openStatusDropdown(): Promise<void> {
  const item = formItem('目标状态');
  expect(item, '要能找到表单项「目标状态」').toBeTruthy();
  // ⚠️ **等下拉输入框出现**（不是放宽断言）：
  //    #441 把 `@ant-design/pro-components` 升到 3.1.15-9 后，`ProFormSelect`
  //    要等 `request`（字典）回来才把 Select 连同它的输入框渲染出来
  //    ⇒ 弹窗刚挂上时「目标状态」那一项里**还没有** input
  //    ⇒ 立刻断言会随机红 ⇒ 这里改成「等它出现」（仍然必须出现）。
  const input = await vi.waitFor(() => {
    const el = item?.querySelector<HTMLInputElement>('input[role="combobox"]');
    expect(el, '「目标状态」里要有下拉输入框').toBeTruthy();
    return el as HTMLInputElement;
  }, { timeout: 10_000 });
  // ⚠️ **按 role 定位，不碰 DOM id**（issue #453）：
  //    #441 把 pro-components 升到 3.1.15-9 ⇒ 它拿 `nanoid()`（= crypto.randomUUID()）
  //    当作 antd `<Form name>` ⇒ antd 用它拼字段 id（`<uuid>_status_code`）
  //    ⇒ DOM id 每次渲染都不同 ⇒ 任何「按 id 拼 CSS」的定位都绑在 uuid 上。
  //    ⇒ 这里用 `page.getByRole('combobox')`（= `internal:role=combobox`）⇒ 与 uuid 无关。
  const combo = page.getByRole('combobox');
  // 当场断言 role 命中的**就是**「目标状态」那个下拉输入框（定位歪了立刻炸）
  expect(
    combo.element(),
    '弹窗里唯一的 combobox 就是「目标状态」的下拉输入框',
  ).toBe(input);
  // ⚠️ **等弹窗的入场动效结束再点**（issue #516 的根因之一）：
  //    动效没结束 ⇒ 元素盒子每帧都在变 ⇒ Playwright 的「稳定」检查（连续两帧
  //    rAF 盒子不变）永远过不去 ⇒ 一直点不动 ⇒ 用例被 15s 用例超时打死。
  await waitForModalSettled();
  // ⚠️ 用 Playwright 的 click（antd v6 的下拉靠 pointer 事件打开，
  //    DOM 层的 `.click()` 打开不了）
  // ⚠️ **force: true** ⇒ 跳过 Playwright 的「元素必须稳定」（rAF 连采两帧）
  //    这一关 ⇒ 帧来得慢时不会挂死；「稳不稳」由上面 `waitForModalSettled()`
  //    自己判（不依赖 rAF）。
  await combo.click({ force: true, timeout: 20_000 });

  await vi.waitFor(
    () => {
      expect(
        document.querySelector(
          '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
        ),
        '下拉要打开',
      ).toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/**
 * 等「因」：远程候选（字典）真的被请求了（issue #516）。
 *
 * ⚠️ 候选是 `ProFormSelect` 把**字典接口的返回值**渲染出来的 ⇒
 *    「候选什么时候回来」**不由测试决定** ⇒ 先等「因」再等「果」，
 *    失败时能直接看出是「候选没来」还是「候选来了但没渲染」。
 */
async function waitForDictRequested(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(
        mocks.getDictDataByType,
        '远程候选（字典）没被请求 ⇒ 下拉里不会有候选',
      ).toHaveBeenCalled();
    },
    { timeout: 10_000 },
  );
}

/**
 * 在「目标状态」下拉里选一项（**选完不等下拉关闭**）。
 *
 * ⚠️ 「下拉关没关」单独拆出去（`waitForDropdownClosed`）⇒
 *    因为**关下拉**这件事本身要等**离场动效结束**（⇒ 依赖浏览器出帧）
 *    ⇒ 「浏览器不出帧」的回归用例不能等它（那条用例要证明的是
 *    **点得准**，不是「等得到离场动画结束」）。
 */
async function selectStatusOption(text: string): Promise<void> {
  await openStatusDropdown();
  // ⚠️ **先等「因」**
  await waitForDictRequested();
  // ⚠️ **再等「果」**：候选真的渲染出来了
  //    （预算沿用仓库惯例 `{ timeout: 10_000 }`，**不是** `vi.waitFor` 的默认 1s）。
  await vi.waitFor(
    () => {
      expect(dropdownOption(text), `下拉里要有「${text}」`).toBeTruthy();
    },
    { timeout: 10_000 },
  );
  // ⚠️ **DOM 层的 click，不碰 DOM id**（issue #453）：
  //    antd 的候选项（`.ant-select-item-option`）的 id 也带 uuid 前缀
  //    ⇒ 之前的 `page.elementLocator(候选项)` 是「按 id 拼 CSS」的定位 ⇒ 删掉。
  //    这里打的是**上面当场断言过的那一个可见候选** ⇒ 与 DOM id 无关。
  const option = dropdownOption(text) as HTMLElement;
  expect(option, `下拉里要有「${text}」这个候选`).toBeTruthy();
  option.click();
  // ⚠️ **等「果」：选中真的生效**（antd v6 把选中的 label 渲染在
  //    `.ant-select-content-value` 里 ⇒ 它变了才说明表单的值真的变了）。
  await vi.waitFor(
    () => {
      expect(
        formItem('目标状态')
          ?.querySelector('.ant-select-content-value')
          ?.textContent?.trim(),
        `「${text}」要真的被选中`,
      ).toBe(text);
    },
    { timeout: 10_000 },
  );
}

/**
 * 下拉是不是「**已经关了**」（**不依赖浏览器出帧** · issue #516）。
 *
 * ⚠️ **为什么不能等「`-hidden` 类出现」**：
 *    `-hidden` 是 rc-trigger 在**离场动效结束之后**才加的（`leavedClassName`）
 *    ⇒ 离场动效是 **CSS animation** ⇒ 它要等**浏览器出帧**才跑得完
 *    ⇒ 机器一忙时 rAF 的回调能推迟好几秒（实测：离场动效卡在
 *    `ant-slide-up-leave ant-slide-up-leave-start` 超过 10 秒）
 *    ⇒ 那个类一直不出现 ⇒ 既有 flaky 的失败形态：
 *    `AssertionError: 选完下拉要关: expected <div …> to be falsy`。
 *
 * ⚠️ **这里等的是「浮层已经不可交互」** —— 这才是「下拉关了」对测试的意义
 *    （下拉不能挡住后面的点击）：
 *    1. 浮层不在文档里了 ⇒ 关了；
 *    2. 浮层带 `-hidden` 类 ⇒ 离场动效结束 ⇒ 关了；
 *    3. 离场动效**正在跑** ⇒ rc-trigger 已经**同步**把浮层设成
 *       `pointer-events: none` ⇒ 它已经不可交互 ⇒ 对用户就是「关掉了」
 *       （而这一步是 rc-trigger 在 React 提交里做的 ⇒ **不依赖出帧**），
 *       同时 antd 自己也把 combobox 的 `aria-expanded` 改成了 `false`。
 */
function isDropdownClosed(): boolean {
  const dropdown = document.querySelector('.ant-select-dropdown');
  if (!dropdown) return true;
  if (dropdown.classList.contains('ant-select-dropdown-hidden')) return true;
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
  const antdSaysClosed = input?.getAttribute('aria-expanded') !== 'true';
  return antdSaysClosed && getComputedStyle(dropdown).pointerEvents === 'none';
}

/** 等「果」：下拉真的关掉了（**帧无关**）。 */
async function waitForDropdownClosed(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(isDropdownClosed(), '选完下拉要关').toBe(true);
    },
    { timeout: 10_000 },
  );
}

/**
 * 等「弹窗真的在关闭」（**不依赖浏览器出帧** · issue #516）。
 *
 * ⚠️ **为什么不等「`.ant-modal` 从 DOM 里消失」**：
 *    弹窗的离场也是 **CSS 动效**（`ant-zoom-leave`）⇒ 浏览器不出帧时它
 *    卡在「离场开始态」（实测：`.ant-modal` 一直留在 DOM 里、连
 *    `opacity` 都还是 1）⇒ 等「消失」就要等浏览器出帧 ⇒ 机器一忙就红。
 *
 * ⚠️ **这里等的是组件自己的关闭契约**：
 *    ① `onOpenChange(false)` —— 组件把 `open` 改成 false（**帧无关**）；
 *    ② 弹窗已经在撤（带离场动效类）或者已经撤掉了
 *       —— 「撤」是 antd/rc-motion 的事，「撤完了」才是浏览器出帧的事。
 */
async function waitForModalClosing(
  onOpenChange: ReturnType<typeof vi.fn>,
): Promise<void> {
  await vi.waitFor(
    () => {
      // ① 组件把 `open` 改成 false（组件的关闭契约）
      expect(onOpenChange, '成功后要收到 onOpenChange(false)').toHaveBeenCalledWith(
        false,
      );
      // ② 弹窗已经在离场，或者已经撤掉了
      const modal = document.querySelector('.ant-modal');
      const leaving = modal
        ? [...modal.classList].some((name) => /leave(?:-|$)/.test(name))
        : false;
      expect(leaving || !modal, '成功后弹窗要关闭（已经在离场，或已经撤掉了）')
        .toBe(true);
    },
    { timeout: 10_000 },
  );
}

/** 在「目标状态」下拉里选一项（并等下拉关上）。 */
async function pickStatus(text: string): Promise<void> {
  await selectStatusOption(text);
  await waitForDropdownClosed();
}

/**
 * 直接给文本域赋值（**绕过浏览器的 maxlength 限制**）。
 *
 * ⚠️ 为什么要绕：文本域上**有** `maxLength=256`（真人根本打不出 256 字以上）
 *    ⇒ 要验「校验规则拦得住超长值」，只能用原生 setter 直接塞值 + 派发 input 事件
 *    （React 的 onChange 会收到完整的 300 字）。
 */
async function setTextareaValue(
  textarea: HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(
    () => {
      expect(textarea.value.length).toBe(value.length);
    },
    { timeout: 10_000 },
  );
}

/** 被推进的项目（当前状态 = 规划中） */
const RECORD = {
  id: 7,
  code: 'AIPM-CORE',
  name: 'AIPM 核心项目',
  status_code: 'planning',
} as never;

/**
 * 测试用的弹窗外壳。
 *
 * ⚠️ **为什么要自己管 `open`**：`ModalForm` 的 `open` 是**受控**的
 *    （ProComponents 内部 `useControlledState`）⇒ 父组件不改 `open`，
 *    弹窗就**不会关**（真实的列表页也是父组件管 `open` 的）。
 */
function Harness({
  onSuccess,
  onOpenChange,
}: {
  onSuccess?: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <ProjectTransitionModal
      open={open}
      record={RECORD}
      onOpenChange={(next) => {
        onOpenChange?.(next);
        setOpen(next);
      }}
      onSuccess={onSuccess}
    />
  );
}

/** 渲染弹窗 */
async function renderModal(onSuccess = vi.fn()) {
  const onOpenChange = vi.fn();
  const result = await render(
    <Harness onSuccess={onSuccess} onOpenChange={onOpenChange} />,
  );
  await waitForModal();
  return { ...result, onSuccess, onOpenChange };
}

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('项目状态推进弹窗（issue #436）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_status' ? STATUS_DICT : [],
    }));
    mocks.transitionProject.mockResolvedValue({
      data: { ...(RECORD as object), status_code: 'in_progress' },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('目标状态候选来自字典；当前状态那一个 disabled', async () => {
    await renderModal();

    await openStatusDropdown();

    // 字典里的三项都在（显示文本是 dict_label）
    expect(dropdownOption('规划中'), '要有「规划中」').toBeTruthy();
    expect(dropdownOption('进行中'), '要有「进行中」').toBeTruthy();
    expect(dropdownOption('已完成'), '要有「已完成」').toBeTruthy();

    // ⚠️ 当前状态（规划中）disabled —— 纯 UX
    expect(
      dropdownOption('规划中')?.className ?? '',
      '当前状态那一项要 disabled',
    ).toContain('option-disabled');
    // 别的状态**不** disabled（前端不造迁移矩阵）
    expect(
      dropdownOption('进行中')?.className ?? '',
      '别的状态不该 disabled',
    ).not.toContain('option-disabled');
  });

  it('变更原因超过 256 字 ⇒ 校验报错，不提交', async () => {
    const { onSuccess } = await renderModal();

    await pickStatus('进行中');
    const textarea = formItem('变更原因')?.querySelector<HTMLTextAreaElement>(
      'textarea',
    );
    expect(textarea, '「变更原因」里要有文本域').toBeTruthy();

    // ⚠️ 文本域上**有** maxLength=256（浏览器会拦掉超长输入）
    //    ⇒ 要测「校验规则拦得住」，得**绕过**浏览器的长度限制
    //    （原生 setter 直接赋值 + 派发 input 事件 ⇒ React 能收到 300 字）
    await setTextareaValue(textarea as HTMLTextAreaElement, '长'.repeat(300));

    await clickConfirm();

    // 校验报错
    await vi.waitFor(
      () => {
        expect(
          document.body.textContent ?? '',
          '要提示变更原因超长',
        ).toContain('变更原因最多 256 字');
      },
      { timeout: 10_000 },
    );
    // 没提交
    expect(mocks.transitionProject).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it(
    '提交调 transitionProject(id, { status_code, reason })',
    async () => {
      await renderModal();

      await pickStatus('进行中');
      const textarea = formItem('变更原因')?.querySelector<HTMLTextAreaElement>(
        'textarea',
      );
      expect(textarea, '「变更原因」里要有文本域').toBeTruthy();
      // ⚠️ **按 label 定位，不碰 DOM id**（issue #453）：
      //    文本域的 id 是 `<uuid>_reason` ⇒ 之前的 `userEvent.fill(元素, …)`
      //    内部会走 `elementLocator`（按 id 拼 CSS）⇒ 删掉。
      //    `page.getByLabelText('变更原因')` 解析成 `internal:label=` ⇒ 与 uuid 无关，
      //    命中的**就是**文本域本身（label 引擎走 `element.labels` 关联）。
      await page.getByLabelText('变更原因').fill('客户催交付');

      await clickConfirm();

      await vi.waitFor(
        () => {
          expect(mocks.transitionProject).toHaveBeenCalled();
        },
        { timeout: 10_000 },
      );

      // ⚠️ 走的是 **transition** 端点，不是 update
      expect(mocks.transitionProject).toHaveBeenCalledWith(7, {
        status_code: 'in_progress',
        reason: '客户催交付',
      });
    },
  );

  it('后端说「状态未变化」⇒ 弹窗不关闭 + 有提示 + 不触发 onSuccess', async () => {
    mocks.transitionProject.mockRejectedValue(
      Object.assign(new Error('状态未变化'), {
        name: 'BizError',
        // ⚠️ 后端的 code 是 RET.EXCEPTION.code（**不是**业务码）⇒ 前端只看 msg
        info: { code: 500, msg: '状态未变化', data: null },
      }),
    );

    const { onSuccess, onOpenChange } = await renderModal();

    await pickStatus('进行中');

    await clickConfirm();

    // 有提示（黄条，不是红条）
    await vi.waitFor(
      () => {
        expect(mocks.warning).toHaveBeenCalledWith(
          '状态未变化：请选择一个与当前不同的状态',
        );
      },
      { timeout: 10_000 },
    );
    expect(mocks.error).not.toHaveBeenCalled();

    // ⚠️ 弹窗**不关闭**
    await vi.waitFor(
      () => {
        expect(formItem('目标状态'), '弹窗不该关闭').toBeTruthy();
      },
      { timeout: 10_000 },
    );
    // ⚠️ **组件压根没让弹窗关**（这一条**帧无关**，比上面的 DOM 判据更硬）
    expect(onOpenChange, '失败时不该收到 onOpenChange(false)').not.toHaveBeenCalledWith(
      false,
    );
    // 不当作成功
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('成功 ⇒ 触发 onSuccess + 关闭弹窗', async () => {
    const { onSuccess, onOpenChange } = await renderModal();

    await pickStatus('进行中');

    await clickConfirm();

    await vi.waitFor(
      () => {
        expect(onSuccess).toHaveBeenCalled();
      },
      { timeout: 10_000 },
    );
    // ⚠️ **弹窗关闭**（判据是**组件的关闭契约** + **离场已经开始**，
    //    **不等**「DOM 节点消失」—— 后者要等浏览把离场 CSS 动效跑完
    //    ⇒ 那正是本单 flaky 的根源（issue #516））。
    await waitForModalClosing(onOpenChange);
  });

  it('没有 transition 权限 ⇒ 整个弹窗不渲染', async () => {
    mocks.hasPermission.mockReturnValue(false);

    // ⚠️ **先把上一个用例可能残留的弹窗清掉**（issue #516）：
    //    上一个用例的弹窗在**离场动效**里还没撤掉时，DOM 里还留着 `.ant-modal`
    //    ⇒ 不先清掉，下面的断言会把「残留」当成「有权限」。
    //    ⇒ 用 `cleanup()`（**React 卸载** ⇒ **不等动画** ⇒ 不依赖浏览器出帧）。
    await cleanup();
    await vi.waitFor(
      () => {
        expect(
          document.querySelector('.ant-modal'),
          '文档里不该有弹窗（上一个用例的残留，或这次渲染出了弹窗）',
        ).toBeFalsy();
      },
      { timeout: 10_000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 500));

    // ⚠️ 不等弹窗（没有权限时**不该**有弹窗）
    await render(
      <Harness
        onOpenChange={() => {}}
      />,
    );

    expect(
      document.querySelector('.ant-modal'),
      '没有权限就不该有弹窗',
    ).toBeFalsy();
  });
});

/**
 * ## 回归：浏览器**不出帧**（issue #516）
 *
 * ### 这条 flaky 长什么样
 *
 * 线上（CI / 整仓并行跑）偶发红，形态是
 * `Error: Test timed out in 15000ms while waiting for click.`
 * ⇒ **不是**断言不等期望值，而是**那一下点击一直挂着**，
 * 直到 vitest 的 `testTimeout(15s)` 把它打死。
 *
 * ⇒ 根因：**等/点都押在「浏览器会出帧」上**，而出不出帧**不由测试决定**
 *    （页面不是前台那个 / 机器被抢 / 窗口被遮）。
 *
 * ### 这条用例怎么把它变成「必然撞上」
 *
 * ⚠️ 这里**直接掐掉 `requestAnimationFrame`** ⇒ 模拟「浏览器不出帧」：
 *    - rc-motion 靠 rAF 把 `-prepare` 换成 `-active` ⇒ 换不了
 *      ⇒ **动效永远停在准备态**；
 *    - Playwright 的「元素必须稳定」判定也靠 rAF 连采两帧
 *      ⇒ 永远过不去 ⇒ 旧的写法**必然挂死**（⇒ 用例超时红）。
 *
 * ⇒ 于是「修前必红、修后必绿」是**确定性的**（不是靠概率）。
 *
 * ⛔ **不放松任何既有断言**：这条用例钉的是「**点得准、提交真的发生**」
 *    （入参照样逐字断言）。
 */
describe('浏览器不出帧时（issue #516 · 回归）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_status' ? STATUS_DICT : [],
    }));
    mocks.transitionProject.mockResolvedValue({
      data: { ...(RECORD as object), status_code: 'in_progress' },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('动效卡在准备态 ⇒ 下拉仍然点得开、状态仍然选得上、提交仍然发生', async () => {
    const realRaf = window.requestAnimationFrame.bind(window);
    // ⚠️ **掐掉 rAF** ⇒ 模拟「浏览器不出帧」（rc-motion 与 Playwright 都靠它）
    window.requestAnimationFrame = () => 0;

    try {
      await renderModal();

      // ⇒ **动效确实卡在「准备态」**（rc-motion 换不了 `-active`）
      await vi.waitFor(
        () => {
          const modal = document.querySelector('.ant-modal');
          const classes = [...(modal?.classList ?? [])];
          expect(classes.some((c) => PREPARE_CLASS.test(c))).toBe(true);
        },
        { timeout: 5_000 },
      );

      // ⇒ 本文件的等待**仍然放行**（它等的是「不再动」，不是「动画跑完了」）
      await waitForModalSettled();

      // ⇒ 下拉**仍然点得开**、状态**仍然选得上**
      await selectStatusOption('进行中');

      // ⇒ 「确定」**仍然点得准**、提交**仍然发生**
      await clickConfirm();
      await vi.waitFor(
        () => {
          expect(mocks.transitionProject).toHaveBeenCalled();
        },
        { timeout: 10_000 },
      );
      // ⇒ 入参照样逐字断言
      expect(mocks.transitionProject).toHaveBeenCalledWith(7, {
        status_code: 'in_progress',
        reason: null,
      });
    } finally {
      window.requestAnimationFrame = realRaf;
    }
  });
});
