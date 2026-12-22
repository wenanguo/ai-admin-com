import {
  ApartmentOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { Segmented } from 'antd';
import type React from 'react';

/**
 * **视图切换器**（列表 / 看板 / 甘特 / **树**）—— **四个视图共用**这一个组件。
 *
 * ## 为什么抽出来
 *
 * 切换器现在**住在四个视图里**（issue #282 · #492）：
 * - 列表视图 ⇒ 落在 ProTable 的**工具栏行末尾**（= 齿轮左边 ⇒ 最右）；
 * - 看板 / 甘特 / 树 ⇒ 落在各自 `ProCard` 的 **`extra`**（标题行右侧）。
 *
 * ⇒ 四个视图各写一份的话，**选项与图标会漂**（改一个忘了另一个）
 * ⇒ 而且「切换器长什么样」这件事要改就得改多处 ⇒ **抽成一份**。
 *
 * ## 为什么放在这个文件里（而不是 `TaskWorkspace`）
 *
 * `TaskWorkspace` 只管「现在是哪个视图」与「切视图」，
 * **不再自己渲染切换器**（它挪进各个视图了）
 * ⇒ 切换器的类型（`TaskView`）跟着组件走 ⇒ 一处来源。
 */

/** 四种展现形式（树视图 = issue #492） */
export type TaskView = 'list' | 'board' | 'gantt' | 'tree';

/**
 * Segmented 的选项（图标 + 文案）。
 *
 * ⚠️ **前三个选项的文案一个字都不许改**（`列表` / `看板` / `甘特`）
 *    ⇒ e2e 靠它们定位。
 * ⚠️ 第四个是**树视图**（issue #492）⇒ 文案 `树`（新的 ⇒ 没有历史包袱）。
 */
const VIEW_OPTIONS = [
  { label: '列表', value: 'list', icon: <UnorderedListOutlined /> },
  { label: '看板', value: 'board', icon: <AppstoreOutlined /> },
  { label: '甘特', value: 'gantt', icon: <BarChartOutlined /> },
  { label: '树', value: 'tree', icon: <ApartmentOutlined /> },
];

/** 视图切换器的 props */
export interface TaskViewSwitcherProps {
  /** 当前是哪个视图（Segmented 的选中项） */
  value: TaskView;
  /** 切视图（只改 URL ⇒ 不重新取数） */
  onChange(next: TaskView): void;
}

/**
 * 视图切换器。
 *
 * @param props `value` 当前视图；`onChange` 切视图
 */
export function TaskViewSwitcher({
  value,
  onChange,
}: TaskViewSwitcherProps): React.ReactElement {
  return (
    <Segmented
      value={value}
      onChange={(next) => onChange(next as TaskView)}
      options={VIEW_OPTIONS}
      /*
        ⚠️ **不许被挤扁**（issue #282 的第 5 条：宽度要量）：
        工具栏行右边已经有搜索框 + 查询 + 筛选 + 新增 + 齿轮
        ⇒ 窄屏时那一行会**换行**（`flex-wrap: wrap`）
        ⇒ 宁可**换行**，也别把「列表/看板/甘特」三个字压扁了认不出来
        ⇒ `flexShrink: 0` 就是「不缩」的意思。
      */
      style={{ flexShrink: 0 }}
    />
  );
}
