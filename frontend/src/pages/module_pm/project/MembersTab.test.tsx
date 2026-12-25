/**
 * 项目详情页「成员」页签的测试。
 *
 * ## 钉住的两组东西
 *
 * 1. **issue #66：载入指示**
 *    以前成员表**没有载入状态** ⇒ 请求期间表格一片空白
 *    ⇒ 用户看着像「这个项目没有成员」。
 *    ⇒ 这里钉两件事：
 *    1. **请求期间有载入指示**（转圈）；
 *    2. **「加载中」与「确实没有成员」分得开** ⇒ 数据到了但为空 ⇒ 显示空状态、圈没了。
 *
 * 2. **issue #383：添加成员 / 移除成员**
 *    - 权限码 `module_pm_project:pm_project:member:write` **有才渲染**
 *      （不是 disabled）—— 没码的角色看不到「添加成员」与「移除」；
 *    - 添加成员弹窗：用户远程搜索（listUsers）+ 角色五档（默认「成员」）；
 *    - 提交失败 ⇒ **弹窗内**给出可读提示，成员表保持原样；
 *    - 移除：Popconfirm 二次确认 ⇒ 确认后刷新；取消则不动；
 *    - 移除失败 ⇒ 给出可读提示，该成员仍在列表里；
 *    - **已在列表里的用户不出现在候选里**（前端过滤）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { MembersTab } from './MembersTab';

const mocks = vi.hoisted(() => ({
  getProjectMembers: vi.fn(),
  addProjectMember: vi.fn(),
  removeProjectMember: vi.fn(),
  listUsers: vi.fn(),
  getDictDataByType: vi.fn(),
  hasPermission: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  getProjectMembers: mocks.getProjectMembers,
  addProjectMember: mocks.addProjectMember,
  removeProjectMember: mocks.removeProjectMember,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

// ⚠️ **必须把 `@umijs/max` 掉**：请求层（`@/services/api/...`）从它拿 `request`
//    ⇒ 不掉的话会把 umi 的整个 CLI 拉进浏览器测试环境（直接报
//    `The "original" argument must be of type Function`）。
vi.mock('@umijs/max', () => ({
  request: vi.fn(),
  // 成员增删的门控走 hasPermission（issue #383）
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

/** 成员角色字典（五档）—— 角色在表格里显示中文标签，不是线上码。 */
const ROLE_DICT = [
  { dict_label: '浏览者', dict_value: 'viewer', list_class: 'default' },
  { dict_label: '成员', dict_value: 'member', list_class: 'info' },
  { dict_label: '执行者', dict_value: 'assignee', list_class: 'primary' },
  { dict_label: '管理者', dict_value: 'manager', list_class: 'warning' },
  { dict_label: '所有者', dict_value: 'owner', list_class: 'danger' },
];

/** 表格里「转圈」的元素（antd Table 的 loading 遮罩）。 */
function spinner(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('.ant-spin-spinning');
}

/** 表格的空状态（antd 的 Empty）。 */
function emptyState(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('.ant-empty');
}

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

/** 下拉当前显示的文本（antd v6：`.ant-select-content`）。 */
function selectText(label: string): string {
  const item = formItem(label);
  const content = item?.querySelector<HTMLElement>('.ant-select-content');
  return (content?.textContent ?? '').trim();
}

/** 打开着的下拉里的某个候选。 */
function dropdownOption(optionText: string): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
      ),
    ).find((option) => option.textContent?.trim() === optionText) ?? null
  );
}

/** 成员表里的某一行（按成员姓名找）。 */
function memberRow(name: string): HTMLElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLElement>('.ant-table-tbody tr.ant-table-row'),
    ).find((row) => row.textContent?.includes(name)) ?? null
  );
}

