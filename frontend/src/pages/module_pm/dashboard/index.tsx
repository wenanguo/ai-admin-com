/**
 * **PM 工作台页** —— 路由 `/pm/dashboard`（issue #490）。
 *
 * ## 页面壳
 *
 * 真正的界面在 `@/components/pm/dashboard/Workspace` 里（与其它 PM 页同范式）
 * ⇒ ⇒ 以后要挪位置 / 换布局 = 换个 import。
 *
 * ## 入口
 *
 * - **直接访问 `/pm/dashboard`** 能渲染（**不依赖侧边栏**）；
 * - 项目列表页工具栏有「工作台」按钮 + 项目详情页有回工作台的链接
 *   ⇒ ⇒ 侧边栏入口要等**后端菜单**下发（`route_path=/pm/dashboard`）——
 *   **那是已知边界**（不碰后端仓），所以前端自带入口。
 */
import type React from 'react';
import { Workspace } from '@/components/pm/dashboard/Workspace';

const PmDashboard: React.FC = () => <Workspace />;

export default PmDashboard;
