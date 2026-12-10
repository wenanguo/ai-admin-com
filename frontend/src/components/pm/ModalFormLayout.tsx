import { Col } from 'antd';
import type React from 'react';

/**
 * 业务弹窗的**布局约定**（issue #312）。
 *
 * ## 为什么要有这个文件
 *
 * 任务 / 项目 / 里程碑 / 风险四个弹窗以前**逐字相同**地写着同一套布局参数
 * （`labelCol={{span:5}}` + `wrapperCol={{span:19}}` + `labelAlign="start"`），
 * 所以它们**一样丑** —— 不是任务独有问题。
 *
 * ⇒ 这套参数现在**只在这里写一遍**，四个弹窗都从这里取：
 * ⇒ 「四个弹窗一致」从「靠自觉」变成「**结构上不可能不一致**」。
 *
 * ## 参数为什么这么定
 *
 * - `labelCol`：固定 **96px** + **右对齐**。
 *   - 固定宽度 ⇒ 四个弹窗里所有字段的**输入框左边缘在同一条竖线上**（看着齐）；
 *   - 右对齐 ⇒ 短标签（「类型」「状态」）不会顶在最左边参差着。
 *   - ⚠️ antd v6.7 起 `labelAlign` 只认 `start` / `end`（`right` 已改名），
 *     所以**不再写 `labelAlign`**（默认就是 `end` = 右对齐），
 *     右对齐改由 `labelCol.style.textAlign` 明确钉住（验收要断言的就是它）。
 * - `wrapperCol`：`flex: 'auto'` ⇒ 控件吃掉 label 之外**剩下的全部宽度**
 *   （旧的 `span:19` 右边永远空一截 ⇒ 输入框不满格）。
 * - antd 的 `Col` 会把 `flex: '96px'` 解析成 `flex: 0 0 96px`（**固定**宽度，
 *   不伸缩）⇒ label 永远是 96px，不会被挤窄或撑宽。
 */

/** label 列：固定 96px + 右对齐（四个弹窗共用）。 */
export const MODAL_FORM_LABEL_COL = {
  flex: '96px',
  style: { textAlign: 'right' },
} as const;

/** 控件列：吃掉 label 之外剩下的全部宽度（四个弹窗共用）。 */
export const MODAL_FORM_WRAPPER_COL = { flex: 'auto' } as const;

/**
 * 数值字段的**限宽**（四个弹窗共用）。
 *
 * 铺满之后一条 400px 宽的数字框反而更难看（数字只占中间几个字符），
 * ⇒ 数值字段限宽，并**留在自己那一格的左边**（不居中）。
 */
export const MODAL_FORM_NUMERIC_WIDTH = 160;

/**
 * **日期框要铺满自己那一格**（四个弹窗共用）。
 *
 * ⚠️ antd 的日期框默认是**自适应宽**（不像输入框/下拉那样默认 100%）
 * ⇒ 不显式给宽度，它只占一百多像素，右边空一大截
 * ⇒ 跟旁边的输入框排在一起时**参差得很**（实测：149px vs 332px）。
 * ⇒ 这里显式给 `100%`（= 自己那一格的全部宽度）。
 */
export const MODAL_FORM_DATE_PICKER_STYLE = { width: '100%' } as const;

/** 分区标题的 class（e2e / 静态守卫靠它定位「分区标题」）。 */
export const MODAL_FORM_SECTION_CLASS = 'pm-modal-form-section';

export type ModalFormSectionProps = {
  /** 分区标题（如「基本信息」「计划与工时」）。 */
  title: string;
};

/**
 * 弹窗的**分区标题**。
 *
 * 字段一多（一屏 20 个上下）就看不出结构 ⇒ 按内容分成几组，组与组之间
 * 一条线 + 一个标题。
 *
 * ⚠️ **必须是 `Col`**：`ProForm` 的栅格模式把子元素渲染在一个 `Row` 里，
 * 而**只有 `ProFormField` 会自己渲染 `Col`** ⇒ 裸的 `<div>` 躺在 `Row` 里
 * 会被压成一条窄缝（同 `ProForm.Item` 的老问题）⇒ 这里手写 `Col span={24}`
 * 占满整行。
 */
const ModalFormSection: React.FC<ModalFormSectionProps> = ({ title }) => (
  <Col span={24} className={MODAL_FORM_SECTION_CLASS}>
    <div className="mt-4 mb-1 flex items-center gap-2 text-sm font-medium text-gray-500">
      <span className="whitespace-nowrap">{title}</span>
      <span className="h-px flex-1 bg-gray-200" />
    </div>
  </Col>
);

export default ModalFormSection;
