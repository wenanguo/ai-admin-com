/**
 * 四个业务弹窗（任务 / 项目 / 里程碑 / 风险）的**表单布局**验收（issue #312）。
 *
 * ## 为什么是「浏览器模式」的测试
 *
 * 验收标准要的是**计算样式**与**实际盒子宽度**：
 *
 * - 「label 右对齐」⇒ `getComputedStyle(labelCol).textAlign === 'right'`
 * - 「控件铺满自己那一格」⇒ `getBoundingClientRect().width` 两者相等
 *
 * 这两样在 jsdom 里**量不出来**（jsdom 没有布局引擎，宽高全是 0）
 * ⇒ 本仓的 vitest 跑的是 **browser mode**（playwright + chromium，见
 * `vitest.config.ts`）⇒ DOM 是真的，量出来的就是用户看到的。
 *
 * ## 钉死的是什么
 *
 * 1. 四个弹窗的 label **右对齐**（不是看类名，是看计算样式）
 * 2. 四个弹窗的控件**铺满**自己那一格（容差 ≤ 4px）
 * 3. 四个弹窗都有**分区**，且分区标题**四个一致**（同一个组件 ⇒ 同款同源）
 * 4. 过长的 label **已缩短**（旧的文案不许再出现）
 * 5. 数值字段**限宽**（≤ 160px），且**靠左**（不居中）
 * 6. 里程碑的两个「状态」**不再同名**（只读那个叫「规则状态」）
 *
 * ⚠️ **不许动的东西**：字段名 / 值 / `rules` / 提交逻辑 / 弹窗宽度 /
 * 两列栅格 / 底部按钮 —— 本文件只管**布局与文案**，一律不碰。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import MilestoneModalForm from './milestone/MilestoneModalForm';
import { MODAL_FORM_NUMERIC_WIDTH } from './ModalFormLayout';
import ProjectModalForm from './project/ProjectModalForm';
import RiskModalForm from './risk/RiskModalForm';
import TaskModalForm from './task/TaskModalForm';

/* -------------------------------------------------------------------------- */
/* 打桩：这些弹窗会去拉接口，本用例只关心**布局** ⇒ 一律换成空数据            */
/* -------------------------------------------------------------------------- */

vi.mock('@umijs/max', () => ({
  // 任务弹窗要当前登录用户（新增时的创建人）
  useModel: () => ({ initialState: { currentUser: { id: 1 } } }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: vi.fn(async () => ({ data: [] })),
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: vi.fn(async () => ({ data: { items: [] } })),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: vi.fn(async () => ({ data: { items: [] } })),
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: vi.fn(async () => ({ data: { items: [] } })),
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: vi.fn(async () => ({ data: { items: [] } })),
}));

/* -------------------------------------------------------------------------- */
/* 量尺寸的小工具                                                              */
/* -------------------------------------------------------------------------- */

/** 弹窗宽度 920px ⇒ 视口太窄时 antd 会把弹窗压扁 ⇒ 用桌面宽的视口量。 */
const VIEWPORT = { width: 1440, height: 900 };

/** 弹窗里的表单项（antd 的 `.ant-form-item`）。 */
function formItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.ant-modal .ant-form-item'));
}

/** 表单项的 **label 列**（antd 把它渲染成 `Col` ⇒ 有计算样式可量）。 */
function labelCol(item: Element): HTMLElement | null {
  return item.querySelector<HTMLElement>('.ant-form-item-label');
}

/** 表单项的 **控件列**（`wrapperCol` 那个 `Col`）—— 「自己那一格」就是它。 */
function controlCol(item: Element): HTMLElement | null {
  return item.querySelector<HTMLElement>('.ant-form-item-control');
}

/** 控件本体（input / select / 数字框 / 日期框 …）。 */
function controlRoot(item: Element): HTMLElement | null {
  const content = item.querySelector<HTMLElement>(
    '.ant-form-item-control-input-content',
  );
  const first = content?.firstElementChild;
  return first instanceof HTMLElement ? first : null;
}

/** 算「宽度上限」那种字段：只有这几类控件是宽度可量的。 */
const MEASURABLE_CONTROL =
  'input.ant-input, textarea.ant-input, .ant-input-affix-wrapper, .ant-select, .ant-input-number, .ant-picker';

/**
 * **故意限宽**的字段（issue #312 的 ⑥）—— 它们不参与「铺满」那项断言。
 *
 * 限宽是刻意的（数字只占中间几个字符，铺满 300px 反而更难看），
 * 限宽后仍要**靠左**（不居中）—— 那两项在 ⑤ 里单独断言。
 */
const LIMITED_WIDTH_LABELS = ['预估工时', '实际工时', '显示排序', '概率', '影响'];

/** 表单项的 label 文案（去掉空白）。 */
function labelText(item: Element): string {
  return (item.querySelector('label')?.textContent ?? '').trim();
}