/** 等弹窗挂上（ModalForm 是 portal 渲染的 ⇒ 看 document）。 */
async function waitForModal(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(formItem('用户'), '要能找到弹窗里的「用户」表单项').toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/**
 * 「用户」下拉的输入框（**按 label 定位**，不碰 DOM id）。
 *
 * ⚠️ **为什么不能按 DOM id 定位（#441 留下的坑，别改回去）**：
 *
 * - `#441` 把 `@ant-design/pro-components` 升到 3.1.15-9 ⇒ pro-components 的
 *   `BaseForm` 会拿 `nanoid()`（形如 `5557484c-aef7-40af-83c9-9e1ca7a6aa8c`）
 *   当作 antd `<Form name={...}>` ⇒ antd 用它拼字段 id
 *   ⇒ DOM id 变成 `<uuid>_user_id` ⇒ **以数字开头，不是合法 CSS 选择器**。
 * - vitest-browser 的 `userEvent.type(元素, 文本)` 内部会
 *   `convertElementToCssSelector()` 把元素转成 `#id` 开头的 CSS 路径
 *   ⇒ `querySelectorAll` 直接抛
 *   `SyntaxError: '...' is not a valid selector` ⇒ **用例必红**（uuid 首字符是数字的概率 ~5/8）。
 * - ⇒ 所以这里**一律用「按 label / 角色」的 locator**（不依赖 id）：
 *   `page.getByLabelText('用户')` 会被 pro-components/antd 解析成
 *   `internal:label="用户"s` ⇒ 与 uuid 无关。
 */
function userCombobox() {
  return page.getByLabelText('用户');
}

/** 在「用户」下拉里按姓名远程搜索并选中一个候选。 */
async function pickUser(keyword: string, optionText: string): Promise<void> {
  const item = formItem('用户');
  // ⚠️ **等下拉输入框出现**（不是放宽断言）：#441 升 pro-components 到 3.1.15-9 后，
  //    `ProFormSelect` 要等 `request`（字典）回来才把 Select 连同输入框渲染出来
  //    ⇒ 弹窗刚挂上时这一项里**还没有** input ⇒ 立刻断言会随机红。
  await vi.waitFor(
    () => {
      expect(
        item?.querySelector<HTMLInputElement>('input[role="combobox"]'),
        '「用户」里要有下拉输入框',
      ).toBeTruthy();
    },
    { timeout: 10_000 },
  );

  // ⚠️ 定位用 label（不依赖 uuid id）⇒ 见 userCombobox() 的说明。
  const combobox = userCombobox();
  await combobox.click({ timeout: 20_000 });
  await userEvent.type(combobox, keyword);

  // 远程搜索：关键词要真的发到后端（name 关键字）
  await vi.waitFor(
    () => {
      expect(mocks.listUsers).toHaveBeenCalledWith(
        expect.objectContaining({ name: keyword, page_no: 1, page_size: 100 }),
      );
    },
    { timeout: 10_000 },
  );

  await vi.waitFor(
    () => {
      expect(dropdownOption(optionText), `下拉里要有「${optionText}」`).toBeTruthy();
    },
    { timeout: 10_000 },
  );
  (dropdownOption(optionText) as HTMLElement).click();
}

/** 点某一行里的「移除」⇒ 弹出二次确认。 */
async function clickRemove(name: string): Promise<void> {
  const row = memberRow(name);
  expect(row, `表里要有「${name}」那一行`).toBeTruthy();
  const button = row?.querySelector<HTMLElement>('button');
  expect(button, '那一行要有「移除」按钮').toBeTruthy();
  (button as HTMLElement).click();

  await vi.waitFor(
    () => {
      expect(document.querySelector('.ant-popconfirm'), '二次确认要弹出来').toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/** 确认二次确认（主按钮）。 */
function confirmPopconfirm(): void {
  const button = document.querySelector<HTMLElement>(
    '.ant-popconfirm-buttons .ant-btn-primary',
  );
  expect(button, '二次确认要有主按钮').toBeTruthy();
  (button as HTMLElement).click();
}

/** 取消二次确认（非主按钮）。 */
function cancelPopconfirm(): void {
  const button = document.querySelector<HTMLElement>(
    '.ant-popconfirm-buttons .ant-btn:not(.ant-btn-primary)',
  );
  expect(button, '二次确认要有取消按钮').toBeTruthy();
  (button as HTMLElement).click();
}

/** 一条成员行（形状对齐 ProjectMemberOut）。 */
function member(extra: Record<string, unknown> = {}) {
  return {
    id: 41,
    project_id: 7,
    user_id: 1,
    role_code: 'owner',
    joined_at: '2026-11-01T09:00:00',
    user_info: { id: 1, username: 'zhangsan', name: '张三' },
    ...extra,
  };
}

describe('项目成员页签', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockReturnValue(false);
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_role' ? ROLE_DICT : [],
    }));
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectMembers.mockResolvedValue({ data: [] });
  });

  it('请求期间有载入指示(不是一片空白)', async () => {
    // ⚠️ **请求一直不返回** ⇒ 停在「载入中」那一刻
    mocks.getProjectMembers.mockReturnValue(new Promise(() => {}));

    const { container } = await render(<MembersTab projectId={7} />);

    await vi.waitFor(() => {
      expect(mocks.getProjectMembers).toHaveBeenCalledWith(7);
    });

    // 转圈在 ⇒ 用户知道「正在加载」
    await vi.waitFor(() => {
      expect(spinner(container)).not.toBeNull();
    });
    // 圈得真的占着地方（不是 0×0 的摆设）
    const spin = spinner(container);
    expect(spin, '转圈要在').not.toBeNull();
    const box = spin?.getBoundingClientRect();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.height ?? 0).toBeGreaterThan(0);
  });

  it('数据到了之后圈消失,成员渲染出来', async () => {
    mocks.getProjectMembers.mockResolvedValue({
      data: [member()],
    });

    const { container } = await render(<MembersTab projectId={7} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('张三');
    });
    // 载入指示没了
    expect(spinner(container)).toBeNull();
    // 角色显示**中文标签**，不是线上码
    await vi.waitFor(() => {
      expect(container.textContent).toContain('所有者');
    });
    expect(container.textContent).not.toContain('owner');
  });

  it('「确实没有成员」与「加载中」分得开(空状态,不是圈)', async () => {
    mocks.getProjectMembers.mockResolvedValue({ data: [] });

    const { container } = await render(<MembersTab projectId={7} />);

    // 空状态出来了 ⇒ 说明请求已经结束(不是还在转圈)
    await vi.waitFor(() => {
      expect(emptyState(container)).not.toBeNull();
    });
    expect(spinner(container)).toBeNull();
  });

  it('请求失败 ⇒ 圈也要停(不能永远转)', async () => {
    mocks.getProjectMembers.mockRejectedValue(new Error('boom'));

    const { container } = await render(<MembersTab projectId={7} />);

    await vi.waitFor(() => {
      expect(spinner(container)).toBeNull();
    });
  });
});

