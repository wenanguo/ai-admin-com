import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
import type {
  TaskCreateParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import { clearFirstPageCache } from '@/components/pm/candidateFirstPage';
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
  // 任务弹窗要当前登录用户（新增时的创建人；issue #365：也是负责人的默认值）
  useModel: () => ({
    initialState: { currentUser: { id: 1, name: '当前用户', username: 'me' } },
  }),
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

/**
 * 三个字典下拉的候选（线上码是提交给后端的东西）。
 *
 * ⚠️ **issue #365**：新增任务的默认值就是这些码里的某几个
 * （类型 `feature` / 状态 `todo` / 优先级 `P3`）⇒ 候选里**必须有**它们
 * ⇒ 默认值才能显示成中文（而不是一个裸码）。
 */
const DICTS: Record<string, { dict_label: string; dict_value: string }[]> = {
  module_pm_task_type: [
    { dict_label: '功能', dict_value: 'feature' },
    { dict_label: '缺陷', dict_value: 'bug' },
  ],
  module_pm_task_status: [
    { dict_label: '待办', dict_value: 'todo' },
    { dict_label: '进行中', dict_value: 'in_progress' },
    { dict_label: '阻塞', dict_value: 'blocked' },
  ],
  module_pm_priority: [
    { dict_label: '低', dict_value: 'P3' },
    { dict_label: '高', dict_value: 'P1' },
    { dict_label: '紧急', dict_value: 'P0' },
  ],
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

/**
 * 等「类型 / 状态 / 优先级」三个下拉**都渲染出来**（再量位置）。
 *
 * ⚠️ **为什么必须等**（issue #453 · 修 DOM id 依赖时顺带钉死的竞态）：
 * - `#441` 把 pro-components 升到 3.1.15-9 后，`ProFormSelect` 要等 `request`
 *   （字典）回来才把 Select 渲染出来 ⇒ **三个下拉回来的顺序不固定**
 *   ⇒ 谁最后回来谁就排在 `Row` 的最后 ⇒ 「三个字段在同一行」那条断言会**随机红**
 *   （实测：并跑 40 次里偶发一次「状态」掉到第二行）。
 * - ⇒ 这里等三个下拉**都**出现（仍然必须出现，不是放宽断言）⇒ 量位置时布局已定。
 *
 * ⚠️ 定位全部走 DOM 的 `label` 文案 ⇒ **不碰 DOM id**（uuid 每次渲染都不同）。
 */
async function waitForThreeSelects(): Promise<void> {
  await vi.waitFor(
    () => {
      for (const label of ['类型', '状态', '优先级']) {
        expect(
          formItem(label)?.querySelector<HTMLInputElement>(
            'input[role="combobox"]',
          ),
          `「${label}」的下拉要渲染出来`,
        ).toBeTruthy();
      }
    },
    { timeout: 10_000 },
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

/**
 * 在弹窗的下拉里选一个候选（选项在 portal 里）。
 *
 * ⚠️ **为什么不用「按 DOM id」定位（#441 留下的坑，别改回去）**：
 *
 * - `#441` 把 `@ant-design/pro-components` 升到 3.1.15-9 ⇒ pro-components 的
 *   `BaseForm` 会拿 `nanoid()`（形如 `5557484c-aef7-40af-83c9-9e1ca7a6aa8c`）
 *   当作 antd `<Form name={...}>` ⇒ antd 用它拼字段 id
 *   ⇒ DOM id 变成 `<uuid>_xxx` ⇒ **以数字开头，不是合法 CSS 选择器**。
 * - vitest-browser 的 `page.elementLocator(元素)` / `userEvent.type(元素, 文本)`
 *   内部会按 `#id` 拼 CSS 路径 ⇒ `querySelectorAll` 抛
 *   `SyntaxError: '...' is not a valid selector`（uuid 首字符是数字的概率 ~5/8 ⇒ 必红）。
 * - ⇒ 这里一律用**不依赖 id** 的定位：输入框按 label（`internal:label=`），
 *   候选项用 DOM 层的 click（打的是**当场断言过的那一个可见候选**）。
 */
async function pickOption(
  label: string,
  optionText: string,
): Promise<void> {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  // ⚠️ **等下拉输入框出现**（不是放宽断言）：#441 升 pro-components 到 3.1.15-9 后，
  //    `ProFormSelect` 要等 `request`（字典）回来才把 Select 连同输入框渲染出来
  //    ⇒ 弹窗刚挂上时这一项里**还没有** input ⇒ 立刻断言会随机红。
  await vi.waitFor(
    () => {
      expect(
        item?.querySelector<HTMLInputElement>('input[role="combobox"]'),
        `表单项「${label}」里要有下拉输入框`,
      ).toBeTruthy();
    },
    { timeout: 10_000 },
  );
  // ⚠️ 按 label 定位（不依赖 uuid id）⇒ 见上面的历史说明。
  await page.getByLabelText(label).click({ timeout: 20_000 });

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
  expect(option, `下拉「${label}」里要有「${optionText}」这个候选`).toBeTruthy();
  // ⚠️ **DOM 层的 click**（不用 locator）：选项在 portal 里，
  //    按角色定位会同时命中**别的下拉里同名但已隐藏**的候选 ⇒ 点不到。
  //    DOM 层的 click 打的正是上面断言过的那一个可见候选 ⇒ 与 DOM id 无关。
  (option as HTMLElement).click();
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

/**
 * 渲染任务弹窗（默认是「新增」，没有 record）。
 *
 * @param record 编辑用的行（不给就是新增）
 * @param projectId **当前项目**（issue #365：新增时「所属项目」的默认值；
 *   不给 = 独立任务页 ⇒ **不预填**）
 * @param projectName 当前项目名（issue #659：项目详情页签里「所属项目」显示它）
 */
async function renderTask(
  record?: TaskOut,
  projectId?: number,
  projectName?: string | null,
) {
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
      projectId={projectId}
      projectName={projectName}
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
    clearFirstPageCache();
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
    // ⚠️ 等三个下拉都渲染出来（布局才定 ⇒ 量位置才准）⇒ 见 waitForThreeSelects()
    await waitForThreeSelects();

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
    // ⚠️ **issue #365**：「评审人」字段**已整个去掉** ⇒ 不在这个名单里
    for (const label of ['所属项目', '所属里程碑', '父任务', '负责人']) {
      expect(half(label), `「${label}」仍是半行`).toBe(true);
    }
    // 整行的字段没被动过
    for (const label of ['任务标题', '标签', '阻塞原因', '任务描述']) {
      expect(full(label), `「${label}」仍是整行`).toBe(true);
    }
  });

  it('负责人落到下一行（三列占满了一整行）', async () => {
    await renderTask();
    // ⚠️ 等三个下拉都渲染出来（布局才定 ⇒ 量位置才准）⇒ 见 waitForThreeSelects()
    await waitForThreeSelects();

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
    clearFirstPageCache();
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

/* -------------------------------------------------------------------------- */
/* issue #365：默认值 + 预估工时自动算 + 评审人移除                              */
/* -------------------------------------------------------------------------- */

/**
 * 下拉**当前显示**的文本（antd v6：`.ant-select-content`）。
 *
 * ⚠️ 字典候选是**异步**拉回来的 ⇒ 显示的文本要等一会儿才有
 * ⇒ 调用方要用 `vi.waitFor` 等它。
 */
function selectText(label: string): string {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  const content = item?.querySelector<HTMLElement>('.ant-select-content');
  return (content?.textContent ?? '').trim();
}

/** 数字框**当前的值**（字符串；空就是空串）。 */
function digitValue(label: string): string {
  const item = formItem(label);
  expect(item, `要能找到表单项「${label}」`).toBeTruthy();
  const input = item?.querySelector<HTMLInputElement>('input');
  return input?.value ?? '';
}

describe('任务弹窗：默认值 + 预估工时自动算 + 评审人移除（issue #365）', () => {
  beforeAll(async () => {
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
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

  it('新增时：类型=功能、状态=待办、优先级=低、负责人=当前登录用户', async () => {
    await renderTask();

    // 字典候选是异步的 ⇒ 等它到了再断言
    await vi.waitFor(() => {
      expect(selectText('类型')).toBe('功能');
    });
    expect(selectText('状态'), '状态默认是待办').toBe('待办');
    expect(selectText('优先级'), '优先级默认是低').toBe('低');
    expect(selectText('负责人'), '负责人默认是当前登录用户').toBe('当前用户');
  });

  it('新增时（项目详情页签模式 · issue #659）：「所属项目」显示当前项目名', async () => {
    // ⚠️ **issue #659**：传了 projectId = 项目详情页的页签视角
    //    ⇒ 弹窗**渲染**「所属项目」（行位置固定）· 显示当前项目名 · 不可操作
    await renderTask(undefined, 1, 'AIPM 核心项目');

    await vi.waitFor(() => {
      expect(
        formItem('所属项目')?.textContent ?? '',
        '「所属项目」要显示当前项目名',
      ).toContain('AIPM 核心项目');
    });
  });

  it('独立任务页（没有当前项目）：所属项目不预填，其余默认值照样有', async () => {
    await renderTask();

    await vi.waitFor(() => {
      expect(selectText('类型')).toBe('功能');
    });
    expect(
      selectText('所属项目'),
      '独立任务页没有「当前项目」⇒ 不预填（只剩占位提示）',
    ).toBe('选择所属项目');
    expect(selectText('状态')).toBe('待办');
    expect(selectText('优先级')).toBe('低');
  });

  it(
    '预估工时：开始+截止 ⇒ 自动算（含首尾 ×8）',
    async () => {
      await renderTask();

      await openRangePanel();
      const start = todayTitle();
      // 10 天（含首尾）⇒ 10 × 8 = 80
      const end = plusDays(start, 9);
      expect(start, '格子上的日期是 YYYY-MM-DD').toMatch(/^\d{4}-\d{2}-\d{2}$/);

      await pickRangeCell(start);
      await vi.waitFor(() => {
        expect(rangeInputs()[0].value, '开始日期要选中').toBe(start);
      });
      await pickRangeCell(end);
      await vi.waitFor(() => {
        expect(rangeInputs()[1].value, '截止日期要选中').toBe(end);
      });

      // ⭐ 具体数字：`(截止 - 开始 + 1) × 8`
      await vi.waitFor(() => {
        expect(digitValue('预估工时'), '10 天 ⇒ 80 小时').toBe('80');
      });
    },
    // ⚠️ 开日期面板 + 点两格 + 等回填 ⇒ 单独放宽用例预算
    60_000,
  );

  it('预估工时不可手工编辑（只读）', async () => {
    await renderTask();

    const input = formItem('预估工时')?.querySelector<HTMLInputElement>('input');
    expect(input, '预估工时要有输入框').toBeTruthy();
    expect(input?.readOnly, '预估工时是只读的（不许手填）').toBe(true);
  });

  it('弹窗里没有「评审人」这个字段', async () => {
    await renderTask();

    expect(formItem('评审人'), '「评审人」字段不许出现').toBeFalsy();
  });

  it('编辑态：类型/状态/优先级/负责人用行内值（不被默认值盖掉）', async () => {
    await renderTask(
      taskRow({
        type_code: 'bug',
        status_code: 'blocked',
        priority_code: 'P0',
        assignee_id: 7,
        assignee_by: { id: 7, name: '王五', username: 'wangwu' },
      }),
    );

    await vi.waitFor(() => {
      expect(selectText('类型')).toBe('缺陷');
    });
    expect(selectText('状态'), '状态用行里的值').toBe('阻塞');
    expect(selectText('优先级'), '优先级用行里的值').toBe('紧急');
    expect(selectText('负责人'), '负责人用行里的值').toBe('王五');
  });

  it('编辑态：只填了一个日期 ⇒ 预估工时**保留原值**（不重算）', async () => {
    // 行里的手工工时是 8；只有一个日期 ⇒ 算不出 ⇒ **保留 8**（issue #376）
    await renderTask(taskRow({ due_date: null, estimate_hours: 8 }));

    await vi.waitFor(() => {
      expect(rangeInputs()[0].value, '开始日期要回填').toBe('2026-11-06');
    });
    await vi.waitFor(() => {
      expect(digitValue('预估工时'), '编辑态不重算 ⇒ 保留原值 8').toBe('8');
    });
  });

  it(
    '编辑保存：预估工时**保留原值**（不按日期重算）+ 评审人原值保留（不被清空）',
    async () => {
      const { onSubmit, getByRole } = await renderTask(
        taskRow({ reviewers: '3,5', estimate_hours: 8 }),
      );

      // 11/6 → 11/15 = 10 天（含首尾）⇒ 自动算会是 80
      // ⇒ 但**编辑态不重算**（issue #376）⇒ 显示的仍是行里的 8
      await vi.waitFor(() => {
        expect(digitValue('预估工时'), '编辑态保留原值（不是自动算的 80）').toBe(
          '8',
        );
      });

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.estimate_hours, '保存后仍是原值').toBe(8);
      // ⚠️ 弹窗里没有评审人字段了 ⇒ 但**原值不许丢**
      expect(values.reviewers, '评审人原值保留').toBe('3,5');
    },
    // ⚠️ 提交 + 校验 ⇒ 单独放宽用例预算
    60_000,
  );

  it(
    '新增提交：默认的码进请求体（feature/todo/P3）+ 负责人是当前用户',
    async () => {
      const { onSubmit, getByLabelText, getByRole } = await renderTask(
        undefined,
        1,
      );

      await getByLabelText('任务标题').fill('E2E 默认值任务', { timeout: 20_000 });

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.project_id, '所属项目 = 当前项目').toBe(1);
      // ⚠️ 断言**线上码**，不是中文
      expect(values.type_code, '类型 = feature').toBe('feature');
      expect(values.status_code, '状态 = todo').toBe('todo');
      expect(values.priority_code, '优先级 = P3').toBe('P3');
      expect(values.assignee_id, '负责人 = 当前登录用户').toBe(1);
      // 评审人字段没了 ⇒ 新增时就是 null
      expect(values.reviewers).toBeNull();
    },
    // ⚠️ 提交 + 校验 ⇒ 单独放宽用例预算
    60_000,
  );
});

/* -------------------------------------------------------------------------- */
/* issue #621：项目详情页签里隐藏「所属项目」下拉框                              */
/* -------------------------------------------------------------------------- */

/**
 * **项目详情页签模式**（传了 `projectId`）⇒ 弹窗**不渲染**「所属项目」下拉框。
 *
 * - 新增 ⇒ `project_id` = 当前项目；
 * - 编辑 ⇒ `project_id` = 记录自身的项目；
 * - 菜单页（不传 `projectId`）⇒ 下拉框照旧显示。
 */
describe('任务弹窗：项目详情页签隐藏「所属项目」（issue #621）', () => {
  beforeAll(async () => {
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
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

  it('项目详情模式 · 新增：「所属项目」显示但不可操作', async () => {
    await renderTask(undefined, 1, 'AIPM 核心项目');

    // ⭐ issue #659：**显示出来但不可操作**（不是「不渲染」）
    expect(
      formItem('所属项目'),
      '项目详情页签里新增任务要显示「所属项目」这一行（行位置固定）',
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
    await renderTask(taskRow({ project_id: 1 }), 1, 'AIPM 核心项目');

    expect(
      formItem('所属项目'),
      '项目详情页签里编辑任务要显示「所属项目」这一行（行位置固定）',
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

  it('菜单页模式（不传 projectId）：所属项目下拉框照旧显示', async () => {
    await renderTask();

    expect(
      formItem('所属项目'),
      '菜单页模式要照旧显示「所属项目」下拉框',
    ).toBeTruthy();
  });

  it(
    '项目详情模式 · 新增：提交带当前项目的 project_id',
    async () => {
      const { onSubmit, getByLabelText, getByRole } = await renderTask(
        undefined,
        1,
      );

      await getByLabelText('任务标题').fill('E2E 详情任务', { timeout: 20_000 });
      await pickOption('类型', '功能');
      await pickOption('状态', '进行中');
      await pickOption('优先级', '高');

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.project_id, 'project_id 自动用当前项目').toBe(1);
    },
    60_000,
  );

  it(
    '项目详情模式 · 编辑：提交带记录自身的 project_id',
    async () => {
      const { onSubmit, getByRole } = await renderTask(
        taskRow({ project_id: 1 }),
        1,
      );

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.project_id, 'project_id 用记录自身的').toBe(1);
    },
    60_000,
  );

  it('项目详情模式：里程碑候选仍按当前项目请求（不因隐藏下拉框而失效）', async () => {
    await renderTask(undefined, 1);

    await vi.waitFor(() => {
      expect(
        mocks.listMilestones.mock.calls.length,
        '里程碑候选要照旧按项目去请求',
      ).toBeGreaterThan(0);
    });
    const call = mocks.listMilestones.mock.calls[0][0] as {
      project_id?: number;
    };
    expect(call.project_id, '里程碑候选要按当前项目拉').toBe(1);
  });
});


/**
 * 人 2026-12-16 拍板的三件事（issue #376）：
 *
 * 1. **编辑时保留原值**（不被按日期算出来的值覆盖）
 * 2. ⭐ **编辑时字段可手改**（否则「只读 + 不重算」⇒ 用户永远改不了工时）
 * 3. **新增时照旧自动算**（新增时仍**不可手改**）
 *
 * ⇒ 钉死五件事：编辑显示原值 · 编辑可手改 · 编辑改了日期也不重算 ·
 *   新增照旧自动算 · 新增仍只读。
 */

/** `YYYY-MM-DD` → 天数序号（**按 UTC** ⇒ 不踩时区）。 */
function dayNumber(ymd: string): number {
  return Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);
}

/**
 * 面板里挑**两天**（当前视图里的第一格与最后一格）。
 *
 * ⚠️ **为什么不用「今天」**：编辑态弹窗里已经填了 `2026-11-06 → 2026-11-15`
 *    ⇒ 日期面板打开在**那个月** ⇒ 「今天」那一格可能压根不在面板里
 *    ⇒ 挑「当月可见的格子」才稳（与月份无关）。
 *
 * @returns 挑中的两个日期（`YYYY-MM-DD`）
 */
async function pickTwoInViewCells(): Promise<[string, string]> {
  const cells = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden) td.ant-picker-cell-in-view[title]',
    ),
  );
  expect(cells.length, '日期面板里要有可选的格子').toBeGreaterThan(1);

  const start = cells[0].getAttribute('title') as string;
  const end = cells[cells.length - 1].getAttribute('title') as string;

  cells[0].click();
  await vi.waitFor(() => {
    expect(rangeInputs()[0].value, '开始日期要选中').toBe(start);
  });
  cells[cells.length - 1].click();
  await vi.waitFor(() => {
    expect(rangeInputs()[1].value, '截止日期要选中').toBe(end);
  });

  return [start, end];
}

describe('任务弹窗：编辑时保留历史预估工时（issue #376）', () => {
  beforeAll(async () => {
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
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

  it('编辑态：工时显示**原值**（不被按日期算出来的值覆盖）', async () => {
    // 行里 11/6 → 11/15 = 10 天（含首尾）⇒ 自动算会是 80
    // ⇒ 但编辑态**保留原值** 8（issue #376）
    await renderTask(taskRow({ estimate_hours: 8 }));

    await vi.waitFor(() => {
      expect(digitValue('预估工时'), '编辑态显示原值 8（不是自动算的 80）').toBe(
        '8',
      );
    });
  });

  it('编辑态：工时输入框**可手改**（不是只读）', async () => {
    await renderTask(taskRow({ estimate_hours: 8 }));

    const input = formItem('预估工时')?.querySelector<HTMLInputElement>('input');
    expect(input, '预估工时要有输入框').toBeTruthy();
    expect(input?.readOnly, '编辑态可以手改工时').toBe(false);
  });

  it('编辑态：改了计划起止日期 ⇒ 工时**保持原值**（不重算）', async () => {
    await renderTask(taskRow({ estimate_hours: 8 }));

    await vi.waitFor(() => {
      expect(digitValue('预估工时'), '先看到原值').toBe('8');
    });

    // 改计划起止（点日历格子，像真人那样）
    await openRangePanel();
    const [start, end] = await pickTwoInViewCells();
    const recalculated = (dayNumber(end) - dayNumber(start) + 1) * 8;

    // ⭐ 编辑态**不重算** ⇒ 工时仍是原值 8（不是按新日期算出来的那个数）
    await vi.waitFor(() => {
      expect(digitValue('预估工时'), '改了日期也不许重算').toBe('8');
    });
    // （顺带确认：新日期确实变了 —— 不然这条断言可能是「压根没改成」的假通过）
    expect(recalculated, '新日期算出来的工时与原值要不一样（否则测不出东西）').not.toBe(
      8,
    );
  });

  it(
    '编辑态：手改工时 ⇒ 保存后**后端拿到改后的值**',
    async () => {
      const { onSubmit, getByRole } = await renderTask(
        taskRow({ estimate_hours: 8 }),
      );

      await vi.waitFor(() => {
        expect(digitValue('预估工时'), '先看到原值').toBe('8');
      });

      // 手改工时（编辑态可手改 ⇒ 不是只读）
      const input = formItem('预估工时')?.querySelector<HTMLInputElement>('input');
      expect(input, '预估工时要有输入框').toBeTruthy();
      // ⚠️ **按 label 定位，不碰 DOM id**（issue #453）：
      //    工时输入框的 id 是 `<uuid>_estimate_hours`（uuid = pro-components 的
      //    `nanoid()` ⇒ 每次渲染都不同）⇒ 之前的 `userEvent.fill(元素, …)` 内部会走
      //    `elementLocator`（把 id 拼进 CSS）⇒ 那是一条**绑在 uuid 上**的定位 ⇒ 删掉。
      //    `page.getByLabelText('预估工时')` 解析成 `internal:label=` ⇒ 与 uuid 无关。
      const hours = page.getByLabelText('预估工时', { exact: true });
      // 当场断言按 label 命中的**就是**上面那个输入框（定位歪了立刻炸）
      expect(hours.element(), '按 label 定位到的就是「预估工时」那个输入框').toBe(
        input,
      );
      await hours.fill('20');

      await vi.waitFor(() => {
        expect(digitValue('预估工时'), '工时要变成手改的值').toBe('20');
      });

      await waitForSubmitButtonReady();
      await getByRole('button', { name: /确\s*认/ }).click({ timeout: 30_000 });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.estimate_hours, '后端拿到的是改后的值').toBe(20);
    },
    // ⚠️ 提交 + 校验 ⇒ 单独放宽用例预算
    60_000,
  );

  it('新增态：工时**仍不可手改**（只读）· 且照旧自动算', async () => {
    await renderTask();

    const input = formItem('预估工时')?.querySelector<HTMLInputElement>('input');
    expect(input, '预估工时要有输入框').toBeTruthy();
    expect(input?.readOnly, '新增态还是只读（不许手填）').toBe(true);

    // 自动算：`(截止 - 开始 + 1) × 8`（含首尾）
    await openRangePanel();
    const [start, end] = await pickTwoInViewCells();
    const expected = (dayNumber(end) - dayNumber(start) + 1) * 8;

    await vi.waitFor(() => {
      expect(digitValue('预估工时'), '新增态照旧自动算').toBe(String(expected));
    });
  });
});

/**
 * ⭐ **标签字段改成「标签输入框」**（issue #607）。
 *
 * 人 2026-12-24 原话：「现在项目管理和任务管理都有标签字段，但是现在是输入框
 * 输入要求 json 格式，对用户不友好，这个地方优化成标签输入框」
 * ⇒ ⇒ 标签字段从 **TextArea（手写 JSON）** 改成 **antd `Select mode="tags"`**。
 *
 * 钉死五件事：
 *
 * 1. **打开编辑 ⇒ 后端的 JSON 字符串被解析成一个个 chip**（不是 JSON 文本）；
 * 2. **回车新增**一个标签；
 * 3. **点 `x` 删除**一个标签；
 * 4. **提交时发出去的仍是 JSON 字符串**（请求体形状与改动前完全一致）
 *    ⇒ **没有标签时发 `null`**（⛔ 不是 `"[]"`、不是 `""`）；
 * 5. **trim + 去重**（重复输入同一个标签只留一个）。
 *
 * ⚠️ **定位一律按 label**（`page.getByLabelText('标签')`）——
 *    DOM id 是 `<uuid>_labels`（uuid = pro-components 的 `nanoid()` ⇒ 首字符
 *    是数字 ⇒ **不是合法 CSS 选择器**）⇒ 不用 `#id`、不用按 id 的 CSS 路径。
 */
describe('任务弹窗：标签是标签输入框（issue #607）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDictOptionsCache();
    clearFirstPageCache();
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

  /** 标签输入框（**按 label 定位**，不碰 DOM id）。 */
  function tagInput() {
    return page.getByLabelText('标签', { exact: true });
  }

  /** 等标签输入框**真的渲染出来**（`ProFormSelect` 要等一拍）。 */
  async function waitForTagInput(): Promise<void> {
    await vi.waitFor(
      () => {
        expect(
          formItem('标签')?.querySelector('input'),
          '标签字段里要有输入框',
        ).toBeTruthy();
      },
      { timeout: 10_000 },
    );
  }

  /** 当前表单里的 chip 文本（一个个标签）。 */
  function chips(): string[] {
    return Array.from(
      formItem('标签')?.querySelectorAll(
        '.ant-select-selection-item-content',
      ) ?? [],
    ).map((el) => (el.textContent ?? '').trim());
  }

  /** 输入一个标签并回车。 */
  async function typeTag(text: string): Promise<void> {
    // ⚠️ 标签输入框**不开下拉**（`open: false`）⇒ 回车走 rc-select 的
    //    submit 路径 ⇒ 自动 trim + 自动去重 ⇒ 也不会有下拉面板挡住按钮。
    await userEvent.type(tagInput(), `${text}{Enter}`);
  }

  it('编辑回填：后端的 JSON 字符串 ⇒ 表单里是一个个 chip', async () => {
    await renderTask(taskRow({ labels: '["财务","合规"]' }));
    await waitForTagInput();

    expect(chips(), '标签要回填成两个 chip').toEqual(['财务', '合规']);
    // ⛔ 表单里**不该**再看到 JSON 文本
    expect(formItem('标签')?.textContent ?? '').not.toContain('["财务"');
  });

  it('回车新增一个标签', async () => {
    await renderTask(taskRow({ labels: '["财务"]' }));
    await waitForTagInput();

    await typeTag('法务');

    await vi.waitFor(() => {
      expect(chips()).toContain('法务');
    });
  });

  it('点 x 删除一个标签', async () => {
    await renderTask(taskRow({ labels: '["财务","合规"]' }));
    await waitForTagInput();

    const remove = formItem('标签')?.querySelector<HTMLElement>(
      '.ant-select-selection-item-remove',
    );
    expect(remove, 'chip 上要有删除按钮').toBeTruthy();
    await userEvent.click(remove as HTMLElement);

    await vi.waitFor(() => {
      expect(chips()).toEqual(['合规']);
    });
  });

  it(
    '提交时发出去的是 JSON 字符串（形状与改动前完全一致）',
    async () => {
      const { onSubmit } = await renderTask(
        taskRow({ labels: '["财务","合规"]' }),
      );
      await waitForTagInput();

      await typeTag('法务');

      await waitForSubmitButtonReady();
      await page.getByRole('button', { name: /确\s*认/ }).click({
        timeout: 30_000,
      });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.labels, '标签要提交成 JSON 字符串').toBe(
        '["财务","合规","法务"]',
      );
    },
    60_000,
  );

  it(
    '没有标签时提交 null（⛔ 不是 "[]"、不是 ""）',
    async () => {
      const { onSubmit } = await renderTask(taskRow({ labels: null }));
      await waitForTagInput();

      await waitForSubmitButtonReady();
      await page.getByRole('button', { name: /确\s*认/ }).click({
        timeout: 30_000,
      });

      await vi.waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
      });

      const values = onSubmit.mock.calls[0][0] as Record<string, unknown>;
      expect(values.labels, '没有标签 ⇒ 提交 null').toBeNull();
    },
    60_000,
  );

  it('trim + 去重：同一个标签只留一个', async () => {
    await renderTask(taskRow({ labels: null }));
    await waitForTagInput();

    // 带空格 ⇒ trim 后入 chip
    await typeTag(' 财务 ');
    // 重复输入同一个标签 ⇒ 只留一个
    await typeTag('财务');

    await vi.waitFor(() => {
      expect(chips()).toEqual(['财务']);
    });
  });

  it('老数据里的坏 JSON 不炸（容错成空标签）', async () => {
    await renderTask(taskRow({ labels: '不是 JSON' }));
    await waitForTagInput();

    expect(chips(), '坏 JSON ⇒ 当空数组').toEqual([]);
  });
});
