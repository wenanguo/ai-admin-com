import { ProFormSelect } from '@ant-design/pro-components';
import type React from 'react';

/**
 * **项目详情页签模式下的「所属项目」字段**（issue #659）——
 * **渲染出来，但不可操作**（`disabled`）。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-28 的原话：
 * 「现在新增/编辑里程碑和任务，虽然实现了在项目详情里面不展现当前项目选择，
 *   但是下面的输入框会自动跳到隐藏的所属项目一行，我觉得这个地方应该是固定的，
 *   把原来的不显示改成显示，但是是不可操作的」
 *
 * ⇒ #618 / #621 的口径（「**不渲染**」）要改成「**渲染但 disabled**」：
 *   - **行位置固定**（下面的输入框不再顶上来占掉「所属项目」那一行）；
 *   - **显示的值 = 当前项目**（项目名，不是 id）；
 *   - **不可操作**：灰底、点不开、搜不了。
 *
 * ## 为什么用「共享组件」而不是三个弹窗各写一份
 *
 * 里程碑 / 任务 / 风险三个弹窗的「所属项目」字段**要的东西完全一样**
 * （同一个 label、同一个 disabled、同一个「显示项目名、值是 id」的口径）⇒
 * 三处各写一份 ⇒ 迟早漂 ⇒ **只有一份**。
 *
 * ## ⚠️ 表单值仍然是 `project_id`（id）
 *
 * `name="project_id"` ⇒ 表单里这一项的值**就是那个 id** ⇒
 * 提交载荷的形状**一个字没变**（后端要的是 id，不是项目名）。
 *
 * @param projectId 被锁定的项目 id（编辑态用记录自身的 project_id）
 * @param projectName 当前项目名（显示用；缺了就退化成「项目 #<id>」）
 */
export type LockedProjectSelectProps = {
  /** 被锁定的项目 id（编辑态用记录自身的 `project_id`） */
  projectId: number;
  /** 当前项目名（显示用） */
  projectName?: string | null;
};

const LockedProjectSelect: React.FC<LockedProjectSelectProps> = ({
  projectId,
  projectName,
}) => (
  <ProFormSelect
    name="project_id"
    label="所属项目"
    /**
     * ⛔ **不可操作**（issue #659）——
     * `fieldProps.disabled` ⇒ antd Select 渲染成灰底、点不开、搜不了。
     */
    fieldProps={{ disabled: true }}
    /**
     * 候选只有**当前这一个** ⇒ 显示的是**项目名**（不是裸 id），
     * 而表单里存的值仍是 `project_id`（那个 id）⇒ 提交形状不变。
     */
    options={[
      {
        label: projectName?.trim() || `项目 #${projectId}`,
        value: projectId,
      },
    ]}
    rules={[{ required: true, message: '请选择所属项目' }]}
  />
);

export default LockedProjectSelect;