/** 表单项里**宽度可量**的那些（只读展示项不算）。 */
function measurableItems(): HTMLElement[] {
  return formItems().filter(
    (item) =>
      controlRoot(item)?.matches(MEASURABLE_CONTROL) &&
      !LIMITED_WIDTH_LABELS.includes(labelText(item)),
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

/** 分区标题（共享组件 `ModalFormSection` 渲染的）。 */
function sectionTitles(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.ant-modal .pm-modal-form-section'),
  ).map((node) => (node.textContent ?? '').trim());
}

/* -------------------------------------------------------------------------- */
/* 四个弹窗的渲染入口                                                          */
/* -------------------------------------------------------------------------- */

async function renderTask() {
  return render(
    <TaskModalForm
      open
      onOpenChange={() => {}}
      onSubmit={async () => true}
      projectOptions={[]}
      optionsLoading={false}
    />,
  );
}

async function renderProject() {
  return render(
    <ProjectModalForm open onOpenChange={() => {}} onSubmit={async () => true} />,
  );
}

/**
 * 里程碑弹窗。
 *
 * @param statusCode 行的状态码；给 `at_risk`（规则引擎独占）时弹窗里渲染的是
 *   **只读**那一项 ⇒ 这正是「两个状态同名」问题的现场。
 */
async function renderMilestone(statusCode = 'in_progress') {
  return render(
    <MilestoneModalForm
      open
      onOpenChange={() => {}}
      onSubmit={async () => true}
      record={
        {
          id: 1,
          project_id: 1,
          name: 'M1',
          status_code: statusCode,
        } as never
      }
    />,
  );
}

async function renderRisk() {
  return render(
    <RiskModalForm open onOpenChange={() => {}} onSubmit={async () => true} />,
  );
}

/** 四个弹窗的渲染入口（按顺序）。 */
const RENDERERS = [
  { key: '任务', render: renderTask },
  { key: '项目', render: renderProject },
  { key: '里程碑', render: () => renderMilestone() },
  { key: '风险', render: renderRisk },
] as const;

/* -------------------------------------------------------------------------- */
/* 用例                                                                        */
/* -------------------------------------------------------------------------- */

describe('四个业务弹窗的表单布局（issue #312）', () => {
  beforeAll(async () => {
    await page.viewport(VIEWPORT.width, VIEWPORT.height);
  });

  afterAll(async () => {
    // 还原全局视口（仓库默认是手机宽 414×896）
    await page.viewport(414, 896);
  });

  afterEach(async () => {
    await cleanup();
  });

  describe('① label 右对齐 + ② 控件铺满', () => {
    for (const { key, render: renderModal } of RENDERERS) {
      it(`${key}弹窗：label 右对齐、控件铺满自己那一格`, async () => {
        await renderModal();
        await waitForModal();

        const items = formItems();
        expect(items.length, '弹窗里得有表单项').toBeGreaterThan(0);

        for (const item of items) {
          const label = labelCol(item);
          expect(label, `表单项「${labelText(item)}」要有 label 列`).toBeTruthy();
          expect(
            getComputedStyle(label as HTMLElement).textAlign,
            `表单项「${labelText(item)}」的 label 要右对齐`,
          ).toBe('right');
        }

        for (const item of measurableItems()) {
          const control = controlRoot(item) as HTMLElement;
          const cell = controlCol(item) as HTMLElement;
          const controlWidth = control.getBoundingClientRect().width;
          const cellWidth = cell.getBoundingClientRect().width;
          expect(
            Math.abs(controlWidth - cellWidth),
            `表单项「${labelText(item)}」的控件（${controlWidth}px）要铺满那一格（${cellWidth}px）`,
          ).toBeLessThanOrEqual(4);
        }
      });
    }
  });

  describe('③ 分区', () => {
    it('四个弹窗都有分区，且分区标题四个一致', async () => {
      /** 每个弹窗的分区标题样式（用来比对「四个一致」）。 */
      const styles: Array<{ fontSize: string; fontWeight: string; color: string }> =
        [];

      for (const { render: renderModal } of RENDERERS) {
        await renderModal();
        await waitForModal();

        const titles = sectionTitles();
        expect(titles.length, '弹窗里要有分区').toBeGreaterThanOrEqual(2);
        // 分区标题不许是空的
        for (const title of titles) {
          expect(title.length).toBeGreaterThan(0);
        }

        const first = document.querySelector<HTMLElement>(
          '.ant-modal .pm-modal-form-section > div',
        );
        expect(first, '分区标题要有一个样式载体').toBeTruthy();
        const computed = getComputedStyle(first as HTMLElement);
        styles.push({
          fontSize: computed.fontSize,
          fontWeight: computed.fontWeight,
          color: computed.color,
        });

        await cleanup();
      }

      // 四个弹窗的分区标题**样式一致**（同一套做法）
      for (const style of styles) {
        expect(style).toEqual(styles[0]);
      }
    });

    it('任务弹窗分三组：基本信息 / 计划与工时 / 补充', async () => {
      await renderTask();
      await waitForModal();
      expect(sectionTitles()).toEqual(['基本信息', '计划与工时', '补充']);
    });

    it('项目弹窗分三组：基本信息 / 计划与归属 / 补充', async () => {
      await renderProject();
      await waitForModal();
      expect(sectionTitles()).toEqual(['基本信息', '计划与归属', '补充']);
    });

    it('里程碑弹窗分两组：基本信息 / 计划与状态', async () => {
      await renderMilestone();
      await waitForModal();
      expect(sectionTitles()).toEqual(['基本信息', '计划与状态']);
    });

    it('风险弹窗分三组：基本信息 / 评估 / 应对', async () => {
      await renderRisk();
      await waitForModal();
      expect(sectionTitles()).toEqual(['基本信息', '评估', '应对']);
    });
  });

  describe('④ 长 label 已缩短', () => {
    it('任务/项目/里程碑：计划开始日期→开始日期、计划截止日期→截止日期', async () => {
      for (const { render: renderModal } of [
        { key: '任务', render: renderTask },
        { key: '项目', render: renderProject },
        { key: '里程碑', render: () => renderMilestone() },
      ]) {
        await renderModal();
        await waitForModal();

        const texts = formItems().map(labelText);
        expect(texts, `${renderModal.name} 要有「开始日期」`).toContain('开始日期');
        expect(texts, `${renderModal.name} 要有「截止日期」`).toContain('截止日期');
        expect(texts, `${renderModal.name} 不许再有「计划开始日期」`).not.toContain(
          '计划开始日期',
        );
        expect(texts, `${renderModal.name} 不许再有「计划截止日期」`).not.toContain(
          '计划截止日期',
        );

        await cleanup();
      }
    });

    it('风险：缓解措施截止→缓解截止、升级触发时间→升级触发', async () => {
      await renderRisk();
      await waitForModal();

      const texts = formItems().map(labelText);
      expect(texts).toContain('缓解截止');
      expect(texts).toContain('升级触发');
      expect(texts).not.toContain('缓解措施截止');
      expect(texts).not.toContain('升级触发时间');
    });
  });

  describe('⑤ 数值字段限宽', () => {
    /** 找一个 label 精确匹配的表单项。 */
    function itemByLabel(label: string): HTMLElement {
      const item = formItems().find((it) => labelText(it) === label);
      expect(item, `要能找到表单项「${label}」`).toBeTruthy();
      return item as HTMLElement;
    }

    it('任务：预估工时 / 实际工时 ≤ 160px 且靠左', async () => {
      await renderTask();
      await waitForModal();

      for (const label of ['预估工时', '实际工时']) {
        const item = itemByLabel(label);
        const control = controlRoot(item) as HTMLElement;
        const cell = controlCol(item) as HTMLElement;
        expect(
          control.getBoundingClientRect().width,
          `「${label}」要限宽`,
        ).toBeLessThanOrEqual(MODAL_FORM_NUMERIC_WIDTH + 4);
        // 限宽后仍**靠左**（不居中）
        expect(
          Math.abs(
            control.getBoundingClientRect().left - cell.getBoundingClientRect().left,
          ),
          `「${label}」限宽后要靠左`,
        ).toBeLessThanOrEqual(4);
      }
    });

    it('里程碑：显示排序 ≤ 160px 且靠左', async () => {
      await renderMilestone();
      await waitForModal();

      const item = itemByLabel('显示排序');
      const control = controlRoot(item) as HTMLElement;
      const cell = controlCol(item) as HTMLElement;
      expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(
        MODAL_FORM_NUMERIC_WIDTH + 4,
      );
      expect(
        Math.abs(
          control.getBoundingClientRect().left - cell.getBoundingClientRect().left,
        ),
      ).toBeLessThanOrEqual(4);
    });

    it('风险：概率 / 影响 ≤ 160px 且靠左', async () => {
      await renderRisk();
      await waitForModal();

      for (const label of ['概率', '影响']) {
        const item = itemByLabel(label);
        const control = controlRoot(item) as HTMLElement;
        const cell = controlCol(item) as HTMLElement;
        expect(
          control.getBoundingClientRect().width,
          `「${label}」要限宽`,
        ).toBeLessThanOrEqual(MODAL_FORM_NUMERIC_WIDTH + 4);
        expect(
          Math.abs(
            control.getBoundingClientRect().left - cell.getBoundingClientRect().left,
          ),
          `「${label}」限宽后要靠左`,
        ).toBeLessThanOrEqual(4);
      }
    });
  });

  describe('⑥ 里程碑的两个「状态」不再同名', () => {
    it('规则引擎独占时：只读那一项叫「规则状态」，没有叫「状态」的', async () => {
      await renderMilestone('at_risk');
      await waitForModal();

      const texts = formItems().map(labelText);
      expect(texts).toContain('规则状态');
      expect(texts).not.toContain('状态');
    });

    it('普通状态时：可编辑的那一项叫「状态」，没有「规则状态」', async () => {
      await renderMilestone('in_progress');
      await waitForModal();

      const texts = formItems().map(labelText);
      expect(texts).toContain('状态');
      expect(texts).not.toContain('规则状态');
    });
  });
});
