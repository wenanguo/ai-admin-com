/**
 * 风险登记册页 —— 路由 `/pm/risk`（菜单由后端下发，目录挂在 /pm 下）。
 *
 * ⚠️ 本页只是**路由壳**：界面在 `RiskWorkspace` 里
 * （列表界面在 `RiskListView`；**筛选条件落在 URL 上**在 `RiskWorkspace`
 * · issue #433）。
 *
 * ⚠️ 项目详情页的「风险」页签用的是**同一个列表组件**（只是限定了当前项目）
 *    ⇒ 那个页签**不做 URL 同步**（那个 URL 上还有别的东西）。
 */
import type React from 'react';
import { RiskWorkspace } from '@/components/pm/risk/RiskWorkspace';

const RiskRegister: React.FC = () => <RiskWorkspace />;

export default RiskRegister;
