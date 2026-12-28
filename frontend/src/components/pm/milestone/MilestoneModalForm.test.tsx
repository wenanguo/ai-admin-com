/**
 * **里程碑弹窗**的测试（issue #618）。
 *
 * 钉死三件事：
 *
 * 1. **字段顺序**：里程碑名称在前（左）· 所属项目紧随其后（右）—— 同一行；
 * 2. **项目详情「里程碑」页签模式**（传了 `projectId`）：新增 / 编辑都**不渲染**
 *    「所属项目」下拉框（DOM 里没有该表单项 · 不加只读提示文字）；
 *    `project_id` 自动用当前项目（新增）/ 记录自身的 `project_id`（编辑）并随提交发出；
 * 3. **菜单页模式**（不传 `projectId`）：所属项目下拉框照旧显示（必填校验不变）。
 *
 * ⚠️ **为什么是浏览器模式**：要断言的是**真实 DOM**（表单项在不在 · 先后顺序）
 *    ⇒ 本仓的 vitest 跑 browser mode。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import type {
  MilestoneCreateParams,
  MilestoneOut,
} from '@/services/api/pm/milestone';
import MilestoneModalForm from './MilestoneModalForm';

const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getDictDataByType: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_milestone_status: [
    { dict_label: '未开始', dict_value: 'upcoming' },
    { dict_label: '进行中', dict_value: 'in_progress' },
  ],
};

/** 一条里程碑记录（字段齐 ⇒ 表单校验能过） */
function milestoneRow(extra: Partial<MilestoneOut> = {}): MilestoneOut {
  return {
    id: 1,
    project_id: 7,
    name: '需求分析',
    description: '需求阶段',
    start_date: '2026-12-01',
    due_date: '2026-12-20',
    status_code: 'in_progress',
    deliverables: null,
    sort_order: 1,
    ...extra,
  };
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

/** 弹窗里的表单项 label 文案（按 DOM 顺序） */
function formLabels(): string[] {
  return formItems().map(
    (item) => item.querySelector('label')?.textContent?.trim() ?? '',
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

/** 当前可见的日期面板里「今天」那一格（多个面板时取最后一个 = 刚打开的那个） */
function visiblePickerToday(): HTMLElement | null {
  const panels = document.querySelectorAll(
    '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)',
  );
  const panel = panels[panels.length - 1];
  return panel?.querySelector<HTMLElement>('td.ant-picker-cell-today') ?? null;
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
  record?: MilestoneOut;
  projectId?: number;
} = {}) {
  const onSubmit = vi.fn(async (_values: MilestoneCreateParams) => true);
  const result = await render(
    <MilestoneModalForm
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

describe('里程碑弹窗（issue #618）', () => {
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
  });

  afterEach(async () => {
    await cleanup();
  });

  it('字段顺序：里程碑名称在前（左）· 所属项目紧随其后（右）', async () => {
    await renderModal();

    const labels = formLabels();
    const nameAt = labels.indexOf('里程碑名称');
    const projectAt = labels.indexOf('所属项目');

    expect(nameAt, '要有「里程碑名称」').toBeGreaterThanOrEqual(0);
    expect(projectAt, '菜单模式要有「所属项目」').toBeGreaterThanOrEqual(0);
    expect(
      nameAt,
      '里程碑名称必须排在所属项目之前（同一行里名称在左）',
    ).toBeLessThan(projectAt);
    // 两者紧挨着（中间不夹别的字段）
    expect(projectAt).toBe(nameAt + 1);
  });

  it('项目详情模式 · 新增：没有「所属项目」下拉框，提交带当前 project_id', async () => {
    const { onSubmit } = await renderModal({ projectId: 7 });

    expect(
      formItem('所属项目'),
      '项目详情页签里新增里程碑不该出现「所属项目」下拉框',
    ).toBeFalsy();
    // ⛔ 不加只读提示文字
    expect(document.querySelector('.ant-modal')?.textContent ?? '').not.toContain(
      '当前项目',
    );

    // 填必填项（名称 + 状态 + 开始/截止日期）
    const nameInput = formItem('里程碑名称')?.querySelector('input');
    expect(nameInput, '要有里程碑名称输入框').toBeTruthy();
    /*
      ⚠️ 不用 `userEvent.type`：antd 的 id 是 nanoid 拼的（首字符是数字）
      ⇒ 不是合法 CSS 选择器（本仓踩过的坑）⇒ 直接在 DOM 上写值 + 发 input 事件。
    */
    setInputValue(nameInput as HTMLInputElement, '新里程碑');

    // 状态：下拉是字典驱动的（异步加载）⇒ 等它渲染出来再点
    await vi.waitFor(
      () => {
        expect(
          formItem('状态')?.querySelector('.ant-select'),
          '状态下拉要渲染出来（字典异步加载）',
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    const statusSelect = formItem('状态')?.querySelector<HTMLElement>(
      '.ant-select',
    );
    expect(statusSelect, '要有状态下拉').toBeTruthy();
    // ⚠️ antd v6 的下拉靠 pointer 事件打开（DOM 层的 .click() 打不开）
    const combo = formItem('状态')?.querySelector<HTMLElement>(
      'input[role="combobox"]',
    );
    expect(combo, '状态下拉里要有 combobox 输入框').toBeTruthy();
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
          document.querySelectorAll('.ant-select-item-option').length,
        ).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
    const option = Array.from(
      document.querySelectorAll<HTMLElement>('.ant-select-item-option'),
    ).find((el) => el.textContent?.trim() === '未开始');
    expect(option, '下拉里要有「未开始」').toBeTruthy();
    (option as HTMLElement).click();

    // 开始 / 截止日期：点开面板选「今天」那一格
    for (const label of ['开始日期', '截止日期']) {
      const picker = formItem(label)?.querySelector<HTMLElement>('.ant-picker');
      expect(picker, `要有${label}选择器`).toBeTruthy();
      (picker as HTMLElement).querySelector<HTMLElement>('input')?.click();
      await vi.waitFor(
        () => {
          expect(
            visiblePickerToday(),
            `${label}的日期面板要打开`,
          ).toBeTruthy();
        },
        { timeout: 10_000 },
      );
      visiblePickerToday()?.click();
    }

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
    expect(payload.name).toBe('新里程碑');
    expect(payload.status_code).toBe('upcoming');
  });

  it('项目详情模式 · 编辑：没有「所属项目」下拉框，提交用记录自身的 project_id', async () => {
    const { onSubmit } = await renderModal({
      record: milestoneRow({ project_id: 7 }),
      projectId: 7,
    });

    expect(
      formItem('所属项目'),
      '项目详情页签里编辑里程碑不该出现「所属项目」下拉框',
    ).toBeFalsy();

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
    expect(payload.name).toBe('需求分析');
    expect(payload.status_code).toBe('in_progress');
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
    await renderModal({ record: milestoneRow({ project_id: 7 }) });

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
});
