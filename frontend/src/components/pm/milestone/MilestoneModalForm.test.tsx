/**
 * **里程碑弹窗**的测试（issue #618 · #622）。
 *
 * issue #618 钉死三件事：
 *
 * 1. **字段顺序**：里程碑名称在前（左）· 所属项目紧随其后（右）—— 同一行；
 * 2. **项目详情「里程碑」页签模式**（传了 `projectId`）：新增 / 编辑都**不渲染**
 *    「所属项目」下拉框（DOM 里没有该表单项 · 不加只读提示文字）；
 *    `project_id` 自动用当前项目（新增）/ 记录自身的 `project_id`（编辑）并随提交发出；
 * 3. **菜单页模式**（不传 `projectId`）：所属项目下拉框照旧显示（必填校验不变）。
 *
 * issue #622 钉死「计划起止」：两个日期框合成一个范围选择器 ⇒
 * 表单里只有一个日期控件（没有「开始日期」「截止日期」两个表单项）·
 * 编辑回填把两个日期合成一个范围 · 提交拆回 `start_date` / `due_date` 两个字段
 * （`date_range` 不许漏给后端）· 必填校验保留（「请选择计划起止日期」）。
 *
 * ⚠️ **为什么是浏览器模式**：要断言的是**真实 DOM**（表单项在不在 · 先后顺序）
 *    ⇒ 本仓的 vitest 跑 browser mode。
 */

import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { clearFirstPageCache } from '@/components/pm/candidateFirstPage';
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

/** 范围选择器的两个输入框（开始 / 截止） */
function rangeInputs(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>(
      '.ant-modal .ant-picker-range input',
    ),
  );
}

/**
 * 在「计划起止」范围选择器里选「今天 ~ 今天」（点日历格子，像真人那样）。
 *
 * ⚠️ 选完开始日期**面板不关**（在等结束日期）⇒ 再点同一格就是截止日期。
 */