/* -------------------------------------------------------------------------- */
/* issue #383：添加成员 / 移除成员                                             */
/* -------------------------------------------------------------------------- */

describe('成员页签：权限码门控（issue #383）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_role' ? ROLE_DICT : [],
    }));
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectMembers.mockResolvedValue({ data: [member()] });
  });

  it('有 member:write 权限码 ⇒ 渲染「添加成员」与「移除」', async () => {
    mocks.hasPermission.mockImplementation(
      (code: string) => code === 'module_pm_project:pm_project:member:write',
    );

    const { container } = await render(<MembersTab projectId={7} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('张三');
    });
    await vi.waitFor(() => {
      expect(
        container.querySelector('button')?.textContent?.trim(),
        '要有「添加成员」按钮',
      ).toBe('添加成员');
    });
    expect(container.textContent).toContain('移除');
  });

  it('没有 member:write 权限码 ⇒ 两个入口都不渲染（不是 disabled）', async () => {
    mocks.hasPermission.mockReturnValue(false);

    const { container } = await render(<MembersTab projectId={7} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('张三');
    });
    // 按钮**不存在**（不是灰着）
    expect(container.textContent).not.toContain('添加成员');
    expect(container.textContent).not.toContain('移除');
  });
});

describe('成员页签：添加成员（issue #383）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_role' ? ROLE_DICT : [],
    }));
    mocks.listUsers.mockResolvedValue({
      data: {
        items: [
          { id: 1, username: 'zhangsan', name: '张三' },
          { id: 2, username: 'lisi', name: '李四' },
        ],
      },
    });
    mocks.getProjectMembers.mockResolvedValue({ data: [member()] });
    mocks.addProjectMember.mockResolvedValue({ data: null });
    mocks.removeProjectMember.mockResolvedValue({ data: null });
  });

  it(
    '弹窗里按姓名远程搜索选中用户；角色默认「成员」；提交带 role_code 并刷新列表',
    async () => {
      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });

      // 打开弹窗
      const addButton = Array.from(
        container.querySelectorAll<HTMLElement>('button'),
      ).find((b) => b.textContent?.trim() === '添加成员');
      expect(addButton, '要有「添加成员」按钮').toBeTruthy();
      (addButton as HTMLElement).click();
      await waitForModal();

      // 角色默认「成员」（五档里的中间那档）
      // ⚠️ **给足等待时间**（不是放宽断言）：角色字典是异步取的，
      //    全量并行跑时 1s 的默认超时偶尔不够 ⇒ 这里给 10s（值仍必须精确是「成员」）。
      await vi.waitFor(
        () => {
          expect(selectText('角色'), '角色默认是「成员」').toBe('成员');
        },
        { timeout: 10_000 },
      );

      // 用户：远程搜索
      await pickUser('李', '李四');

      // 提交
      const okButton = page.getByRole('button', { name: /确\s*[定认]/ });
      await okButton.click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(mocks.addProjectMember).toHaveBeenCalledWith({
          project_id: 7,
          user_id: 2,
          role_code: 'member',
        });
      });

      // 提交成功 ⇒ 弹窗关闭 + 成员表重新拉取
      await vi.waitFor(() => {
        expect(formItem('用户'), '提交成功后弹窗要关闭').toBeFalsy();
      });
      await vi.waitFor(() => {
        expect(mocks.getProjectMembers.mock.calls.length).toBeGreaterThan(1);
      });
    },
    60_000,
  );

  it(
    '提交失败 ⇒ 弹窗内给出可读提示；成员表保持原样',
    async () => {
      // 后端说「这个人已经是成员了」（业务错误 ⇒ BizError 形态）
      mocks.addProjectMember.mockRejectedValue(
        Object.assign(new Error('该用户已在项目成员中'), {
          name: 'BizError',
          info: { code: 400, msg: '该用户已在项目成员中', data: null },
        }),
      );

      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });
      const addButton = Array.from(
        container.querySelectorAll<HTMLElement>('button'),
      ).find((b) => b.textContent?.trim() === '添加成员');
      (addButton as HTMLElement).click();
      await waitForModal();

      await pickUser('李', '李四');
      await page.getByRole('button', { name: /确\s*[定认]/ }).click({
        timeout: 30_000,
      });

      // 弹窗**不关**，并给出可读提示
      await vi.waitFor(() => {
        expect(
          document.querySelector('.ant-modal')?.textContent,
          '弹窗里要给出可读提示',
        ).toContain('该用户已在项目成员中');
      });
      expect(formItem('用户'), '失败时弹窗要保持打开').toBeTruthy();

      // 成员表保持原样（没有重新拉取）
      expect(mocks.getProjectMembers.mock.calls.length).toBe(1);
    },
    60_000,
  );

  it(
    '已在列表里的用户不出现在候选里（前端过滤）',
    async () => {
      // 成员表里已有张三(user_id=1)；用户候选里也有他 ⇒ 他不该出现在下拉里
      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });
      const addButton = Array.from(
        container.querySelectorAll<HTMLElement>('button'),
      ).find((b) => b.textContent?.trim() === '添加成员');
      (addButton as HTMLElement).click();
      await waitForModal();

      const item = formItem('用户');
      // ⚠️ **等下拉输入框出现**（不是放宽断言）⇒ 见 pickUser() 里的说明。
      await vi.waitFor(
        () => {
          expect(
            item?.querySelector<HTMLInputElement>('input[role="combobox"]'),
            '「用户」里要有下拉输入框',
          ).toBeTruthy();
        },
        { timeout: 10_000 },
      );
      // ⚠️ 定位用 label（不依赖 uuid id）⇒ 见文件里 userCombobox() 的说明。
      await userCombobox().click({ timeout: 20_000 });

      await vi.waitFor(
        () => {
          expect(dropdownOption('李四'), '下拉里要有李四').toBeTruthy();
        },
        { timeout: 10_000 },
      );
      // 已在列表里的张三**不在**候选里
      expect(dropdownOption('张三')).toBeFalsy();
    },
    60_000,
  );
});

