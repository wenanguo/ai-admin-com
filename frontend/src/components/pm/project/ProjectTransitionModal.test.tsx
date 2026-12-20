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
import { waitForSubmitButtonReady } from '@root/tests/modal-submit';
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
  // ⚠️ 用 Playwright 的 click（antd v6 的下拉靠 pointer 事件打开，
  //    DOM 层的 `.click()` 打开不了）
  await combo.click({ timeout: 20_000 });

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

/** 在「目标状态」下拉里选一项。 */
async function pickStatus(text: string): Promise<void> {
  await openStatusDropdown();
  await vi.waitFor(() => {
    expect(dropdownOption(text), `下拉里要有「${text}」`).toBeTruthy();
  });
  // ⚠️ **DOM 层的 click，不碰 DOM id**（issue #453）：
  //    antd 的候选项（`.ant-select-item-option`）的 id 也带 uuid 前缀
  //    ⇒ 之前的 `page.elementLocator(候选项)` 是「按 id 拼 CSS」的定位 ⇒ 删掉。
  //    这里打的是**上面当场断言过的那一个可见候选** ⇒ 与 DOM id 无关。
  const option = dropdownOption(text) as HTMLElement;
  expect(option, `下拉里要有「${text}」这个候选`).toBeTruthy();
  option.click();
  await vi.waitFor(() => {
    expect(
      document.querySelector(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
      ),
      '选完下拉要关',
    ).toBeFalsy();
  });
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
  await vi.waitFor(() => {
    expect(textarea.value.length).toBe(value.length);
  });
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

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    // 校验报错
    await vi.waitFor(() => {
      expect(
        document.body.textContent ?? '',
        '要提示变更原因超长',
      ).toContain('变更原因最多 256 字');
    });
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

      await waitForSubmitButtonReady();
      await page.getByRole('button', { name: /确\s*[定认]/ }).click({
        timeout: 30_000,
      });

      await vi.waitFor(() => {
        expect(mocks.transitionProject).toHaveBeenCalled();
      });

      // ⚠️ 走的是 **transition** 端点，不是 update
      expect(mocks.transitionProject).toHaveBeenCalledWith(7, {
        status_code: 'in_progress',
        reason: '客户催交付',
      });
    },
    60_000,
  );

  it('后端说「状态未变化」⇒ 弹窗不关闭 + 有提示 + 不触发 onSuccess', async () => {
    mocks.transitionProject.mockRejectedValue(
      Object.assign(new Error('状态未变化'), {
        name: 'BizError',
        // ⚠️ 后端的 code 是 RET.EXCEPTION.code（**不是**业务码）⇒ 前端只看 msg
        info: { code: 500, msg: '状态未变化', data: null },
      }),
    );

    const { onSuccess } = await renderModal();

    await pickStatus('进行中');

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    // 有提示（黄条，不是红条）
    await vi.waitFor(() => {
      expect(mocks.warning).toHaveBeenCalledWith(
        '状态未变化：请选择一个与当前不同的状态',
      );
    });
    expect(mocks.error).not.toHaveBeenCalled();

    // ⚠️ 弹窗**不关闭**
    await vi.waitFor(() => {
      expect(formItem('目标状态'), '弹窗不该关闭').toBeTruthy();
    });
    // 不当作成功
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('成功 ⇒ 触发 onSuccess + 关闭弹窗', async () => {
    const { onSuccess } = await renderModal();

    await pickStatus('进行中');

    await waitForSubmitButtonReady();
    await page.getByRole('button', { name: /确\s*[定认]/ }).click({
      timeout: 30_000,
    });

    await vi.waitFor(() => {
      expect(onSuccess).toHaveBeenCalled();
    });
    // 弹窗关闭
    await vi.waitFor(() => {
      expect(formItem('目标状态'), '成功后弹窗要关闭').toBeFalsy();
    });
  });

  it('没有 transition 权限 ⇒ 整个弹窗不渲染', async () => {
    mocks.hasPermission.mockReturnValue(false);

    // ⚠️ 不等弹窗（没有权限时**不该**有弹窗）
    await render(
      <Harness
        onOpenChange={() => {}}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(
      document.querySelector('.ant-modal'),
      '没有权限就不该有弹窗',
    ).toBeFalsy();
  });
});
