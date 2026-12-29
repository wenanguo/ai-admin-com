import {
  AppstoreOutlined,
  BarChartOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { Segmented } from 'antd';
import type React from 'react';

/**
 * **视图切换器**（列表 / 看板 / 甘特）—— **三个视图共用**这一个组件。
 *
 * ## 为什么抽出来
 *
 * 切换器现在**住在三个视图里**（issue #282）：
 * - 列表视图 ⇒ 落在 ProTable 工具栏行**最右容器**里、**那三个默认图标的右边**
 *   （⟳ 刷新 · ⚙ 密度 · ⚙ 列设置 ⇒ 用 `optionsRender` 追加 · issue #661
 *   ⇒ **真正贴到那一行的最右**；#358 的旧口径「齿轮左边 ≈ 88px」已被推翻）；
 * - 看板 / 甘特 ⇒ 落在各自 `ProCard` 的 **`extra`**（标题行右侧）。
 *
 * ⇒ 三个视图各写一份的话，**选项与图标会漂**（改一个忘了另一个）
 * ⇒ 而且「切换器长什么样」这件事要改就得改多处 ⇒ **抽成一份**。
 *
 * ⚠️ **只有三个选项**（issue #562）：第 4 个「树」视图**没了**
 *    ⇒ 树结构**并进列表视图**了（列表 = 可展开的树形表格）
 *    ⇒ ⇒ 切换器回到 **列表 / 看板 / 甘特**。
 *
 * ## 为什么放在这个文件里（而不是 `TaskWorkspace`）
 *
 * `TaskWorkspace` 只管「现在是哪个视图」与「切视图」，
 * **不再自己渲染切换器**（它挪进各个视图了）
 * ⇒ 切换器的类型（`TaskView`）跟着组件走 ⇒ 一处来源。
 */

/** 三种展现形式（issue #562：树结构并进「列表」⇒ 少了第 4 种） */
export type TaskView = 'list' | 'board' | 'gantt';

/**
 * Segmented 的选项（图标 + 文案）。
 *
 * ⚠️ **这三个选项的文案一个字都不许改**（`列表` / `看板` / `甘特`）
 *    ⇒ e2e 靠它们定位。
 * ⛔ **不许再加回「树」**（issue #562）⇒ 树结构在**列表视图**里呈现。
 */
const VIEW_OPTIONS = [
  { label: '列表', value: 'list', icon: <UnorderedListOutlined /> },
  { label: '看板', value: 'board', icon: <AppstoreOutlined /> },
  { label: '甘特', value: 'gantt', icon: <BarChartOutlined /> },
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
        工具栏行右边已经有搜索框 + 查询 + 筛选 + 新增 + 三个默认图标
        ⇒ 窄屏时那一行会**换行**（`flex-wrap: wrap`）
        ⇒ 宁可**换行**，也别把「列表/看板/甘特」三个字压扁了认不出来
        ⇒ `flexShrink: 0` 就是「不缩」的意思。
      */
      style={{ flexShrink: 0 }}
    />
  );
}
