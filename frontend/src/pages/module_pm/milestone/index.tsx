/**
 * 里程碑管理页 —— 路由 `/pm/milestone`（菜单由后端下发，目录挂在 /pm 下）。
 *
 * ⚠️ 本页只是**路由壳**：界面在 `MilestoneWorkspace` 里
 * （列表界面在 `MilestoneListView`；**筛选条件落在 URL 上**在 `MilestoneWorkspace`
 * · issue #433）。
 *
 * ⚠️ 项目详情页的「里程碑」页签用的是**同一个列表组件**（只是限定了当前项目）
 *    ⇒ 那个页签**不做 URL 同步**（那个 URL 上还有别的东西）。
 */
import type React from 'react';
import { MilestoneWorkspace } from '@/components/pm/milestone/MilestoneWorkspace';

const MilestoneManagement: React.FC = () => <MilestoneWorkspace />;

export default MilestoneManagement;
