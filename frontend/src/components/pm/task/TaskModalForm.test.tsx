import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import type {
  TaskCreateParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import TaskModalForm from './TaskModalForm';

/**
 * 任务弹窗的**布局**与**计划起止**（issue #327）。
 *
 * 人 2026-12-10 的原话：
 * 「优化新增任务输入框，类型，任务，优先级三个放到一行里面的三个列，
 *   开始日期和截止日期使用一个输入口选择时间范围的输入」
 *
 * ⇒ 钉死四件事：
 *
 * 1. **类型 / 状态 / 优先级在同一行、三个等宽的列**（其余字段仍是两列）；
 * 2. **开始日期与截止日期合并成一个范围选择器**（表单里只有一个日期控件）；
 * 3. ⭐ **提交给后端的仍是两个字段** `start_date` / `due_date`
 *    （日期格式 `YYYY-MM-DD`，与原来的两个单日期框完全一致）；
 * 4. ⭐ **编辑回填正确**：两个日期都在 ⇒ 范围框里显示两个；
 *    只有开始日期 ⇒ **半截**回填（不报错、不丢开始日期）。
 *
 * ⚠️ **为什么是「浏览器模式」的测试**：这里要量的是**实际盒子**
 * （三个字段是不是同一行、是不是等宽），jsdom 没有布局引擎 ⇒ 量不出来。
 * 本仓的 vitest 跑的是 browser mode（playwright + chromium，见 `vitest.config.ts`）。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  listUsers: vi.fn(),
  listMilestones: vi.fn(),
  listTasks: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  // 任务弹窗要当前登录用户（新增时的创建人）
  useModel: () => ({ initialState: { currentUser: { id: 1 } } }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
}));

/** 三个字典下拉的候选（线上码是提交给后端的东西）。 */
const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_task_type: [{ dict_label: '功能', dict_value: 'feature' }],
  module_pm_task_status: [{ dict_label: '进行中', dict_value: 'in_progress' }],
  module_pm_priority: [{ dict_label: '高', dict_value: 'P1' }],
};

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

/**
 * 表单项所在的**栅格格子**。
 *
 * `ant-col-{span}` 是 antd 给栅格格子加的类（`span=8` ⇒ `ant-col-8`）⇒
 * 用它定位**外层**那一格，而不是 label 列 / 控件列（那两列只有 `ant-col`）。
 */
function gridCell(label: string): HTMLElement {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  const cell = item?.closest('.ant-col-8, .ant-col-12, .ant-col-24');
  expect(cell, `表单项「${label}」要落在栅格里`).toBeTruthy();
  return cell as HTMLElement;
}

/** 范围选择器的两个输入框（开始 / 截止）。 */
function rangeInputs(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>(
      '.ant-modal .ant-picker-range input',
    ),
  );
}

/** 等弹窗真的挂上（ModalForm 是 portal 渲染的 ⇒ 看 document）。 */
async function waitForModal(): Promise<void> {
  await vi.waitFor(
    () => {
      expect(formItem('任务标题')).toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/** 在弹窗的下拉里选一个候选（选项在 portal 里）。 */
async function pickOption(
  label: string,
  optionText: string,
): Promise<void> {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  const input = item?.querySelector<HTMLInputElement>('input[role="combobox"]');
  expect(input, `表单项「${label}」里要有下拉输入框`).toBeTruthy();
  await page.elementLocator(input as HTMLInputElement).click({ timeout: 20_000 });

  await vi.waitFor(() => {
    const options = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
      ),
    );
    expect(
      options.some((option) => option.textContent?.trim() === optionText),
      `下拉「${label}」里要有「${optionText}」`,
    ).toBe(true);
  });

  const option = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
    ),
  ).find((it) => it.textContent?.trim() === optionText) as HTMLElement;
  await page.elementLocator(option).click({ timeout: 20_000 });
}

/**
 * 打开范围选择器的日期面板（点开始日期那个输入框）。
 *
 * ⚠️ **为什么用「DOM 层的 click」而不是 Playwright 的 locator.click()**：
 * 范围选择器的输入框一被点开就会**弹出面板**（面板是 portal，挂在 document 上）
 * ⇒ Playwright 的可操作性检查（元素要「静止」「不被遮挡」）在并行跑、
 * 机器卡的时候会一直等（实测并行跑会超时，单跑不会）⇒ flaky。
 * DOM 层的 `click()` 没有这些检查 ⇒ 稳。
 *
 * ⚠️ **为什么是「点日历格子」而不是往输入框里打字**：
 * 打字会让选择器在打字过程中**重渲染**（输入框节点被换掉）⇒ 同样会卡住。
 * 点日历格子是真人做的事，也不会换节点。
 */
