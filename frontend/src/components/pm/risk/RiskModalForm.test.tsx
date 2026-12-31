/**
 * **风险弹窗**的测试（issue #621）。
 *
 * 钉死三件事：
 *
 * 1. **项目详情「风险」页签模式**（传了 `projectId`）：新增 / 编辑都**不渲染**
 *    「所属项目」下拉框（DOM 里没有该表单项 · 不加只读提示文字）；
 *    `project_id` 自动用当前项目（新增）/ 记录自身的 `project_id`（编辑）并随提交发出；
 * 2. **菜单页模式**（不传 `projectId`）：所属项目下拉框照旧显示（必填校验不变）；
 * 3. 提交载荷的形状不变（`project_id` 必填有值）。
 *
 * ⚠️ **为什么是浏览器模式**：要断言的是**真实 DOM**（表单项在不在）
 *    ⇒ 本仓的 vitest 跑 browser mode。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import { clearFirstPageCache } from '@/components/pm/candidateFirstPage';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import type { RiskCreateParams, RiskOut } from '@/services/api/pm/risk';
import RiskModalForm from './RiskModalForm';

/** 当前登录用户（issue #644：新增时负责人默认是「我」） */
const CURRENT_USER_ID = 9;
const CURRENT_USER_NAME = '我自己';

vi.mock('@umijs/max', () => ({
  useModel: () => ({
    initialState: {
      currentUser: { id: CURRENT_USER_ID, name: CURRENT_USER_NAME },
    },
  }),
}));

const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_risk_category: [
    { dict_label: '进度风险', dict_value: 'schedule' },
    { dict_label: '合规风险', dict_value: 'compliance' },
  ],
  module_pm_risk_status: [
    { dict_label: '已识别', dict_value: 'identified' },
    { dict_label: '缓解中', dict_value: 'mitigating' },
  ],
};

/** 一条风险记录（字段齐 ⇒ 表单校验能过） */
function riskRow(extra: Partial<RiskOut> = {}): RiskOut {
  return {
    id: 3,
    project_id: 7,
    title: '第三方接口交付延期',
    description: '供应商要多两周',
    category_code: 'schedule',
    probability: 3,
    impact: 5,
    status_code: 'identified',
    owner_id: 2,
    mitigation_plan: '先做降级方案',
    contingency_plan: null,
    due_date: null,
    trigger_date: null,
    score: 15,
    ...extra,
  } as RiskOut;
}

/* -------------------------------------------------------------------------- */
/* 定位小工具                                                                  */
/* -------------------------------------------------------------------------- */

/** 弹窗里的全部表单项（按 DOM 顺序） */
function formItems(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'),
  );
}

/** 弹窗里的表单项（按 label 文案**精确**匹配） */
function formItem(label: string): HTMLElement | null {
  return (
    formItems().find(
      (item) => item.querySelector('label')?.textContent?.trim() === label,
    ) ?? null
  );
}

/** 等弹窗真的挂上（ModalForm 是 portal 渲染的 ⇒ 看 document）。 */
async function waitForModal(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(formItems().length).toBeGreaterThan(0);
    },
    { timeout: 10_000 },
  );
}

/** 在 DOM 上直接写值（绕过 antd 的 nanoid id 选择器问题） */
function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * 在弹窗的下拉里选一个候选（选项在 portal 里 ⇒ 按文案找）。
 *
 * ⚠️ **只认最后一个可见的下拉面板**：antd 会把旧面板留在 DOM 里（只是隐藏）
 *    ⇒ 多个下拉的候选文案可能一样（「概率」与「影响」都是 1-5）⇒ 必须限定到
 *    **刚打开的那个**面板，否则会点到别的下拉的同名候选。
 */
async function pickOption(label: string, optionText: string): Promise<void> {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  await vi.waitFor(
    () => {
      expect(
        item?.querySelector<HTMLElement>('input[role="combobox"]'),
        `表单项「${label}」里要有下拉输入框`,
      ).toBeTruthy();
    },
    { timeout: 10_000 },
  );
  const combo = item?.querySelector<HTMLElement>('input[role="combobox"]');
  // ⚠️ antd v6 的下拉靠 pointer 事件打开（DOM 层的 .click() 打不开）
  (combo as HTMLElement).dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true }),
  );
  (combo as HTMLElement).dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true }),
  );
  (combo as HTMLElement).click();
  await vi.waitFor(
    () => {
      expect(
        visibleDropdownOptions().length,
        `下拉「${label}」要打开`,
      ).toBeGreaterThan(0);
    },
    { timeout: 10_000 },
  );
  const option = visibleDropdownOptions().find(
    (el) => el.textContent?.trim() === optionText,
  );
  expect(option, `下拉「${label}」里要有「${optionText}」这个候选`).toBeTruthy();
  (option as HTMLElement).click();
  // 关掉这个面板（不然下一个下拉打开时会有两个可见面板）
  (combo as HTMLElement).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
}

