/**
 * **添加项目成员**的弹窗表单（issue #383）。
 *
 * ## 为什么单独一个文件
 *
 * 成员页签（`src/pages/module_pm/project/MembersTab.tsx`）只管**表格**；
 * 弹窗表单的字段、校验、错误提示都在这里 ⇒ 两边各自清楚。
 *
 * ## 表单里有什么
 *
 * - **用户**：远程搜索下拉（`listUsers`，`name` 关键字，`page_size` 100）——
 *   写法与项目表单的「负责人」一致（`components/pm/project/ProjectModalForm.tsx`）。
 *   ⚠️ 这个接口在后端要 `module_system:user:query` 权限；没有时这一项填不了。
 * - **角色**：字典 `module_pm_project_role` 的五档（浏览者/成员/执行者/管理者/所有者），
 *   **默认「成员」**（`member`）—— 提交的是**线上码**，不是中文标签。
 *
 * ## 已在列表里的用户
 *
 * 候选里**剔掉**已在成员列表里的用户（前端过滤）。
 * ⚠️ 但这只是**尽力而为**：`listUsers` 一次只回一页（100 人），
 * 用户若不在这一页里就过滤不到 ⇒ **后端仍可能报「已经是成员」**
 * ⇒ 这种错误必须**明确提示出来**，不能静默失败（见下面的 `Alert`）。
 */
import { ModalForm, ProFormSelect } from '@ant-design/pro-components';
import { Alert } from 'antd';
import type React from 'react';
import { useRef, useState } from 'react';
import {
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { listUsers } from '@/services/api/system/user';
import { readableErrorMessage } from '@/services/response';

/** 默认角色（字典 `module_pm_project_role` 的线上码） */
export const DEFAULT_MEMBER_ROLE = 'member';

/**
 * ⭐ **「管理者」角色的线上码**（issue #593）——
 * 字典 `module_pm_project_role` 的 **`manager`**。
 *
 * ⚠️ **创建项目时把创建人加进成员，用的就是这个角色**
 *    （人 2026-12-24 原话：「默认我就是管理者」）。
 */
export const OWNER_ROLE_CODE = 'manager';

/** 弹窗表单的值 */
export type MemberFormValues = {
  /** 选中的用户 id（sys_user.id） */
  user_id?: number;
  /** 角色线上码 */
  role_code?: string;
};

/** 添加成员弹窗的 props */
export interface MemberModalFormProps {
  /** 弹窗是否打开 */
  open: boolean;
  /** 弹窗开关变化 */
  onOpenChange: (open: boolean) => void;
  /**
   * 提交。
   *
   * **成功 resolve / 失败 reject** ⇒ 失败时弹窗**不关**，并把错误显示在弹窗里。
   */
  onSubmit: (values: MemberFormValues) => Promise<void>;
  /** 已在成员列表里的用户 id —— 候选里要剔掉他们 */
  memberUserIds: number[];
}

/**
 * 添加项目成员的弹窗表单。
 */
const MemberModalForm: React.FC<MemberModalFormProps> = ({
  open,
  onOpenChange,
  onSubmit,
  memberUserIds,
}) => {
  /** 弹窗内的错误提示（提交失败时显示） */
  const [error, setError] = useState<string | null>(null);

  /** 角色字典（五档） */
  const { options: roleOptions } = useDictOptions('module_pm_project_role');

  /*
    已在成员列表里的用户 id —— 放进 ref。

    ⚠️ **为什么用 ref 而不是直接闭包捕获**：`ProFormSelect` 的 `request`
    会在**搜索时**被调用 ⇒ 闭包里若捕获的是旧数组，
    成员表刷新后新增的人就过滤不掉 ⇒ 用 ref 保证每次都拿到**最新**的成员列表。
  */
  const memberIdsRef = useRef(memberUserIds);
  memberIdsRef.current = memberUserIds;

  return (
    <ModalForm<MemberFormValues>
      title="添加成员"
      open={open}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      // 顺带保证每次打开都是一张干净的表单(不会带上一次的残留值)
      modalProps={{ destroyOnHidden: true }}
      width={560}
      layout="horizontal"
      // label 固定 96px + 右对齐、控件吃满剩下的宽度(issue #312 的统一口径)
      labelCol={MODAL_FORM_LABEL_COL}
      wrapperCol={MODAL_FORM_WRAPPER_COL}
      // 默认角色是「成员」(线上码 member)
      initialValues={{ role_code: DEFAULT_MEMBER_ROLE }}
      onOpenChange={(next) => {
        // 关闭时清掉上一次的错误提示(下次打开是干净的)
        if (!next) setError(null);
        onOpenChange(next);
      }}
      onFinish={async (values) => {
        try {
          await onSubmit(values);
          setError(null);
          // 返回 true ⇒ 弹窗关闭
          return true;
        } catch (submitError) {
          // ⚠️ **失败不许静默**:弹窗里给出可读提示(后端那句人话),
          //    并保持弹窗打开(返回 false)
          setError(
            readableErrorMessage(submitError, '添加成员失败，请稍后重试'),
          );
          return false;
        }
      }}
    >
      {error ? (
        <Alert
          type="error"
          showIcon
          title="添加成员失败"
          description={error}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      <ProFormSelect<MemberFormValues>
        name="user_id"
        label="用户"
        showSearch
        debounceTime={300}
        fieldProps={{
          placeholder: '输入姓名搜索',
          // ⚠️ **必须按 label 过滤**：antd 的 Select 默认拿 **value** 过滤
          //    ⇒ 键入「李」会把 value=2 的「李四」滤掉(看着像搜不到人)
          optionFilterProp: 'label',
        }}
        /*
          远程搜索:候选来自 listUsers(按姓名关键字)。

          ⚠️ `listUsers` 一次只回**一页**(100 人)⇒ 已在成员列表里的用户
          **可能不在这页里**⇒ 前端过滤挡不住 ⇒ 后端仍可能报「已经是成员」
          ⇒ 那种错误由弹窗里的 Alert 明确提示出来。
        */
        request={async ({ keyWords }: { keyWords?: string }) => {
          const keyword = keyWords?.trim();
          const res = await listUsers({
            page_no: 1,
            page_size: 100,
            ...(keyword ? { name: keyword } : {}),
          });
          const excluded = new Set(memberIdsRef.current);
          return (res?.data?.items ?? []).flatMap((user) =>
            user.id == null || excluded.has(user.id)
              ? []
              : [
                  {
                    label: user.name ?? user.username ?? String(user.id),
                    value: user.id,
                  },
                ],
          );
        }}
        rules={[{ required: true, message: '请选择用户' }]}
      />
      <ProFormSelect<MemberFormValues>
        name="role_code"
        label="角色"
        // 字典下拉:label 给人看,value(线上码)给后端
        options={roleOptions.map((option) => ({
          label: option.label,
          value: option.value,
        }))}
        fieldProps={{
          placeholder: '请选择角色',
          // 同上:按 label 过滤(默认按 value 过滤会搜不到中文)
          optionFilterProp: 'label',
        }}
        rules={[{ required: true, message: '请选择角色' }]}
      />
    </ModalForm>
  );
};

export default MemberModalForm;
