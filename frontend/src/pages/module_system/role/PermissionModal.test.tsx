import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import type { RoleOut } from '@/services/api/system/types';
import {
  submitButtonState,
  waitForSubmitButtonReady,
} from '@root/tests/modal-submit';
import RolePermissionModal, { RolePermissionForm } from './PermissionModal';

/**
 * 角色授权弹窗的预填。
 *
 * 钉住五件事:
 *
 * 1. **打开授权弹窗时,角色的现有权限已经填好了**。
 *    预填的数据源是**打开弹窗的那一行记录** —— 后端 `RoleOutSchema` 里带着
 *    `menus` / `depts`,角色**列表**接口就会返回它们(后端 `RoleModel.menus` /
 *    `depts` 是 `lazy="selectin"` 关系,查列表时一并加载)。
 *    不预填的话,打开弹窗直接点确定 = 提交 `menu_ids: []`,
 *    把角色的菜单权限清空(除非后端自己合并,前端不能指望)。
 * 2. **不再请求角色详情** ⇒ 授权不依赖 `module_system:role:detail` 权限
 *    (只有 `module_system:role:query` 的人也能用授权)。
 * 3. 记录里**没有**菜单/部门信息时**不许提交**:分不清「这个角色本来就没有权限」
 *    与「拿到的数据里没有权限信息」。
 * 4. 换角色时表单跟着换 —— 不会拿上一个角色的菜单去覆盖另一个角色。
 * 5. **提交路径上不存在「表单是空的」那一帧**:预填是同步的,
 *    打开后立刻点确定提交的也是角色现有的菜单;关掉再打开也一样。
 *
 * 组件是真的:菜单树用真的 MenuPermissionTree,只把 service 换成假数据。
 */

const mocks = vi.hoisted(() => ({
  getRoleDetail: vi.fn(),
  setRolePermission: vi.fn(),
  getCurrentUser: vi.fn(),
  getDeptTree: vi.fn(),
}));

vi.mock('@/services/api/system/role', () => ({
  // getRoleDetail 仍然导出(它还在 service 层),但弹窗**不再调用**它 ——
  // 用例 2 断言它一次都没被调用。
  getRoleDetail: mocks.getRoleDetail,
  setRolePermission: mocks.setRolePermission,
}));