/** 当前**可见**的下拉面板里的候选项（只认最后一个面板）。 */
function visibleDropdownOptions(): HTMLElement[] {
  const panels = document.querySelectorAll(
    '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
  );
  const panel = panels[panels.length - 1];
  return Array.from(
    panel?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? [],
  );
}

/** 点弹窗里的「确定」 */
async function clickSubmit(): Promise<void> {
  await waitForSubmitButtonReady();
  const button = document.querySelector<HTMLButtonElement>(
    '.ant-modal-footer button.ant-btn-primary',
  );
  expect(button, '弹窗里没有提交按钮').toBeTruthy();
  button?.click();
}

/** 渲染弹窗（不给 record = 新增） */
async function renderModal(options: {
  record?: RiskOut;
  projectId?: number;
  projectName?: string | null;
} = {}) {
  const onSubmit = vi.fn(async (_values: RiskCreateParams) => true);
  const result = await render(
    <RiskModalForm
      open
      record={options.record}
      projectId={options.projectId}
      projectName={options.projectName}
      onOpenChange={() => {}}
      onSubmit={onSubmit}
    />,
  );
  await waitForModal();
  return { ...result, onSubmit };
}

/**
 * 「所属项目」是不是**不可操作**（issue #659）。
 *
 * antd 的 disabled Select 根节点上有 `ant-select-disabled` 类 ⇒ 用它判。
 */
function isProjectSelectDisabled(): boolean {
  const select = formItem('所属项目')?.querySelector('.ant-select');
  return Boolean(select?.classList.contains('ant-select-disabled'));
}

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('风险弹窗（issue #621）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: DICTS[dictType] ?? [],
    }));
    mocks.listProjects.mockResolvedValue({
      data: {
        items: [
          { id: 7, name: 'AIPM 核心项目' },
          { id: 8, name: '另一个项目' },
        ],
      },
    });
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 2, name: '李四', username: 'lisi' }] },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('项目详情模式 · 新增：「所属项目」显示但不可操作', async () => {
    await renderModal({ projectId: 7, projectName: 'AIPM 核心项目' });

    // ⭐ issue #659：**显示出来但不可操作**（不是「不渲染」）
    expect(
      formItem('所属项目'),
      '项目详情页签里新增风险要显示「所属项目」这一行（行位置固定）',
    ).toBeTruthy();
    // ⭐ 不可操作（disabled ⇒ 灰底、点不开、搜不了）
    await vi.waitFor(
      () => {
        expect(
          isProjectSelectDisabled(),
          '「所属项目」要不可操作（disabled ⇒ 灰底、点不开、搜不了）',
        ).toBe(true);
      },
      { timeout: 10_000 },
    );
    expect(
      formItem('所属项目')?.textContent ?? '',
      '「所属项目」要显示当前项目的名字',
    ).toContain('AIPM 核心项目');
    // ⛔ 不加只读提示文字
    expect(document.querySelector('.ant-modal')?.textContent ?? '').not.toContain(
      '当前项目',
    );
  });

  it('项目详情模式 · 编辑：「所属项目」显示但不可操作', async () => {
    await renderModal({
      record: riskRow({ project_id: 7 }),
      projectId: 7,
      projectName: 'AIPM 核心项目',
    });

    expect(
      formItem('所属项目'),
      '项目详情页签里编辑风险要显示「所属项目」这一行（行位置固定）',
    ).toBeTruthy();
    await vi.waitFor(
      () => {
        expect(
          isProjectSelectDisabled(),
          '「所属项目」要不可操作（disabled）',
        ).toBe(true);
      },
      { timeout: 10_000 },
    );
  });

  it('菜单页模式（不传 projectId）：所属项目下拉框照旧显示，且必填', async () => {
    await renderModal();

    expect(
      formItem('所属项目'),
      '菜单页模式要照旧显示「所属项目」下拉框',
    ).toBeTruthy();

    // 必填校验不变：什么都不填点确定 ⇒ 报「请选择所属项目」
    await clickSubmit();
    await vi.waitFor(
      () => {
        expect(document.body.textContent ?? '').toContain('请选择所属项目');
      },
      { timeout: 10_000 },
    );
  });

  it('菜单页模式 · 编辑：所属项目下拉框回显记录的项目', async () => {
    await renderModal({ record: riskRow({ project_id: 7 }) });

    expect(formItem('所属项目'), '菜单页模式编辑时也要有下拉框').toBeTruthy();
    await vi.waitFor(
      () => {
        expect(
          formItem('所属项目')?.textContent ?? '',
          '下拉要把 project_id 回显成项目名',
        ).toContain('AIPM 核心项目');
      },
      { timeout: 10_000 },
    );
  });

  it('项目详情模式 · 新增：提交带当前项目的 project_id', async () => {
    const { onSubmit } = await renderModal({ projectId: 7 });

    // 填必填项（标题 + 分类 + 概率 + 影响 + 状态 + 负责人）
    const titleInput = formItem('风险标题')?.querySelector('input');
    expect(titleInput, '要有风险标题输入框').toBeTruthy();
    setInputValue(titleInput as HTMLInputElement, '新风险');

    // 分类 / 状态是字典驱动的（异步加载）⇒ 等它渲染出来再点
    await pickOption('分类', '进度风险');
    await pickOption('状态', '已识别');

    // 概率 / 影响是固定候选（1-5）
    await pickOption('概率', '3');
    await pickOption('影响', '5');

    // 负责人（远程搜索）
    await pickOption('负责人', '李四');

    await clickSubmit();
    await vi.waitFor(
      () => {
        expect(onSubmit).toHaveBeenCalled();
      },
      { timeout: 10_000 },
    );

    const payload = onSubmit.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(payload.project_id, 'project_id 自动用当前项目').toBe(7);
    expect(payload.title).toBe('新风险');
    expect(payload.category_code).toBe('schedule');
    expect(payload.status_code).toBe('identified');
    expect(payload.probability).toBe(3);
    expect(payload.impact).toBe(5);
  });

  it('项目详情模式 · 编辑：提交带记录自身的 project_id', async () => {
    const { onSubmit } = await renderModal({
      record: riskRow({ project_id: 7 }),
      projectId: 7,
    });

    await clickSubmit();
    await vi.waitFor(
      () => {
        expect(onSubmit).toHaveBeenCalled();
      },
      { timeout: 10_000 },
    );

    const payload = onSubmit.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(payload.project_id, 'project_id 用记录自身的').toBe(7);
    expect(payload.title, '标题用记录原值').toBe('第三方接口交付延期');
    expect(payload.category_code, '分类用记录原值').toBe('schedule');
  });
});