async function openRangePanel(): Promise<void> {
  const inputs = rangeInputs();
  expect(inputs.length, '范围选择器有两个输入框').toBe(2);
  inputs[0].click();
  await vi.waitFor(
    () => {
      expect(
        document.querySelector(
          '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)',
        ),
        '日期面板要打开',
      ).toBeTruthy();
    },
    { timeout: 10_000 },
  );
}

/**
 * 面板里那一格（按 `title` 找 —— rc-picker 的格子 `title` 就是 `YYYY-MM-DD`）。
 *
 * ⚠️ 面板是 **portal**（挂在 document 上，不在弹窗里）⇒ 要在整个 document 里找。
 */
function rangeCell(title: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `.ant-picker-dropdown:not(.ant-picker-dropdown-hidden) td.ant-picker-cell[title="${title}"]`,
  );
}

/** 点面板里那一格（选日期）。 */
async function pickRangeCell(title: string): Promise<void> {
  await vi.waitFor(
    () => {
      expect(rangeCell(title), `面板里要有 ${title} 那一格`).toBeTruthy();
    },
    { timeout: 10_000 },
  );
  (rangeCell(title) as HTMLElement).click();
}

/** 面板里「今天」那一格的日期（`YYYY-MM-DD`）。 */
function todayTitle(): string {
  const cell = document.querySelector<HTMLElement>(
    '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden) td.ant-picker-cell-today',
  );
  expect(cell, '面板里要有「今天」那一格').toBeTruthy();
  return (cell as HTMLElement).getAttribute('title') as string;
}

