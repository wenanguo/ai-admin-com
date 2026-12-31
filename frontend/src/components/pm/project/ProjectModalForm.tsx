import {
  ModalForm,
  ProFormDateRangePicker,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Spin } from 'antd';
import type React from 'react';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import {
  normalizeTagList,
  parseTagList,
  serializeTagList,
} from '@/components/pm/tagInput';
import { fetchFirstPage } from '@/components/pm/candidateFirstPage';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import { useFormCandidatesReady } from '@/components/pm/useFormCandidatesReady';
import { listUsers } from '@/services/api/system/user';
import type {
  ProjectCreateParams,
  ProjectOut,
} from '@/services/api/pm/project';
import { getProjectDetail } from '@/services/api/pm/project';
import { getMessage } from '@/utils/appMessage';

export type ProjectModalProps = {
  open: boolean;
  record?: ProjectOut;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: ProjectCreateParams) => Promise<boolean>;
};

/**
 * 表单值。
 *
 * ⚠️ **`tags` 在表单里是 `string[]`**（issue #607）：标签字段是一个
 * **标签输入框**（antd `Select mode="tags"`）⇒ 表单里是一**串 chip**，
 * 不是 JSON 文本 ⇒ 出表单时由 `serializeTagList` 序列化回**后端要的
 * JSON 字符串**（service 层原样透传，一个字都不改）。
 */
type ProjectFormValues = Omit<
  ProjectCreateParams,
  'tags' | 'start_date' | 'due_date'
> & {
  /** 标签(表单里是 chip 数组 ⇒ 提交时序列化成 JSON 字符串) */
  tags?: string[];
  /**
   * 计划起止（issue #626）：**一个**范围选择器 ⇒ 表单里只有这一个字段，
   * 提交时在 `toPayload` 里**拆回**后端的 `start_date` / `due_date`。
   */
  date_range?: (string | null | undefined)[];
};

/**
 * 计划开始 / 截止日期 ⇒ 范围选择器的值（照抄任务表单 issue #327 的
 * `toDateRange`，#622 里程碑同款）。
 *
 * - 两个都有 ⇒ `[开始, 截止]`
 * - 只有一个有 ⇒ **半截** `[开始]`（不许凭空补出另一个日期）
 * - 都没有 ⇒ `undefined`（表单里就是空的）
 */
function toDateRange(
  start?: string | null,
  due?: string | null,
): (string | undefined)[] | undefined {
  if (!start && !due) return undefined;
  return [start ?? undefined, due ?? undefined];
}

/**
 * 表单值 → 后端入参。
 *
 * - **标签数组 ⇒ JSON 字符串**（issue #607）
 * - **范围 `date_range` ⇒ 拆回 `start_date` / `due_date`**（issue #626）
 *   ⇒ 请求体形状与改动前完全一致（`date_range` 不许漏进提交体）
 *
 * ⚠️ **空值口径**（issue #607）：没有标签 ⇒ `tags: null`
 *   （⛔ 不是 `"[]"`、不是 `""`）⇒ 后端语义与改动前一致。
 */
function toPayload(values: ProjectFormValues): ProjectCreateParams {
  const { date_range, tags, ...rest } = values;
  return {
    ...rest,
    // ⚠️ **后端契约一个字都不改**：表单里是一个范围，这里**拆成两个字段**
    //    （`YYYY-MM-DD` 字符串，与原来的两个单日期框完全一致）
    //    必填规则（请选择计划起止日期）保证两者都有
    start_date: date_range?.[0] ?? '',
    due_date: date_range?.[1] ?? '',
    tags: serializeTagList(tags),
  };
}

/**
 * 负责人候选的**首屏**（issue #691）——
 *
 * ⭐ 走**模块级缓存** ⇒ 与「候选就绪门」的预加载**共用同一个 Promise**
 * ⇒ 同一类候选**只发一次首屏请求**（远程搜索仍照旧打网络）。
 */