describe('风险弹窗：新增默认值 + 描述挪到最后（issue #644）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: DICTS[dictType] ?? [],
    }));
    mocks.listProjects.mockResolvedValue({
      data: {
        items: [
          { id: 7, name: 'AIPM 核心项目' },
          { id: 8, name: '另一个项目' },
        ],
      },
    });
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 2, name: '李四', username: 'lisi' }] },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  /**
   * 下拉里**已选中**的那一项的文案（预选值的显示）。
   *
   * ⚠️ antd v6 的单选下拉把选中项渲染成 `.ant-select-content-value`
   *    （不是老版本的 `.ant-select-selection-item`）⇒ 定位要用这个类。
   */
  function selectedText(label: string): string {
    return (
      formItem(label)
        ?.querySelector('.ant-select-content-value')
        ?.textContent?.trim() ?? ''
    );
  }

  /** 弹窗里的表单项 label 文案（按 DOM 顺序） */
  function formLabels(): string[] {
    return formItems().map(
      (item) => item.querySelector('label')?.textContent?.trim() ?? '',
    );
  }

  it('新增时五个默认值已预选（分类 进度 / 概率 1 / 影响 1 / 状态 已识别 / 负责人 我自己）', async () => {
    await renderModal({ projectId: 7 });

    // 字典驱动的两个下拉要等字典回来
    await vi.waitFor(
      () => {
        expect(selectedText('分类'), '分类下拉要渲染出来').not.toBe('');
      },
      { timeout: 10_000 },
    );

    expect(selectedText('分类'), '新增时分类默认是「进度风险」').toBe('进度风险');
    expect(selectedText('概率'), '新增时概率默认是 1').toBe('1');
    expect(selectedText('影响'), '新增时影响默认是 1').toBe('1');
    expect(selectedText('状态'), '新增时状态默认是「已识别」').toBe('已识别');
    await vi.waitFor(
      () => {
        expect(selectedText('负责人'), '负责人下拉要渲染出来').not.toBe('');
      },
      { timeout: 10_000 },
    );
    expect(selectedText('负责人'), '新增时负责人默认是当前登录用户').toBe(
      CURRENT_USER_NAME,
    );
  });

  it('新增时默认值真的进提交体（不点下拉也能提交）', async () => {
    const { onSubmit } = await renderModal({ projectId: 7 });

    const titleInput = formItem('风险标题')?.querySelector('input');
    expect(titleInput, '要有风险标题输入框').toBeTruthy();
    setInputValue(titleInput as HTMLInputElement, '新风险');

    await clickSubmit();
    await vi.waitFor(
      () => {
        expect(onSubmit).toHaveBeenCalled();
      },
      { timeout: 10_000 },
    );

    const payload = onSubmit.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(payload.category_code, '分类默认 进度').toBe('schedule');
    expect(payload.probability, '概率默认 1').toBe(1);
    expect(payload.impact, '影响默认 1').toBe(1);
    expect(payload.status_code, '状态默认 已识别').toBe('identified');
    expect(payload.owner_id, '负责人默认当前登录用户').toBe(CURRENT_USER_ID);
    // score = 概率 × 影响（前端算）
    expect(payload.score).toBe(1);
  });

  it('编辑时五个字段显示记录原值（不被默认值覆盖）', async () => {
    await renderModal({
      record: riskRow({
        project_id: 7,
        category_code: 'compliance',
        probability: 3,
        impact: 5,
        status_code: 'mitigating',
        owner_id: 2,
      }),
      projectId: 7,
    });

    await vi.waitFor(
      () => {
        expect(selectedText('分类'), '分类下拉要渲染出来').not.toBe('');
      },
      { timeout: 10_000 },
    );

    expect(selectedText('分类'), '分类是记录原值').toBe('合规风险');
    expect(selectedText('概率'), '概率是记录原值').toBe('3');
    expect(selectedText('影响'), '影响是记录原值').toBe('5');
    expect(selectedText('状态'), '状态是记录原值').toBe('缓解中');
    await vi.waitFor(
      () => {
        expect(selectedText('负责人'), '负责人下拉要渲染出来').not.toBe('');
      },
      { timeout: 10_000 },
    );
    expect(selectedText('负责人'), '负责人是记录原值（不是我）').toBe('李四');
  });

  it('「风险描述」在最后一项', async () => {
    await renderModal({ projectId: 7 });

    const labels = formLabels();
    expect(labels, '要有「风险描述」').toContain('风险描述');
    expect(labels[labels.length - 1], '「风险描述」必须是最后一项').toBe(
      '风险描述',
    );
  });
});