async function pickRangeToday(): Promise<void> {
  // ⚠️ 等范围框真的挂上（字典/下拉重渲染的瞬间可能还查不到 ⇒ 直接断言会 flaky）
  await vi.waitFor(
    () => {
      expect(rangeInputs().length, '范围选择器要有两个输入框').toBe(2);
    },
    { timeout: 10_000 },
  );
  rangeInputs()[0].click();
  await vi.waitFor(
    () => {
      expect(visiblePickerToday(), '范围选择器的日期面板要打开').toBeTruthy();
    },
    { timeout: 10_000 },
  );
  visiblePickerToday()?.click();
  await vi.waitFor(
    () => {
      expect(rangeInputs()[0].value, '开始日期要选中').toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
    },
    { timeout: 10_000 },
  );
  // 第二次点同一格 = 截止日期（同一天）
  visiblePickerToday()?.click();
  await vi.waitFor(
    () => {
      expect(rangeInputs()[1].value, '截止日期要选中').toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
    },
    { timeout: 10_000 },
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
async function renderModal(
  options: {
    record?: MilestoneOut;
    projectId?: number;
    projectName?: string | null;
  } = {},
) {
  const onSubmit = vi.fn(async (_values: MilestoneCreateParams) => true);
  const result = await render(
    <MilestoneModalForm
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

describe('里程碑弹窗（issue #618）', () => {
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

  it('项目详情模式 · 新增：「所属项目」显示但不可操作，提交带当前 project_id', async () => {
    const { onSubmit } = await renderModal({
      projectId: 7,
      projectName: 'AIPM 核心项目',
    });

    // ⭐ issue #659：**显示出来但不可操作**（不是「不渲染」）
    expect(
      formItem('所属项目'),
      '项目详情页签里新增里程碑要显示「所属项目」这一行（行位置固定）',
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
    // 显示的是**项目名**（不是裸 id）
    expect(
      formItem('所属项目')?.textContent ?? '',
      '「所属项目」要显示当前项目的名字',
    ).toContain('AIPM 核心项目');
    // ⛔ 不加只读提示文字
    expect(
      document.querySelector('.ant-modal')?.textContent ?? '',
    ).not.toContain('当前项目');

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
    const statusSelect =
      formItem('状态')?.querySelector<HTMLElement>('.ant-select');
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

    // 计划起止：一个范围框里选「今天 ~ 今天」（issue #622）
    await pickRangeToday();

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
    // ⭐ issue #622：提交的是 start_date / due_date 两个字段（YYYY-MM-DD），
    //    表单里的纯前端字段 date_range **不许**漏给后端
    expect(payload.start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.due_date).toBe(payload.start_date);
    expect(payload).not.toHaveProperty('date_range');
  });

  it('项目详情模式 · 编辑：「所属项目」显示但不可操作，提交用记录自身的 project_id', async () => {
    const { onSubmit } = await renderModal({
      record: milestoneRow({ project_id: 7 }),
      projectId: 7,
      projectName: 'AIPM 核心项目',
    });

    expect(
      formItem('所属项目'),
      '项目详情页签里编辑里程碑要显示「所属项目」这一行（行位置固定）',
    ).toBeTruthy();
    expect(
      isProjectSelectDisabled(),
      '「所属项目」要不可操作（disabled）',
    ).toBe(true);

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
    // ⭐ issue #622：编辑提交也照旧拆成 start_date / due_date
    expect(payload.start_date).toBe('2026-12-01');
    expect(payload.due_date).toBe('2026-12-20');
    expect(payload).not.toHaveProperty('date_range');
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

describe('里程碑弹窗：新增默认状态「未开始」+ 描述挪到最后（issue #642）', () => {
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
  });

  afterEach(async () => {
    await cleanup();
  });

  /**
   * 状态下拉里**已选中**的那一项的文案（预选值的显示）。
   *
   * ⚠️ antd v6 的单选下拉把选中项渲染成 `.ant-select-content-value`
   *    （不是老版本的 `.ant-select-selection-item`）⇒ 定位要用这个类。
   */
  function selectedStatusText(): string {
    return (
      formItem('状态')
        ?.querySelector('.ant-select-content-value')
        ?.textContent?.trim() ?? ''
    );
  }

  it('新增时状态已预选「未开始」（upcoming）', async () => {
    const { onSubmit } = await renderModal({ projectId: 7 });

    await vi.waitFor(
      () => {
        expect(
          selectedStatusText(),
          '状态下拉要渲染出来（字典异步加载）',
        ).not.toBe('');
      },
      { timeout: 10_000 },
    );
    expect(selectedStatusText(), '新增时状态默认是「未开始」').toBe('未开始');

    // ⭐ 默认值要**真的进提交体**（不点状态下拉也能提交）
    const nameInput = formItem('里程碑名称')?.querySelector('input');
    expect(nameInput, '要有里程碑名称输入框').toBeTruthy();
    setInputValue(nameInput as HTMLInputElement, '新里程碑');
    await pickRangeToday();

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
    expect(payload.status_code, '没动状态 ⇒ 提交的就是默认值').toBe('upcoming');
  });

  it('编辑时状态显示记录原值（不被默认值覆盖）', async () => {
    await renderModal({
      record: milestoneRow({ project_id: 7, status_code: 'in_progress' }),
      projectId: 7,
    });

    await vi.waitFor(
      () => {
        expect(selectedStatusText(), '状态下拉要渲染出来').not.toBe('');
      },
      { timeout: 10_000 },
    );
    expect(selectedStatusText(), '编辑时状态是记录原值').toBe('进行中');
  });

  it('「里程碑描述」在最后一项', async () => {
    await renderModal({ projectId: 7 });

    const labels = formLabels();
    expect(labels, '要有「里程碑描述」').toContain('里程碑描述');
    expect(
      labels[labels.length - 1],
      '「里程碑描述」必须是最后一项',
    ).toBe('里程碑描述');
  });
});

describe('里程碑弹窗：计划起止是一个范围选择器（issue #622）', () => {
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
  });

  afterEach(async () => {
    await cleanup();
  });

  it('表单里只有一个日期控件（范围选择器），不再有两个独立日期框', async () => {
    await renderModal();

    await vi.waitFor(
      () => {
        expect(
          document.querySelectorAll('.ant-modal .ant-picker').length,
          '弹窗里只该有一个日期控件',
        ).toBe(1);
      },
      { timeout: 10_000 },
    );
    const pickers = document.querySelectorAll('.ant-modal .ant-picker');
    expect(
      pickers[0].classList.contains('ant-picker-range'),
      '那个日期控件要是范围选择器',
    ).toBe(true);

    // 不再有「开始日期」「截止日期」两个独立的表单项
    expect(formItem('开始日期')).toBeFalsy();
    expect(formItem('截止日期')).toBeFalsy();
    expect(formItem('计划起止'), '要有「计划起止」这一项').toBeTruthy();
  });

  it('编辑回填：两个日期都在 ⇒ 范围框里显示这两个日期', async () => {
    await renderModal({ record: milestoneRow({ project_id: 7 }) });

    await vi.waitFor(
      () => {
        expect(rangeInputs().length, '范围选择器要有两个输入框').toBe(2);
      },
      { timeout: 10_000 },
    );
    const inputs = rangeInputs();
    expect(inputs[0].value).toBe('2026-12-01');
    expect(inputs[1].value).toBe('2026-12-20');
  });

  it('编辑回填：只有开始日期 ⇒ 半截回填（不丢开始日期、不造截止日期）', async () => {
    await renderModal({
      record: milestoneRow({ project_id: 7, due_date: null }),
    });

    await vi.waitFor(
      () => {
        expect(rangeInputs().length, '范围选择器要有两个输入框').toBe(2);
      },
      { timeout: 10_000 },
    );
    const inputs = rangeInputs();
    expect(inputs[0].value, '开始日期不许丢').toBe('2026-12-01');
    expect(inputs[1].value, '没有截止日期就是空的').toBe('');
  });

  it('必填校验保留：不选计划起止 ⇒ 报「请选择计划起止日期」', async () => {
    await renderModal({ projectId: 7 });

    await clickSubmit();
    await vi.waitFor(
      () => {
        expect(document.body.textContent ?? '').toContain('请选择计划起止日期');
      },
      { timeout: 10_000 },
    );
  });
});