function loadUserPage(): ReturnType<typeof listUsers> {
  return fetchFirstPage('users', () =>
    listUsers({ page_no: 1, page_size: 100 }),
  );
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
   * ⭐ **候选就绪门**（issue #691）：候选没到齐 ⇒ **只显示载入态，不渲染字段**
   * ⇒ 打开弹窗不会先闪 `planning` / `123` 这类线上码 / id。
   */
  const { ready: candidatesReady } = useFormCandidatesReady([
    {
      key: 'dict:module_pm_project_status',
      load: () => toProSelectRequest('module_pm_project_status')(),
    },
    {
      key: 'dict:module_pm_priority',
      load: () => toProSelectRequest('module_pm_priority')(),
    },
    {
      key: 'dict:module_pm_visibility',
      load: () => toProSelectRequest('module_pm_visibility')(),
    },
    { key: 'users', load: loadUserPage },
  ]);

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
    <ModalForm<ProjectFormValues>
      title={record?.id ? '编辑项目' : '新增项目'}
      open={open}
      initialValues={{
        code: record?.code ?? undefined,
        name: record?.name ?? undefined,
        description: record?.description ?? undefined,
        // ⭐ issue #593：新增时负责人**默认当前登录用户**（可改）
        owner_id: record?.owner_id ?? (editing ? undefined : currentUserId),
        /*
          ⭐ issue #626：**新增**时给默认码（状态 规划中 / 优先级 低 / 可见性 公开），
          编辑态一律用记录里的原值（不被默认值覆盖）。
        */
        status_code: record?.status_code ?? (editing ? undefined : 'planning'),
        priority_code: record?.priority_code ?? (editing ? undefined : 'P3'),
        visibility_code: record?.visibility_code ?? (editing ? undefined : 'public'),
        // 计划起止：编辑回填把两个日期合成范围（issue #626）
        date_range: toDateRange(record?.start_date, record?.due_date),
        // ⚠️ issue #607：后端存的是 JSON 字符串 ⇒ 表单里要的是**数组**
        //   （坏 JSON / 空串 ⇒ 容错成空数组，弹窗照样能打开）
        tags: parseTagList(record?.tags),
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
          return onSubmit(toPayload({ ...values, status_code: currentStatus }));
        }
        // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
        return onSubmit(toPayload(values));
      }}
    >
      {candidatesReady ? (
        <>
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
          // ⭐ issue #691：首屏走**模块级缓存** ⇒ 与「候选就绪门」的预加载
          // **共用同一个 Promise** ⇒ **同一类候选只发一次请求**
          const res = keyword
            ? await listUsers({
                page_no: 1,
                page_size: 100,
                name: keyword,
              })
            : await fetchFirstPage('users', () =>
                listUsers({ page_no: 1, page_size: 100 }),
              );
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
      {/*
        计划起止：**一个**范围选择器（issue #626，照抄任务表单 issue #327 / 里程碑 #622）。
        ⚠️ 表单里只有**一个**字段（`date_range`）⇒ 提交时在 `toPayload` 里
        **拆成**后端的 `start_date` / `due_date` 两个字段
        ⇒ 后端契约一个字都不改（`services/api/pm/project.ts` 零改动）。
        ⚠️ ModalForm 默认 `dateFormatter='string'` ⇒ 提交的是 `YYYY-MM-DD` 字符串。
        ⚠️ 必填校验保留（原来两个日期框都必填）⇒ 合成范围必填；
        文案从「请选择计划开始/截止日期」合成一句「请选择计划起止日期」（issue #626）。
      */}
      <ProFormDateRangePicker
        name="date_range"
        label="计划起止"
        rules={[{ required: true, message: '请选择计划起止日期' }]}
        fieldProps={{
          placeholder: ['开始日期', '截止日期'],
          style: MODAL_FORM_DATE_PICKER_STYLE,
        }}
      />
      {/*
        标签：**标签输入框**（issue #607）—— antd `Select mode="tags"`。

        - 输入文字按**回车** ⇒ 造一个 chip；点 chip 上的 `x` ⇒ 删掉；
        - 表单里的值是**数组**（`string[]`）⇒ 提交时由 `toPayload` 序列化成
          后端要的 **JSON 字符串**（service 层原样透传）；
        - ⛔ 不再有「JSON 语法校验」⇒ 用户不用手写 JSON 了
          （旧的 `validateTags` 校验器已删除，见 `components/pm/tagInput.ts`）；
        - ⭐ **trim + 去重**：antd 的 `Select mode="tags"` 把**输入框里的原始
          文字**直接变成 chip（不 trim、不去重）⇒ 这里用 antd `Form.Item` 的
          `getValueFromEvent` 在**值进表单store之前**规范化一遍
          （每项 trim 后非空才算数 · 重复的只留一个）。
          ⚠️ **表单的值管理仍然归 ProForm 管** ⇒ 不是自己写受控 state 顶掉它；
        - ⚠️ **不开下拉**（issue #607 的「上下文」里点名了这个做法）：
          下拉里会把**已有的标签**列成候选项 ⇒ 回车会变成「取消选中」
          （重复输入同一个标签 ⇒ 标签被删掉，而不是「只留一个」）；
          不开下拉 ⇒ 回车走 rc-select 的 **submit** 路径
          ⇒ **自动 trim + 自动去重**（与验收标准一致）；
          顺便没有下拉面板挡着「确定」按钮。
      */}
      <ProFormSelect<string>
        name="tags"
        label="标签"
        fieldProps={{
          mode: 'tags',
          placeholder: '输入标签后按回车添加',
          open: false,
        }}
        getValueFromEvent={(value: string[]) => normalizeTagList(value)}
      />
        </>
      ) : (
        <Spin tip="正在加载候选项…" />
      )}
    </ModalForm>
  );
};

export default ProjectModalForm;