/** `YYYY-MM-DD` 加 n 天（还是 `YYYY-MM-DD`）。 */
function plusDays(title: string, days: number): string {
  const date = new Date(`${title}T00:00:00`);
  date.setDate(date.getDate() + days);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/* -------------------------------------------------------------------------- */
/* 渲染入口                                                                    */
/* -------------------------------------------------------------------------- */

/** 渲染任务弹窗（默认是「新增」，没有 record）。 */
async function renderTask(record?: TaskOut) {
  const onSubmit = vi.fn(
    async (_values: TaskCreateParams | TaskUpdateParams) => true,
  );
  const result = await render(
    <TaskModalForm
      open
      onOpenChange={() => {}}
      onSubmit={onSubmit}
      projectOptions={[{ label: 'AIPM 核心项目', value: 1 }]}
      optionsLoading={false}
      record={record}
    />,
  );
  await waitForModal();
  return { ...result, onSubmit };
}

/** 一条「编辑用」的任务行。 */
function taskRow(extra: Partial<TaskOut> = {}): TaskOut {
  return {
    id: 21,
    project_id: 1,
    title: '输出需求规格说明书',
    type_code: 'feature',
    status_code: 'in_progress',
    priority_code: 'P1',
    start_date: '2026-11-06',
    due_date: '2026-11-15',
    ...extra,
  } as TaskOut;
}

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('任务弹窗：类型/状态/优先级一行三列（issue #327）', () => {
  beforeAll(async () => {
    // 弹窗是 920px 宽 ⇒ 窄视口下 antd 会把它压扁 ⇒ 用桌面宽的视口量
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.getDictDataByType.mockImplementation(
      async (dictType: string) => ({ data: DICTS[dictType] ?? [] }),
    );
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.listMilestones.mockResolvedValue({ data: { items: [] } });
    mocks.listTasks.mockResolvedValue({ data: { items: [] } });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('三个字段在同一行、三个等宽的列', async () => {
    await renderTask();

    const type = gridCell('类型');
    const status = gridCell('状态');
    const priority = gridCell('优先级');

    const top = (el: HTMLElement) => el.getBoundingClientRect().top;
    const width = (el: HTMLElement) => el.getBoundingClientRect().width;

    // 同一行：三个的顶边一样
    expect(top(status), '状态要与类型同一行').toBeCloseTo(top(type), 0);
    expect(top(priority), '优先级要与类型同一行').toBeCloseTo(top(type), 0);

    // 三列等宽
    expect(width(status), '三列要等宽').toBeCloseTo(width(type), 0);
    expect(width(priority), '三列要等宽').toBeCloseTo(width(type), 0);

    // 三列比两列**窄**（说明真的是三列，不是两个半行）
    const assignee = gridCell('负责人');
    expect(width(type)).toBeLessThan(width(assignee));
  });

  it('其余字段仍是两列（整行字段仍是整行）', async () => {
    await renderTask();

    const half = (label: string) =>
      gridCell(label).classList.contains('ant-col-12');
    const full = (label: string) =>
      gridCell(label).classList.contains('ant-col-24');

    // 两列的字段没被动过
    for (const label of ['所属项目', '所属里程碑', '父任务', '负责人', '评审人']) {
      expect(half(label), `「${label}」仍是半行`).toBe(true);
    }
    // 整行的字段没被动过
    for (const label of ['任务标题', '标签', '阻塞原因', '任务描述']) {
      expect(full(label), `「${label}」仍是整行`).toBe(true);
    }
  });

  it('负责人落到下一行（三列占满了一整行）', async () => {
    await renderTask();

    const type = gridCell('类型');
    const assignee = gridCell('负责人');

    expect(
      assignee.getBoundingClientRect().top,
      '负责人要落到下一行',
    ).toBeGreaterThan(type.getBoundingClientRect().top);
  });
});

describe('任务弹窗：计划起止是一个范围选择器（issue #327）', () => {
  beforeAll(async () => {
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    mocks.getDictDataByType.mockImplementation(
      async (dictType: string) => ({ data: DICTS[dictType] ?? [] }),
    );
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
    mocks.listMilestones.mockResolvedValue({ data: { items: [] } });
    mocks.listTasks.mockResolvedValue({ data: { items: [] } });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('表单里只有一个日期控件（范围选择器），不再有两个独立日期框', async () => {
    await renderTask();

    const pickers = document.querySelectorAll('.ant-modal .ant-picker');
    expect(pickers.length, '弹窗里只该有一个日期控件').toBe(1);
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
    await renderTask(taskRow());

    const inputs = rangeInputs();
    expect(inputs.length, '范围选择器有两个输入框').toBe(2);
    expect(inputs[0].value).toBe('2026-11-06');
    expect(inputs[1].value).toBe('2026-11-15');
  });

  it('编辑回填：只有开始日期 ⇒ 半截回填（不报错、不丢开始日期）', async () => {
    await renderTask(taskRow({ due_date: null }));

    const inputs = rangeInputs();
    expect(inputs.length).toBe(2);
    expect(inputs[0].value, '开始日期不许丢').toBe('2026-11-06');
    expect(inputs[1].value, '没有截止日期就是空的').toBe('');
  });

  it(
    '提交给后端的仍是 start_date / due_date 两个字段（YYYY-MM-DD）',
    async () => {
      const { onSubmit, getByLabelText, getByRole } = await renderTask();

      // 必填项填上（不然表单校验过不去，onFinish 不会触发）
      await pickOption('所属项目', 'AIPM 核心项目');
      await getByLabelText('任务标题').fill('E2E 任务', { timeout: 20_000 });
      await pickOption('类型', '功能');
      await pickOption('状态', '进行中');
      await pickOption('优先级', '高');

      // 计划起止：一个范围框里选两个日期（点日历格子，像真人那样）
      await openRangePanel();
      const start = todayTitle();
      const end = plusDays(start, 7);
      expect(start, '格子上的日期是 YYYY-MM-DD').toMatch(/^\d{4}-\d{2}-\d{2}$/);

      await pickRangeCell(start);
      // 选完开始日期**面板不关**（在等结束日期）⇒ 再点结束日期那一格
      await vi.waitFor(() => {
        expect(rangeInputs()[0].value, '开始日期要选中').toBe(start);
      });
      await pickRangeCell(end);
      await vi.waitFor(() => {
        expect(rangeInputs()[1].value, '截止日期要选中').toBe(end);
      });

      await waitForSubmitButtonReady();
      // ⚠️ 超时给足：并行跑的时候浏览器可能卡住好几秒（实测卡过 3.5 秒）
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;

      // ⭐ 后端契约：两个字段，格式 YYYY-MM-DD
      expect(values.start_date).toBe(start);
      expect(values.due_date).toBe(end);
      // 表单里那个纯前端字段**不许**漏到后端去
      expect(values).not.toHaveProperty('date_range');
    },
    // ⚠️ 这个用例最重（填 5 个必填项 + 开日期面板 + 提交 + 校验）
    //    ⇒ 单独放宽**用例预算**（不是断言的等待时长）。
    60_000,
  );

  it(
    '清空范围 ⇒ 提交的两个字段都是 null',
    async () => {
      const { onSubmit, getByLabelText, getByRole } = await renderTask(
        taskRow(),
      );

      await pickOption('所属项目', 'AIPM 核心项目');
      await getByLabelText('任务标题').fill('E2E 任务', { timeout: 20_000 });
      await pickOption('类型', '功能');
      await pickOption('状态', '进行中');
      await pickOption('优先级', '高');

      // 点范围选择器上的「清除」（antd 的清除按钮在 hover 时才显形）
      const clear = document.querySelector<HTMLElement>(
        '.ant-modal .ant-picker-range .ant-picker-clear',
      );
      expect(clear, '范围选择器要有清除按钮').toBeTruthy();
      (clear as HTMLElement).click();

      await vi.waitFor(() => {
        expect(rangeInputs()[0].value).toBe('');
      });

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;

      // 清空 ⇒ 两个都是 null（不是 undefined、不是旧值）
      expect(values.start_date).toBeNull();
      expect(values.due_date).toBeNull();
    },
    // ⚠️ 同上：填 5 个必填项 + 提交 + 校验 ⇒ 单独放宽用例预算
    60_000,
  );
});