describe('成员页签：移除成员（issue #383）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockReturnValue(true);
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_role' ? ROLE_DICT : [],
    }));
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectMembers.mockResolvedValue({ data: [member()] });
    mocks.removeProjectMember.mockResolvedValue({ data: null });
  });

  it(
    '移除 ⇒ 二次确认 ⇒ 确认后刷新列表',
    async () => {
      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });

      await clickRemove('张三');
      confirmPopconfirm();

      await vi.waitFor(() => {
        expect(mocks.removeProjectMember).toHaveBeenCalledWith({
          project_id: 7,
          user_id: 1,
        });
      });
      // 确认后成员表重新拉取
      await vi.waitFor(() => {
        expect(mocks.getProjectMembers.mock.calls.length).toBeGreaterThan(1);
      });
    },
    60_000,
  );

  it(
    '取消二次确认 ⇒ 不动（不发请求）',
    async () => {
      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });

      await clickRemove('张三');
      cancelPopconfirm();

      // 不发请求
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(mocks.removeProjectMember).not.toHaveBeenCalled();
      expect(mocks.getProjectMembers.mock.calls.length).toBe(1);
      expect(container.textContent).toContain('张三');
    },
    60_000,
  );

  it(
    '移除失败 ⇒ 给出可读提示；该成员仍在列表里',
    async () => {
      mocks.removeProjectMember.mockRejectedValue(
        Object.assign(new Error('移除失败'), {
          name: 'BizError',
          info: { code: 500, msg: '成员不存在或已被移除', data: null },
        }),
      );

      const { container } = await render(<MembersTab projectId={7} />);

      await vi.waitFor(() => {
        expect(container.textContent).toContain('张三');
      });

      await clickRemove('张三');
      confirmPopconfirm();

      await vi.waitFor(() => {
        expect(container.textContent).toContain('成员不存在或已被移除');
      });
      // 该成员仍在列表里（表没被动过）
      expect(container.textContent).toContain('张三');
      expect(mocks.getProjectMembers.mock.calls.length).toBe(1);
    },
    60_000,
  );
});