vi.mock('@/services/api/system/user', () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock('@/services/api/system/dept', () => ({
  getDeptTree: mocks.getDeptTree,
}));

/** 造一个成功信封 */
function envelope(data: unknown) {
  return {
    code: 0,
    msg: 'ok',
    data,
    status_code: 200,
    success: true,
  };
}

/**
 * 菜单树:系统管理(目录) → 角色管理(叶子) / 用户管理 → 新增用户。
 *
 * 角色已有的是「系统管理 + 角色管理」——
 * 父节点在、孩子**没选全**(用户管理没授权),所以「系统管理」是**半选**态。
 */
const menuTree = [
  {
    id: 2,
    parent_id: null,
    name: '系统管理',
    type: 1,
    order: 1,
    route_path: '/system',
    title: '系统管理',
    permission: null,
    status: 0,
    hidden: false,
    children: [
      {
        id: 3,
        parent_id: 2,
        name: '角色管理',
        type: 2,
        order: 1,
        route_path: 'role',
        title: '角色管理',
        permission: 'module_system:role:query',
        status: 0,
        hidden: false,
        children: null,
      },
      {
        id: 4,
        parent_id: 2,
        name: '用户管理',
        type: 2,
        order: 2,
        route_path: 'user',
        title: '用户管理',
        permission: 'module_system:user:query',
        status: 0,
        hidden: false,
        children: [
          {
            id: 40,
            parent_id: 4,
            name: '新增用户',
            type: 3,
            order: 1,
            route_path: '',
            title: '新增用户',
            permission: 'module_system:user:create',
            status: 0,
            hidden: false,
            children: null,
          },
        ],
      },
    ],
  },
];

/**
 * 被授权的角色 —— **列表里那一行**。
 *
 * 后端角色列表接口就会把角色现有的菜单/部门一起返回,
 * 所以预填直接用它,不再请求角色详情。
 */
const record: RoleOut = {
  id: 7,
  name: '运营',
  code: 'ops',
  data_scope: 5,
  menus: [
    { id: 2, name: '系统管理', type: 1, title: '系统管理' },
    { id: 3, name: '角色管理', type: 2, title: '角色管理' },
  ],
  depts: [{ id: 1, name: '总公司', code: 'hq' }],
};

/** 另一个角色:菜单完全不同(用户管理 + 它的按钮),数据权限也不是「自定义」 */
const otherRecord: RoleOut = {
  id: 8,
  name: '客服',
  code: 'kf',
  data_scope: 1,
  menus: [
    { id: 4, name: '用户管理', type: 2, title: '用户管理' },
    { id: 40, name: '新增用户', type: 3, title: '新增用户' },
  ],
  depts: [],
};

/** 旧 payload:记录里没有菜单/部门信息(分不清「本来就没有」与「没拿到」) */
const recordWithoutMenus: RoleOut = {
  id: 9,
  name: '访客',
  code: 'guest',
  data_scope: 1,
};

/** 从 setRolePermission 的调用里取出入参 */
function payloadOf(mock: { mock: { calls: unknown[][] } }) {
  const call = mock.mock.calls[0];
  return call?.[0] as {
    data_scope: number;
    role_ids: number[];
    menu_ids: number[];
    dept_ids: number[];
  };
}

/**
 * 等「提交真的发生了」的**超时**（毫秒）。
 *
 * ⚠️ **为什么不用 vitest 的默认 1 秒**：
 * 点「确定」到提交落地要走一整条异步链（React 事件 ⇒ ProForm 的 submitter ⇒
 * `form.submit()` ⇒ antd 的 `validateFields()` ⇒ `onFinish` ⇒ 调接口）。
 * CI 的机器比本地慢**约 8 倍**（同一个文件：本地 ~1s，CI ~7.6s）⇒ 1 秒**不够**
 * ⇒ 偶发地「提交还没发生，等待就超时了」⇒ 用例随机翻车（2026-11-16 卡了 3 个 PR）。
 *
 * ⚠️ 这**不是 sleep**：断言本身没变（还是「提交必须发生」），只是给这条
 * 异步链留够时间（CI 上实测这条链要 1s 以上）。
 */
const SUBMIT_TIMEOUT_MS = 10_000;

/**
 * 「准备态」（rc-motion 的 `-prepare`）卡住多久，就当它「永远不会开始动画」。
 *
 * ⚠️ **为什么需要它**（issue #517）：
 * rc-motion 挂载时先加 `-prepare`，靠 **rAF** 在下一帧换成 `-active`（动画开始）。
 * ⇒ 浏览器不出帧时，它**永远停在 `-prepare`** ⇒ 弹窗停在「最终位置 + 全透明」
 *    （`.ant-zoom-appear-prepare { transform: none }` + `.ant-zoom-appear { opacity: 0 }`）
 *    ⇒ 按钮**不在动**（可以点），但**动效类永远不摘** ⇒ 共享助手永远报 'animating'。
 *
 * ⇒ 所以：`-prepare` 态一律先按住（下一帧动画就要开始、按钮要缩放 ⇒ 不能点）；
 *   只有它**卡了这么久**还停在准备态 ⇒ 认定「动画永远不会开始」⇒ 放行。
 *
 * ⚠️ 这个阈值只影响「**什么时候**放行」，不影响「**放不放行**」：
 *    准备态里按钮本来就在最终位置 ⇒ 点下去照样点得准。
 */
const PREPARE_STALE_MS = 2_000;

/**
 * ⚠️ **点「确定」之前一律要过这一关**（issue #193）。
 *
 * 这个文件里所有「点确定」的地方都必须先等
 * `waitForConfirmClickable()` —— 它等的是**状态**
 * （按钮已经在 footer 里、按钮没被禁用、**按钮已经不在动**），
 * 不是时间。
 *
 * 详见 `@root/tests/modal-submit` 的注释：
 * #154 等的是「按钮在不在 footer 里」，而那件事发生在**挂载那一刻**，
 * 比入场动画**早得多** ⇒ #154 漏掉了「弹窗还在动」这半个窗口，
 * ⇒ CI 上偶发「点了确定没提交」（issue #193）。
 */

/**
 * 「确定」按钮（按文案找；antd 会在两个汉字之间插空格 ⇒ 「确 认」）。
 *
 * ⚠️ **返回的是「弹窗里第一个文案对得上的按钮」** ⇒ 「它是不是在 footer 里」
 *    由调用方另外判（`closest('.ant-modal-footer')`）——
 *    因为 ProComponents 的 `ModalForm` 挂载时会先把提交按钮 inline 渲染在表单旁边，
 *    随后 portal 搬进 footer ⇒ 中间 DOM 节点会被换掉一次
 *    ⇒ 搬完之后才是「最终那个节点」。
 */
function findConfirmButton(scope: ParentNode = document): HTMLButtonElement | null {
  for (const button of scope.querySelectorAll<HTMLButtonElement>('button')) {
    if (/确\s*认/.test(button.textContent ?? '')) return button;
  }
  return null;
}

/** 「确定」按钮的盒子（取整，免得亚像素抖动被当成「在动」） */
function confirmButtonBox(button: HTMLButtonElement): string | null {
  const rect = button.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  return `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}`;
}

/**
 * 等「确定」按钮可以安全点 —— **等的是「按钮不动了」，不是「入场动画跑完了」**。
 *
 * ## 为什么要自己写一个（issue #517）
 *
 * 共享助手 `@root/tests/modal-submit` 的 `waitForSubmitButtonReady()`
 * 判「还在动」用的是 **rc-motion 的动效类**（`.ant-modal` 上有没有
 * `appear/enter/leave`）。⚠️ **那个类在「动画跑完」时才会被摘掉** ⇒
 * ⇒ 它实际上在等「**浏览器出帧把 CSS 动画跑完**」。
 *
 * 而 antd 的入场动效是 **CSS animation**、rc-motion 把 `-prepare` 换成
 * `-active`（动画真正开始）也是靠 **`requestAnimationFrame`** ⇒
 * ⇒ **浏览器一旦不出帧**（页面不是前台那个 / 机器被抢 / 窗口被遮），
 *    动效就**永远停在半路** ⇒ 动效类**永远不摘** ⇒
 *    `submitButtonState()` 永远报 `'animating'` ⇒
 *    `waitForSubmitButtonReady()` **10 秒后抛错**（实测：
 *    「等了 3000ms,「确定」按钮仍然不能点(当前状态:animating)」）。
 *
 * 同一个根因还有第二个症状：**Playwright 的 `click()` 的 actionability
 * 检查里有「元素必须稳定」这一条，而「稳定」是用 rAF 连采两帧判定的**
 * ⇒ 浏览器不出帧时，`click()` **永远等不到** ⇒ 用例直接被
 * `testTimeout(15s)` 打死（实测：`Test timed out in 15000ms while waiting for click.`）。
 *
 * ## 这里等的是什么
 *
 * 我们真正要的前提只有三条，与「动画有没有跑完」无关：
 *
 * 1. 按钮**在 footer 里**（⇒ 点到的是最终那个节点，不是 inline 的那个）；
 * 2. 按钮**没被禁用**（⇒ 点下去真的会提交）；
 * 3. 按钮的**盒子不再变**（⇒ 弹窗不在缩放、菜单树也不再把它挪走 ⇒ 这一下点得准）。
 *
 * ⇒ 第 3 条用「**连续采样、盒子不变**」来判：动效在跑 ⇒ 盒子每帧都在变
 *   ⇒ 连续采样必然不同 ⇒ 不放行；动效卡住 / 压根没跑 ⇒ 盒子恒定 ⇒ 放行。
 *
 * ⚠️ **还有一个坑：rc-motion 的「准备态」**。
 *    rc-motion 挂载时先加 `-prepare`（= 动画**还没开始**，靠 **rAF** 在下一帧
 *    换成 `-active` 才开始）。⇒ 在「准备态」里按钮**已经在最终位置、不动**
 *    （`.ant-zoom-appear-prepare { transform: none }`）⇒ 光看「盒子不变」
 *    会**误判成「可以点了」** ⇒ 而下一帧动画就要开始、按钮要缩放。
 *    ⇒ 所以：**`-prepare` 态一律先按住不放行**；
 *      只有当它**一直卡在准备态**（浏览器压根不出帧 ⇒ 动画永远不会开始）
 *      超过 `PREPARE_STALE_MS` 才放行 —— 那时按钮确实停在最终位置、不会动。
 *
 * ⚠️ **这不放行「动画正在跑」的情形**：见本文件 `describe('原竞态的复现')`
 *    里的负例（2 秒慢动画期间这个等待**也不**放行）。
 *
 * ⛔ **没有**加长超时、**没有**加重试、**没有**放松任何既有断言。
 *
 * @param timeout 状态等待的**上限**（毫秒）—— 只是「状态永远达不成」时快速失败。
 */
async function waitForConfirmClickable(
  options: { timeout?: number } = {},
): Promise<void> {
  const { timeout = SUBMIT_TIMEOUT_MS } = options;
  const deadline = Date.now() + timeout;
  let lastBox: string | null = null;
  let stableSamples = 0;
  // 「准备态」是什么时候开始的（同一个弹窗算同一段）
  let prepareSince: number | null = null;
  let prepareModal: Element | null = null;

  for (;;) {
    const button = findConfirmButton();
    const inFooter = Boolean(button?.closest('.ant-modal-footer'));
    const enabled = button ? !button.disabled : false;
    const box = button ? confirmButtonBox(button) : null;

    // 弹窗上的动效类：`-prepare`（还没开始）/ `-active`（正在跑）
    const modal = button?.closest('.ant-modal') ?? null;
    const classes = modal ? [...modal.classList] : [];
    const preparing = classes.some((c) => /-(appear|enter)-prepare$/.test(c));
    const running = classes.some((c) => /-(appear|enter)-active$/.test(c));

    const now = Date.now();
    let animationSettled: boolean;
    if (preparing && !running) {
      // 还没开始动画 ⇒ 先按住（下一帧它就要开始、按钮要缩放）
      if (prepareModal !== modal) {
        prepareModal = modal;
        prepareSince = now;
      }
      // ⚠️ 一直卡在准备态 ⇒ 动画永远不会开始 ⇒ 按钮停在最终位置、不动 ⇒ 可以点
      animationSettled = now - (prepareSince ?? now) >= PREPARE_STALE_MS;
    } else {
      prepareModal = null;
      prepareSince = null;
      // 动画在跑 ⇒ 由「盒子不再变」来判；动画已结束 ⇒ 直接放行
      animationSettled = true;
    }

    if (button && inFooter && enabled && box !== null && animationSettled) {
      if (box === lastBox) {
        stableSamples += 1;
        // 连续 3 次采样（≈60ms）盒子一模一样 ⇒ 它真的停下来了
        if (stableSamples >= 2) return;
      } else {
        stableSamples = 0;
      }
    } else {
      stableSamples = 0;
    }
    lastBox = box;

    if (now >= deadline) {
      throw new Error(
        `等了 ${timeout}ms,「确定」按钮仍然不能点` +
          `(在footer里=${inFooter} 未禁用=${enabled} 盒子=${box ?? '无'} ` +
          `准备态=${preparing} 动画中=${running})`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

/**
 * 点「确定」。
 *
 * ⚠️ **为什么用 `force: true`**（issue #517）：
 * Playwright 的 `click()` 会先做 actionability 检查，其中「元素必须稳定」
 * 是**用 rAF 连采两帧**判定的 ⇒ **浏览器不出帧时这个检查永远过不去**
 * ⇒ `click()` 一直挂着 ⇒ 用例被 `testTimeout(15s)` 打死。
 *
 * ⇒ 这里 `force: true`：**照样是真·鼠标点击**（还是走 hit-test 与事件派发），
 *   只是**不再等浏览器出帧**。
 * ⇒ 「点得准不准」这件事由 `waitForConfirmClickable()` 负责保证
 *   （在 footer 里 + 没禁用 + 盒子不再动）⇒ 不依赖 force 也不会点空。
 */
async function clickConfirm(
  button: { click: (options?: { force?: boolean }) => Promise<void> },
): Promise<void> {
  await button.click({ force: true });
}

describe('角色授权弹窗的预填', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 角色详情接口:故意返回**与记录不同**的菜单 ——
    // 任何还在拿详情预填的实现都会在这里露馅(而不是悄悄通过用例)。
    mocks.getRoleDetail.mockImplementation((id: number) =>
      Promise.resolve(
        envelope({
          id,
          menus: id === 8 ? [{ id: 2 }, { id: 3 }] : [{ id: 4 }, { id: 40 }],
        }),
      ),
    );
    mocks.setRolePermission.mockResolvedValue(envelope(null));
    mocks.getCurrentUser.mockResolvedValue(envelope({ menus: menuTree }));
    mocks.getDeptTree.mockResolvedValue(
      envelope([{ id: 1, name: '总公司', code: 'hq', children: [] }]),
    );
  });

  afterEach(async () => {
    await cleanup();
  });

  it('打开时预填角色的现有菜单:全选的勾上,没选全的父节点是半选', async () => {
    const { getByRole } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 「角色管理」是叶子且被授权 ⇒ 全选
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');
    // 「系统管理」的孩子没选全 ⇒ 半选(不是全选)
    // (父节点的可访问名里带折叠图标 ⇒ 用正则匹配)
    await expect
      .element(getByRole('treeitem', { name: /系统管理/ }))
      .toHaveAttribute('aria-checked', 'mixed');
    // 没授权的菜单当然不是勾选态
    await expect
      .element(getByRole('treeitem', { name: /用户管理/ }))
      .toHaveAttribute('aria-checked', 'false');
  });

  it('预填不再请求角色详情(不依赖 module_system:role:detail 权限)', async () => {
    await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 预填的数据源就是那一行记录 ⇒ 没有第二次请求
    await vi.waitFor(() => {
      expect(mocks.getCurrentUser).toHaveBeenCalled();
    });
    expect(mocks.getRoleDetail).not.toHaveBeenCalled();
  });

  it('什么都不动直接提交,提交的就是角色现有的权限', async () => {
    const { getByRole } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 等预填落到表单上
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    // 提交(antd 会在两个汉字之间插空格 ⇒ 「确 认」)
    await waitForConfirmClickable();
    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    const payload = mocks.setRolePermission.mock.calls[0][0] as {
      data_scope: number;
      role_ids: number[];
      menu_ids: number[];
      dept_ids: number[];
    };

    // 菜单权限与角色**现有**的一致(没有被清空,也没有多出没授权的菜单)
    expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([2, 3]);
    // 数据范围与部门也照原样提交
    expect(payload.data_scope).toBe(5);
    expect(payload.dept_ids).toEqual([1]);
    expect(payload.role_ids).toEqual([7]);
  });

  it('打开后**立刻**提交,提交的也是角色现有的菜单(中间没有异步窗口)', async () => {
    // ⚠️ **把两个异步依赖吊住**(永不 resolve)——
    //    「中间没有异步窗口」从此不是「碰巧没赶上」,而是**物理上不可能有**:
    //    菜单树 / 部门树的数据永远不来 ⇒ 提交的菜单只能来自 record 的**同步预填**。
    //    (有异步预填的实现 ⇒ 这里提交的是空菜单 ⇒ 用例红)
    //
    //    ⚠️ 顺带把**另一个**不稳定源掐掉了:菜单树数据一到,弹窗内容变高,
    //    底部的「确定」按钮会**移位**(实测 top 442 → 498),
    //    而点击过程中按钮还在动 ⇒ Playwright 的 click 只能等它「稳定」
    //    (antd Modal 有入场动画,按钮的盒子在打开后还要动 ~300ms)
    //    ⇒ CI 上要么 click 永不返回,要么点了没提交(issue #154)。
    mocks.getCurrentUser.mockReturnValue(new Promise(() => {}));
    mocks.getDeptTree.mockReturnValue(new Promise(() => {}));

    const { getByRole } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // ⚠️ **等「确定」按钮可以安全点**（真因见 `@root/tests/modal-submit`）：
    //    ProComponents 的 `ModalForm` 挂载时会先把按钮 inline 渲染在表单旁边,
    //    随后 portal 搬进 footer ⇒ **DOM 节点会被换掉一次**;
    //    搬完之后弹窗还要走一遍入场动画 ⇒ **动画期间按钮还在动**。
    //    ⇒ 两个窗口都等掉,保证点下去的那一下打在最终那个、不动的节点上。
    await waitForConfirmClickable();

    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    const payload = payloadOf(mocks.setRolePermission);
    expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([2, 3]);
    expect(payload.role_ids).toEqual([7]);
  });

  it('确定按钮最终落在弹窗底部的操作区里(挂载时会被搬一次)', async () => {
    await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 提交按钮最终在 footer 里（挂载时它会被 portal 搬一次 ⇒ 节点会换）
    await waitForConfirmClickable();

    // 搬干净了：整个弹窗里**只有一个**「确认」按钮，且它在 footer 里
    const confirms = [...document.querySelectorAll('button')].filter((button) =>
      /确\s*认/.test(button.textContent ?? ''),
    );
    expect(confirms).toHaveLength(1);
    expect(confirms[0].closest('.ant-modal-footer')).toBeTruthy();
  });

  it('关掉再打开,表单里还是角色的菜单(不会把菜单权限清空)', async () => {
    const { getByRole, rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    // 关掉
    await rerender(
      <RolePermissionModal
        open={false}
        record={record}
        onOpenChange={() => {}}
      />,
    );
    // 再打开(同一个角色)
    await rerender(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 确定按钮可用,菜单也还在
    await expect
      .element(getByRole('button', { name: /确\s*认/ }))
      .toBeEnabled();
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    await waitForConfirmClickable();
    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    // 提交的是角色**现有**的菜单,不是空集
    const payload = payloadOf(mocks.setRolePermission);
    expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([2, 3]);
    expect(payload.role_ids).toEqual([7]);
  });

  it('同一个角色、但记录里的菜单变了 ⇒ 表单跟着重建(不提交旧菜单)', async () => {
    const { getByRole, rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    // 同一个角色 id,但列表刷新后菜单变了(角色被别的管理员改过)
    // 用叶子节点「新增用户」(id=40)—— 有孩子的节点只被授权时是**半选**态
    await rerender(
      <RolePermissionModal
        open
        record={{
          ...record,
          menus: [{ id: 40, name: '新增用户', type: 3, title: '新增用户' }],
        }}
        onOpenChange={() => {}}
      />,
    );

    await expect
      .element(getByRole('treeitem', { name: '新增用户' }))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'false');

    await waitForConfirmClickable();
    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    const payload = payloadOf(mocks.setRolePermission);
    expect(payload.menu_ids).toEqual([40]);
    expect(payload.role_ids).toEqual([7]);
  });

  it('记录里没有菜单信息时不许提交(分不清「本来就没有」与「没拿到」)', async () => {
    const { getByRole, getByText } = await render(
      <RolePermissionModal
        open
        record={recordWithoutMenus}
        onOpenChange={() => {}}
      />,
    );

    // 确定按钮禁用 ⇒ 提交路径不可达
    await expect
      .element(getByRole('button', { name: /确\s*认/ }))
      .toBeDisabled();

    // 菜单树也是禁用的(不让用户在「不知道现状」的状态下乱勾)
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-disabled', 'true');

    // ⚠️ **禁用必须带一个可见的原因**(issue #109 的验收标准):
    //    「按钮可点、点了没反应、也不报错」是最糟的体验 ⇒ 禁用就要说清为什么。
    await expect
      .element(getByText(/这条记录里没有角色现有的菜单\/部门信息/))
      .toBeVisible();

    // 一次请求都不该发出去
    expect(mocks.setRolePermission).not.toHaveBeenCalled();
  });

  it('换角色后确定按钮依然可点,点确定真的提交(不存在「点了没反应」)', async () => {
    const { getByRole, rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    // 换成另一个角色(弹窗还开着)
    await rerender(
      <RolePermissionModal open record={otherRecord} onOpenChange={() => {}} />,
    );

    // ⚠️ **按钮必须可点** —— 这条与「允许提交」是同一个事实源(canSubmit):
    //    可点 ⇒ 点了就一定会走到 setRolePermission,不会静默拒绝。
    const confirm = getByRole('button', { name: /确\s*认/ });
    await expect.element(confirm).toBeEnabled();

    await waitForConfirmClickable();
    await clickConfirm(confirm);

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    // 提交的是**新**角色的 id 与它的菜单
    const payload = payloadOf(mocks.setRolePermission);
    expect(payload.role_ids).toEqual([8]);
    expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([4, 40]);
  });

  it('换一个角色,表单里是**新**角色的菜单,不会提交上一个角色的', async () => {
    const { getByRole, rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'true');

    // 弹窗还开着,换成另一个角色
    await rerender(
      <RolePermissionModal open record={otherRecord} onOpenChange={() => {}} />,
    );

    // 新角色的菜单是勾选态,旧角色的不是
    await expect
      .element(getByRole('treeitem', { name: /用户管理/ }))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .element(getByRole('treeitem', { name: '角色管理' }))
      .toHaveAttribute('aria-checked', 'false');

    // ⚠️ **这一行就是 issue #193 的修复点**。
    //    换角色 ⇒ `key` 变了 ⇒ 整个表单（含 antd Modal）重建
    //    ⇒ 弹窗**重新走一遍入场动画**。
    //    老写法在这儿直接点 ⇒ 点下去的那一下可能打在「还在缩放/还在动」的
    //    弹窗上 ⇒ 点击丢失 ⇒ `setRolePermission` 一直没被调用
    //    ⇒ CI 上偶发红（run 45926795199：这条用例 11330ms 超时）。
    //    ⇒ 这里等的是**状态**（动画结束、按钮已在 footer、按钮没禁用），
    //    不是「多等一会儿」。
    await waitForConfirmClickable();
    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    const payload = mocks.setRolePermission.mock.calls[0][0] as {
      data_scope: number;
      role_ids: number[];
      menu_ids: number[];
      dept_ids: number[];
    };

    expect(payload.role_ids).toEqual([8]);
    expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([4, 40]);
    expect(payload.data_scope).toBe(1);
    expect(payload.dept_ids).toEqual([]);
    });
});

/**
 * 表单实例与记录「漂移」(记录变了但表单没重建)时的行为。
 *
 * ⚠️ 这个情形在 `RolePermissionModal` 里被 `key` 挡住了
 *    (记录一变 ⇒ 整个表单重建)⇒ 只能**绕过父组件**直接渲染表单组件才造得出来。
 *
 * 钉住的是**修法本身**(issue #109):
 * 早先的实现里,这种漂移会让 `onFinish` 拿一个**会过期的 ref**
 * (`useRef(roleId)` 的初值)跟当前角色比 ⇒ 不一致就 `return false`
 * ⇒ **不提交、不报错、弹窗不关** ⇒ 用户看到「点了确定没反应」。
 *
 * ⇒ 现在这种情形必须是**可见的**:按钮禁用 + 给出原因。
 */
describe('角色授权表单的漂移保护', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setRolePermission.mockResolvedValue(envelope(null));
    mocks.getCurrentUser.mockResolvedValue(envelope({ menus: menuTree }));
    mocks.getDeptTree.mockResolvedValue(
      envelope([{ id: 1, name: '总公司', code: 'hq', children: [] }]),
    );
  });

  afterEach(async () => {
    await cleanup();
  });

  it('记录变了但表单没重建 ⇒ 按钮禁用并说明原因(而不是静默拒绝提交)', async () => {
    const permission = {
      dataScope: 5,
      menuIds: [2, 3],
      deptIds: [1],
    };

    const { getByRole, getByText, rerender } = await render(
      <RolePermissionForm
        open
        roleId={7}
        permission={permission}
        formKey="7:5:2,3:1"
        onOpenChange={() => {}}
      />,
    );

    // 身份与记录一致 ⇒ 可点
    await expect
      .element(getByRole('button', { name: /确\s*认/ }))
      .toBeEnabled();

    // 记录变了(同一个角色,菜单变了),但**表单实例没有重建**
    await rerender(
      <RolePermissionForm
        open
        roleId={7}
        permission={permission}
        formKey="7:5:40:1"
        onOpenChange={() => {}}
      />,
    );

    // ⇒ 可见:按钮禁用 + 说清为什么
    await expect
      .element(getByRole('button', { name: /确\s*认/ }))
      .toBeDisabled();
    await expect
      .element(getByText(/这条记录已经更新过了/))
      .toBeVisible();

    // 一个请求都不该发出去
    expect(mocks.setRolePermission).not.toHaveBeenCalled();
  });
});

/**
 * ## 原竞态的复现（issue #193）
 *
 * 这组用例回答一个問題:**「点了确定没提交」到底是怎么发生的？**
 *
 * ### 竞态长什么样
 *
 * 换角色 ⇒ `RolePermissionModal` 的 `key` 变了 ⇒ 整个 `RolePermissionForm`
 * （连同 antd 的 Modal）**重建** ⇒ 弹窗**重新走一遍入场动画**
 * （antd 的 zoom 动效，是 **CSS animation**：`animation-duration: 0.3s`）。
 *
 * 在这段动画里，弹窗整体在缩放（`transform` 一直在变），
 * 底部的「确定」按钮也跟着在动 ⇒ **点下去的那一下可能落空**
 * ⇒ 提交没发生、也不报错 ⇒ 用例只能等到超时才红。
 *
 * ### 怎么把它变成「必然撞上」
 *
 * ⚠️ 正常速度下这个窗口只有 ~300ms，而且**只有 CI 上机器被抢时才撞得上**
 *    （本地 45/45 全绿，CI 约 1/5 红）⇒ 光靠「多跑几遍」是碰运气。
 * ⇒ 这里用一条 CSS 把入场动画**拉长到 2 秒**
 *    ⇒ 竞态窗口从「偶发」变成「**必然**」⇒ 竞态可以被**确定地复现**。
 *
 * ⇒ 这就是 issue #193 要求的「**能复现原竞态的负例**」：
 *    它把「动画期间不许点确定」这条**守卫**钉住了 ——
 *    谁把这一层的等待去掉，它立刻红。
 */
describe('原竞态的复现（issue #193）', () => {
  /** 把 antd 弹窗的入场动画拉长到 2 秒 */
  const SLOW_MOTION_MS = 2_000;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setRolePermission.mockResolvedValue(envelope(null));
    mocks.getCurrentUser.mockResolvedValue(envelope({ menus: menuTree }));
    mocks.getDeptTree.mockResolvedValue(
      envelope([{ id: 1, name: '总公司', code: 'hq', children: [] }]),
    );

    // ⚠️ antd 的 zoom 动效是 **CSS animation**（不是 transition）
    //    ⇒ 要改的是 `animation-duration`。
    const style = document.createElement('style');
    style.dataset.slowMotion = '1';
    style.textContent = `.ant-modal { animation-duration: ${SLOW_MOTION_MS}ms !important; }`;
    document.head.append(style);
  });

  afterEach(async () => {
    await cleanup();
    document
      .querySelectorAll('style[data-slow-motion]')
      .forEach((node) => {
        node.remove();
      });
  });

  it('换角色后弹窗重新入场 ⇒ 动画没结束前「确定」不许被点', async () => {
    const { rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    // 先等第一次入场动画结束（否则分不清是「哪一次」动画）
    // ⚠️ 这里用**共享助手**（它等的是「动效类被摘掉」= 动画真的跑完了）
    //    ⇒ 下面的 `expect(submitButtonState()).toBe('ready')` 才有意义
    await waitForSubmitButtonReady();
    expect(submitButtonState()).toBe('ready');

    // 换角色 ⇒ 弹窗重建 ⇒ 入场动画**重新开始**
    await rerender(
      <RolePermissionModal open record={otherRecord} onOpenChange={() => {}} />,
    );

    // ⇒ **竞态窗口确实存在**（这就是原竞态的成因）
    //    老写法在这个窗口里直接点「确定」⇒ 点击可能落空 ⇒ 没提交。
    expect(submitButtonState()).toBe('animating');

    // ⇒ **守卫不放行**：动画没结束就不许点。
    //    （动画有 2 秒 ⇒ 300ms 内绝不可能变成 ready）
    const outcome = await Promise.race([
      waitForSubmitButtonReady({ timeout: 5_000 }).then(() => '放行了'),
      new Promise((resolve) =>
        setTimeout(() => resolve('还在等'), 300),
      ),
    ]);
    expect(outcome).toBe('还在等');

    // ⭐ **本文件自己的等待（issue #517 引入的 `waitForConfirmClickable`）
    //    在这个窗口里**同样不放行**。
    //    ⇒ 它没有把 #193 的守卫削弱成「什么都放行」。
    //    （它等的是「按钮的盒子不再变」—— 动画在跑 ⇒ 盒子每帧都在变 ⇒ 不放行）
    const localOutcome = await Promise.race([
      waitForConfirmClickable({ timeout: 5_000 })
        .then(() => '放行了')
        .catch(() => '还在等'),
      new Promise((resolve) =>
        setTimeout(() => resolve('还在等'), 300),
      ),
    ]);
    expect(localOutcome).toBe('还在等');
  });

  it('动画结束后点确定 ⇒ 真的提交（守卫不会把用例卡死）', async () => {
    const { getByRole, rerender } = await render(
      <RolePermissionModal open record={record} onOpenChange={() => {}} />,
    );

    await rerender(
      <RolePermissionModal open record={otherRecord} onOpenChange={() => {}} />,
    );

    // 等动画结束 ⇒ 状态变成 ready（等的是状态，不是时间）
    await waitForSubmitButtonReady();
    expect(submitButtonState()).toBe('ready');

    await clickConfirm(getByRole('button', { name: /确\s*认/ }));

    await vi.waitFor(
      () => {
        expect(mocks.setRolePermission).toHaveBeenCalled();
      },
      { timeout: SUBMIT_TIMEOUT_MS },
    );

    const payload = payloadOf(mocks.setRolePermission);
    expect(payload.role_ids).toEqual([8]);
  });
});

/**
 * ## 回归：浏览器**不出帧**（issue #517）
 *
 * ### 这条 flaky 长什么样
 *
 * 线上（CI / 整仓并行跑）偶发红，形态有**两种**，**同一个根因**：
 *
 * 1. `Error: 等了 10000ms,「确定」按钮仍然不能点(当前状态:animating)`
 *    ⇒ 共享助手等的是「**动效类被摘掉**」⇒ 而动效类要等浏览器出帧才摘；
 * 2. `Error: Test timed out in 15000ms while waiting for click.`
 *    ⇒ Playwright 的 `click()` 的 actionability 里「元素必须稳定」是
 *      **用 rAF 连采两帧**判的 ⇒ 浏览器不出帧 ⇒ 这一关永远过不去。
 *
 * ⇒ 根因：**这两处等待/点击都押在「浏览器会出帧」上**，
 *   而「出不出帧」**不由测试决定**（页面不是前台那个 / 机器被抢 / 窗口被遮）。
 *
 * ### 这条用例怎么把它变成「必然撞上」
 *
 * ⚠️ 这里**直接掐掉 `requestAnimationFrame`** ⇒ 模拟「浏览器不出帧」：
 *    - rc-motion 靠 rAF 把 `-prepare` 换成 `-active` ⇒ 换不了 ⇒ **动效永远停在准备态**；
 *    - Playwright 的「元素稳定」判定也靠 rAF ⇒ 永远过不去。
 *
 * ⇒ 于是「修前必红、修后必绿」是**确定性的**（不是靠概率）。
 */
describe('浏览器不出帧时（issue #517 · 回归）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setRolePermission.mockResolvedValue(envelope(null));
    mocks.getCurrentUser.mockResolvedValue(envelope({ menus: menuTree }));
    mocks.getDeptTree.mockResolvedValue(
      envelope([{ id: 1, name: '总公司', code: 'hq', children: [] }]),
    );
  });

  afterEach(async () => {
    await cleanup();
  });

  it('动效卡在准备态 ⇒ 「确定」仍然点得准、提交仍然发生', async () => {
    const realRaf = window.requestAnimationFrame.bind(window);
    // ⚠️ **掐掉 rAF** ⇒ 模拟「浏览器不出帧」（rc-motion 与 Playwright 都靠它）
    window.requestAnimationFrame = () => 0;

    try {
      const { getByRole } = await render(
        <RolePermissionModal open record={record} onOpenChange={() => {}} />,
      );

      // ⇒ **动效确实卡在「准备态」**（rc-motion 换不了 `-active`）
      await vi.waitFor(
        () => {
          const modal = document.querySelector('.ant-modal');
          const classes = [...(modal?.classList ?? [])];
          expect(classes.some((c) => /-(appear|enter)-prepare$/.test(c))).toBe(
            true,
          );
        },
        { timeout: 5_000 },
      );

      // ⇒ 本文件的等待**仍然放行**（它等的是「按钮不动了」，不是「动画跑完了」）
      await waitForConfirmClickable();

      // ⇒ 点确定**仍然点得准**（force：不再等浏览器出帧判「元素稳定」）
      await clickConfirm(getByRole('button', { name: /确\s*认/ }));

      await vi.waitFor(
        () => {
          expect(mocks.setRolePermission).toHaveBeenCalled();
        },
        { timeout: SUBMIT_TIMEOUT_MS },
      );

      // ⇒ 提交的还是角色**现有**的菜单
      const payload = payloadOf(mocks.setRolePermission);
      expect([...payload.menu_ids].sort((a, b) => a - b)).toEqual([2, 3]);
      expect(payload.role_ids).toEqual([7]);
    } finally {
      window.requestAnimationFrame = realRaf;
    }
  });
});
