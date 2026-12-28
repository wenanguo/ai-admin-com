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
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import type { RiskCreateParams, RiskOut } from '@/services/api/pm/risk';
import RiskModalForm from './RiskModalForm';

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
} = {}) {
  const onSubmit = vi.fn(async (_values: RiskCreateParams) => true);
  const result = await render(
    <RiskModalForm
      open
      record={options.record}
      projectId={options.projectId}
      onOpenChange={() => {}}
      onSubmit={onSubmit}
    />,
  );
  await waitForModal();
  return { ...result, onSubmit };
}

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('风险弹窗（issue #621）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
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

  it('项目详情模式 · 新增：没有「所属项目」下拉框', async () => {
    await renderModal({ projectId: 7 });

    expect(
      formItem('所属项目'),
      '项目详情页签里新增风险不该出现「所属项目」下拉框',
    ).toBeFalsy();
    // ⛔ 不加只读提示文字
    expect(document.querySelector('.ant-modal')?.textContent ?? '').not.toContain(
      '当前项目',
    );
  });

  it('项目详情模式 · 编辑：没有「所属项目」下拉框', async () => {
    await renderModal({ record: riskRow({ project_id: 7 }), projectId: 7 });

    expect(
      formItem('所属项目'),
      '项目详情页签里编辑风险不该出现「所属项目」下拉框',
    ).toBeFalsy();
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
    expect(payload.title).toBe('第三方接口交付延期');
    expect(payload.category_code).toBe('schedule');
  });
});