/**
 * ⭐ **项目负责人不可移除**（issue #593）。
 *
 * 人 2026-12-24 原话：「我可以增加成员，但是在该项目里面，不能删除我」
 * ⇒ 澄清：「**项目负责人是不能删除的，谁都删除不了**」
 *
 * 钉死三件事：
 * 1. **负责人那一行不渲染「移除」按钮**（不是 disabled）；
 * 2. **其他成员照常**有「移除」；
 * 3. ⛔ **没有 `member:write` 权限 ⇒ 仍不渲染操作列**（老口径不变）。
 */
describe('成员页签：⭐ 项目负责人不可移除（issue #593）', () => {
  /** 负责人（user_id = 1 · 张三） */
  const OWNER = member({ id: 41, user_id: 1, role_code: 'manager' });
  /** 普通成员（user_id = 2 · 李四） */
  const OTHER = member({
    id: 42,
    user_id: 2,
    role_code: 'member',
    user_info: { id: 2, username: 'lisi', name: '李四' },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.hasPermission.mockImplementation(
      (code: string) => code === 'module_pm_project:pm_project:member:write',
    );
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: dictType === 'module_pm_project_role' ? ROLE_DICT : [],
    }));
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.getProjectMembers.mockResolvedValue({ data: [OWNER, OTHER] });
  });

  it('负责人那一行**没有**「移除」按钮（谁都删不了）', async () => {
    const { container } = await render(<MembersTab projectId={7} ownerId={1} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('张三');
    });

    const ownerRow = memberRow('张三');
    expect(ownerRow, '负责人那一行没渲染出来').toBeTruthy();
    expect(
      ownerRow?.textContent,
      '负责人那一行还有「移除」按钮 ⇒ 谁都能删负责人',
    ).not.toContain('移除');
    // 那一行照样显示（角色按后端返回的 role_code 显示）
    expect(ownerRow?.textContent).toContain('管理者');
  });

  it('其他成员**照常**有「移除」按钮', async () => {
    const { container } = await render(<MembersTab projectId={7} ownerId={1} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('李四');
    });

    const otherRow = memberRow('李四');
    expect(otherRow?.textContent).toContain('移除');
  });

  it('⛔ 没有 member:write 权限 ⇒ 仍不渲染操作列（老口径不变）', async () => {
    mocks.hasPermission.mockReturnValue(false);

    const { container } = await render(<MembersTab projectId={7} ownerId={1} />);

    await vi.waitFor(() => {
      expect(container.textContent).toContain('张三');
    });
    expect(container.textContent).not.toContain('移除');
    expect(container.textContent).not.toContain('添加成员');
  });
});
