import {
  ModalForm,
  ProFormDatePicker,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import type React from 'react';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import type {
  ProjectCreateParams,
  ProjectOut,
} from '@/services/api/pm/project';
import { getProjectDetail } from '@/services/api/pm/project';
import { listUsers } from '@/services/api/system/user';
import { getMessage } from '@/utils/appMessage';

export type ProjectModalProps = {
  open: boolean;
  record?: ProjectOut;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: ProjectCreateParams) => Promise<boolean>;
};

/**
 * 标签(JSON 数组字符串)的校验:后端存的就是字符串,前端只保证它是合法的
 * JSON 数组且元素都是字符串 —— 序列化是表单层的职责,service 层原样透传。
 */
function validateTags(_: unknown, value: string | undefined): Promise<void> {
  if (!value) return Promise.resolve();
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      !parsed.every((tag) => typeof tag === 'string')
    ) {
      return Promise.reject(
        new Error('标签必须是字符串组成的 JSON 数组,如 ["财务","合规"]'),
      );
    }
    return Promise.resolve();
  } catch {
    return Promise.reject(
      new Error('标签必须是合法的 JSON 数组,如 ["财务","合规"]'),
    );
  }
}

const ProjectModalForm: React.FC<ProjectModalProps> = ({
  open,
  record,
  onOpenChange,
  onSubmit,
}) => {
  /**
   * 是不是「编辑」态（有 id 就是编辑）。
   *
   * ⚠️ **状态字段只在新增时渲染**（issue #436）：状态变更走**专门的推进入口**
   *    （`ProjectTransitionModal` ⇒ 后端 `transition` 端点 ⇒ 写 audit 日志），
   *    不许在普通编辑表单里随手把状态改掉。
   */
  const editing = record?.id != null;

  /**
   * ⭐ **当前登录用户**（issue #593）——
   * 「创建项目时，负责人默认是**我**」（人 2026-12-24 原话：「我作为项目的负责人，
   * 创建项目的时候，默认我就是管理者」）⇒ ⇒ **新增态**的负责人默认当前用户。
   *
   * ⚠️ **编辑态不覆盖**：已有项目的负责人是**别人**时不能被我打开表单就改掉
   * ⇒ ⇒ 只在**新增**时给默认值。
   */
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id;

  return (
    <ModalForm<ProjectCreateParams>
      title={record?.id ? '编辑项目' : '新增项目'}
      open={open}
      initialValues={{
        code: record?.code ?? undefined,
        name: record?.name ?? undefined,
        description: record?.description ?? undefined,
        // ⭐ issue #593：新增时负责人**默认当前登录用户**（可改）
        owner_id: record?.owner_id ?? (editing ? undefined : currentUserId),
        status_code: record?.status_code ?? undefined,
        priority_code: record?.priority_code ?? undefined,
        start_date: record?.start_date ?? undefined,
        due_date: record?.due_date ?? undefined,
        visibility_code: record?.visibility_code ?? undefined,
        tags: record?.tags ?? undefined,
      }}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      modalProps={{ destroyOnHidden: true }}
      // 两列布局（字段多，一列排下来要滚很久）
      width={920}
      grid
      rowProps={{ gutter: 16 }}
      colProps={{ span: 12 }}
      // 标签在左边（原型就是左标签）：ProForm v3 默认竖排
      layout="horizontal"
      // label 固定 96px + 右对齐、控件吃满剩下的宽度（issue #312）
      // ⇒ 参数在 `ModalFormLayout` 里**只写一遍**，四个弹窗共用
      labelCol={MODAL_FORM_LABEL_COL}
      wrapperCol={MODAL_FORM_WRAPPER_COL}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        /*
          ⚠️ **编辑态：提交前重新读一次当前状态**（issue #436）。

          后端 update 是**整对象 PUT**（`ModulePmProjectUpdateSchema` 继承
          `CreateSchema` ⇒ `status_code` **必填**）⇒ 提交体里必须带它；
          但状态**不在这个表单里改了**（推进入口负责）⇒ 这里带的是
          **当前真实的状态**。

          ⛔ **不许**直接用弹窗打开时的旧值（`record.status_code`）：
          整对象 PUT 会把**别人刚推进的状态覆盖回去**（整对象 PUT 的固有竞态）。
          ✅ **提交前重新读一次**（`getProjectDetail`）⇒ 取回**当前** `status_code`
          原样带回去 —— 这条是**防覆盖**，**不是**迁移校验
          （读回来的值原样带，不做任何「能不能改」的判断）。

          读失败 ⇒ **不提交**（宁可让人重试，也不要拿旧值去覆盖）。
        */
        if (editing && record?.id != null) {
          let currentStatus: string | undefined;
          try {
            const detail = await getProjectDetail(record.id, {
              // 失败由本表单自己提示 ⇒ 不走全局 errorHandler（避免弹两次）
              skipErrorHandler: true,
            });
            currentStatus = detail?.data?.status_code ?? undefined;
          } catch {
            getMessage().error('读取项目状态失败，请重试');
            return false;
          }
          if (!currentStatus) {
            getMessage().error('读取项目状态失败，请重试');
            return false;
          }
          // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
          return onSubmit({ ...values, status_code: currentStatus });
        }
        // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
        return onSubmit(values);
      }}
    >
      <ProFormText
        name="code"
        label="项目编码"
        fieldProps={{ placeholder: '如 AIPM-CORE' }}
        rules={[
          { required: true, message: '请输入项目编码' },
          // 后端 ModulePmProjectCreateSchema.code 的正则(租户内唯一)
          {
            pattern: /^[A-Z0-9_-]{2,32}$/,
            message: '项目编码需为 2-32 位大写字母/数字/下划线/连字符',
          },
        ]}
      />
      <ProFormText
        name="name"
        label="项目名称"
        rules={[{ required: true, message: '请输入项目名称' }]}
      />
      <ProFormTextArea
        name="description"
        label="项目描述"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 3 }}
      />
      <ProFormSelect
        name="owner_id"
        label="负责人"
        showSearch
        debounceTime={300}
        fieldProps={{ placeholder: '输入姓名搜索' }}
        rules={[{ required: true, message: '请选择负责人' }]}
        /*
          远程搜索:候选来自 listUsers。⚠️ 这个接口在后端要
          module_system:user:query 权限;没有时只有这项表单填不了。
          ProFormSelect 默认 showSearch: true,与列级 select 不同
          (列级必须显式开,见工单页处理人列的注释)。

          行里的负责人(owner_by,后端随行返回的冗余字段)一并当候选:
          远程搜索只回一页(100 个用户),负责人不在这页里时,编辑框里
          只能显示一个裸 id。补进去就显示名字 —— 提交的值仍然是 id。
        */
        request={async ({ keyWords }: { keyWords?: string }) => {
          const keyword = keyWords?.trim();
          const res = await listUsers({
            page_no: 1,
            page_size: 100,
            ...(keyword ? { name: keyword } : {}),
          });
          const options = (res?.data?.items ?? []).flatMap((user) =>
            user.id == null
              ? []
              : [
                  {
                    label: user.name ?? user.username ?? String(user.id),
                    value: user.id,
                  },
                ],
          );
          const owner = record?.owner_by;
          if (keyword || !owner || owner.id == null) return options;
          if (options.some((option) => option.value === owner.id)) {
            return options;
          }
          return [
            {
              label: owner.name ?? owner.username ?? String(owner.id),
              value: owner.id,
            },
            ...options,
          ];
        }}
      />
      {/*
        字典下拉。

        ⚠️ 用 `ProFormSelect` + `toProSelectRequest`，**不用 `ProForm.Item`**：
        `ProForm.Item` 不是 `ProFormField`，它不会渲染栅格的 `Col`
        ⇒ 直接躺在 `Row` 里会被压成一条窄缝。

        ⚠️ **「状态」只在新增时渲染**（issue #436）：
        状态变更走**推进入口**（`ProjectTransitionModal`）⇒
        编辑态**不渲染可编辑的状态控件**（初始值仍留着 —— 新增时它是必填项）。
      */}
      {editing ? null : (
        <ProFormSelect
          name="status_code"
          label="状态"
          request={toProSelectRequest('module_pm_project_status')}
          rules={[{ required: true, message: '请选择状态' }]}
        />
      )}
      <ProFormSelect
        name="priority_code"
        label="优先级"
        request={toProSelectRequest('module_pm_priority')}
        rules={[{ required: true, message: '请选择优先级' }]}
      />
      <ProFormSelect
        name="visibility_code"
        label="可见性"
        request={toProSelectRequest('module_pm_visibility')}
        rules={[{ required: true, message: '请选择可见性' }]}
      />
      {/* ModalForm 默认 dateFormatter='string',提交的就是 YYYY-MM-DD 字符串 */}
      {/* ⚠️ label 缩短了（issue #312），但 `rules` 的文案**一字不动**（不许改校验规则） */}
      <ProFormDatePicker
        name="start_date"
        label="开始日期"
        rules={[{ required: true, message: '请选择计划开始日期' }]}
        fieldProps={{ style: MODAL_FORM_DATE_PICKER_STYLE }}
      />
      <ProFormDatePicker
        name="due_date"
        label="截止日期"
        rules={[{ required: true, message: '请选择计划截止日期' }]}
        fieldProps={{ style: MODAL_FORM_DATE_PICKER_STYLE }}
      />
      <ProFormTextArea
        name="tags"
        label="标签"
        fieldProps={{
          rows: 2,
          placeholder: '标签的 JSON 数组,如 ["财务","合规"]',
        }}
        rules={[{ validator: validateTags }]}
      />
    </ModalForm>
  );
};

export default ProjectModalForm;