/**
 * **字段顺序**（issue #671）—— 第一行：**风险标题在左 · 所属项目在右**。
 *
 * ⭐ 与里程碑弹窗 #618 的口径一致（名称在左 · 所属项目在右）。
 * ⇒ 两列栅格（`colProps={{ span: 12 }}`）⇒ **先渲染的占左边**。
 */
describe('风险弹窗：字段顺序（issue #671）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
    mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
      data: DICTS[dictType] ?? [],
    }));
    mocks.listProjects.mockResolvedValue({
      data: {
        items: [
          { id: 7, name: 'AIPM 核心项目' },
          { id: 8, name: '另一个项目' },
        ],
      },
    });
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 2, name: '李四', username: 'lisi' }] },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  /** 弹窗里的表单项 label 文案（按 DOM 顺序） */
  function formLabels(): string[] {
    return formItems().map(
      (item) => item.querySelector('label')?.textContent?.trim() ?? '',
    );
  }

  /** 断言「风险标题在左 · 所属项目在右（且挨着）」 */
  function expectTitleThenProject(): void {
    const labels = formLabels();
    const titleAt = labels.indexOf('风险标题');
    const projectAt = labels.indexOf('所属项目');
    expect(titleAt, '要有「风险标题」').toBeGreaterThanOrEqual(0);
    expect(projectAt, '要有「所属项目」').toBeGreaterThanOrEqual(0);
    expect(
      titleAt,
      '风险标题必须排在所属项目之前（同一行里标题在左）',
    ).toBeLessThan(projectAt);
    // 两者紧挨着（中间不夹别的字段）
    expect(projectAt, '两者要挨着（中间不夹别的字段）').toBe(titleAt + 1);
  }

  it('菜单页模式：第一行是「风险标题」在左 ·「所属项目」在右', async () => {
    await renderModal();
    expectTitleThenProject();
  });

  it('项目详情模式：第一行同样是「风险标题」在左 ·「所属项目」在右（那条是 disabled 的）', async () => {
    await renderModal({ projectId: 7 });
    expectTitleThenProject();
  });
});
