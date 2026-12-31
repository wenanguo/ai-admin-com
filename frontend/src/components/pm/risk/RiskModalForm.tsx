import {
  ModalForm,
  ProForm,
  ProFormDatePicker,
  ProFormDateTimePicker,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Spin } from 'antd';
import type React from 'react';
import LockedProjectSelect from '@/components/pm/LockedProjectSelect';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_NUMERIC_WIDTH,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { fetchFirstPage } from '@/components/pm/candidateFirstPage';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import { useFormCandidatesReady } from '@/components/pm/useFormCandidatesReady';
import { listProjects } from '@/services/api/pm/project';
import type { RiskCreateParams, RiskOut } from '@/services/api/pm/risk';
import { listUsers } from '@/services/api/system/user';

/** 风险表单的 props */
export type RiskModalProps = {
  open: boolean;
  /** 正在编辑的行(undefined = 新增) */
  record?: RiskOut;
  onOpenChange: (open: boolean) => void;
  /**
   * 提交载荷。
   *
   * 新增与更新的载荷**形状相同**(后端 UpdateSchema 继承 CreateSchema,
   * 必填集一模一样),只是创建方式的值不同 —— 见 toPayload。
   */
  onSubmit: (values: RiskCreateParams) => Promise<boolean>;
  /**
   * **当前项目**（项目详情页的「风险」页签传 —— issue #621）。
   *
   * ⚠️ **判据是「传没传 projectId」，不是 `embedded`**：
   *    `embedded` 管的是布局（不套白卡），`projectId` 管的是「当前是哪个项目」。
   *
   * 传了 ⇒ **新增 / 修改都显示「所属项目」但不可操作**（issue #659：原先是
   * 「不渲染」⇒ 下面的输入框顶上来 ⇒ 行位置不固定）；
   * 不传（菜单页 `/pm/risk`）⇒ 照旧显示（可搜索的下拉）。
   */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（下拉里显示项目名，不是裸 id）⇒ 表单值仍是 `project_id`（id）。
   */
  projectName?: string | null;
};

/**
 * 表单值。
 *
 * **不在表单里**的字段有两个:
 *
 * - `score`:分数是**算出来的**(概率 × 影响),用户填的是概率与影响
 * - `created_via_code`:创建方式不是用户可编辑的(是来源,不是状态)——
 *   新增固定「手动」,编辑原样回传行里的值
 * - `ai_suggestion`:AI 写路径的字段,人工登记的风险不带它
 */
type RiskFormValues = {
  /** 所属项目(必填) */
  project_id: number;
  /** 风险标题(必填) */
  title: string;
  /** 风险描述 */
  description?: string;
  /** 分类(字典 module_pm_risk_category,必填) */
  category_code: string;
  /** 概率 1-5(必填) */
  probability: number;
  /** 影响 1-5(必填) */
  impact: number;
  /** 状态(字典 module_pm_risk_status,必填) */
  status_code: string;
  /** 风险负责人(必填) */
  owner_id: number;
  /** 缓解措施 */
  mitigation_plan?: string;
  /** 应急计划 */
  contingency_plan?: string;
  /** 缓解措施截止日期 */
  due_date?: string;
  /** 升级触发时间 */
  trigger_date?: string;
};

/** 概率与影响的候选项(后端是 1-5;用下拉而不是数字输入,免得填出 7) */
const SCALE_OPTIONS = [1, 2, 3, 4, 5].map((value) => ({
  label: String(value),
  value,
}));

/**
 * 所属项目的远程搜索候选。
 *
 * ⚠️ 这个接口在后端要 module_pm_project:query 权限;
 * 没有时表单里只有这一项填不了,其它不受影响。
 */
/**
 * 所属项目候选的**首屏**（issue #691）——
 *
 * ⭐ 走**模块级缓存** ⇒ 与「候选就绪门」的预加载**共用同一个 Promise**
 * ⇒ 同一类候选**只发一次首屏请求**。
 */
function loadProjectPage(): ReturnType<typeof listProjects> {
  return fetchFirstPage('projects', () =>
    listProjects({ page_no: 1, page_size: 100 }),
  );
}

async function fetchProjectOptions(params: { keyWords?: string }) {
  const keyword = params.keyWords?.trim();
  // ⭐ issue #691：首屏走**模块级缓存** ⇒ 与「候选就绪门」的预加载
  // **共用同一个 Promise** ⇒ **同一类候选只发一次请求**
  const res = keyword
    ? await listProjects({
        page_no: 1,
        page_size: 100,
        name: keyword,
      })
    : await fetchFirstPage('projects', () =>
        listProjects({ page_no: 1, page_size: 100 }),
      );
  return (res?.data?.items ?? []).flatMap((project) =>
    project.id == null
      ? []
      : [
          {
            label: project.name ?? String(project.id),
            value: project.id,
          },
        ],
  );
}

/**
 * 负责人的远程搜索候选。
 *
 * ⚠️ 这个接口在后端要 module_system:user:query 权限;
 * 没有时表单里只有这一项填不了,其它不受影响。
 *
 * `current` 是**行里的负责人**(后端 service 逐行补上的 owner_by 冗余字段):
 * 远程搜索只回一页(100 个用户),负责人不在这页里时,编辑弹窗只能显示一个
 * 裸 id(3)。把它补进候选就显示名字了 —— 提交的值仍然是 id(后端要的是 id)。
 * 有搜索词时不补:补了也不匹配搜索词。
 */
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

async function fetchUserOptions(
  params: { keyWords?: string },
  current?: {
    id?: number | null;
    name?: string | null;
    username?: string | null;
  } | null,
) {
  const keyword = params.keyWords?.trim();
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
  if (keyword || !current || current.id == null) return options;
  if (options.some((option) => option.value === current.id)) return options;
  return [
    {
      label: current.name ?? current.username ?? String(current.id),
      value: current.id,
    },
    ...options,
  ];
}

/**
 * 列表行 → 表单值(只取表单里的字段)。
 *
 * 编辑**直接用列表行填表**,不再发详情请求:后端的列表返回
 * `ModulePmRiskOutSchema`(它继承 CreateSchema),行里已经带着表单要的
 * 每一个字段。再发一次 `/pm_risk/pm_risk/detail/` 只会多要一个 `…:detail` 权限 ——
 * 有 update 没 detail 的角色会打开一个「加载风险详情失败」的废弹窗。
 */
function toFormValues(row: RiskOut | undefined): Partial<RiskFormValues> {
  return {
    project_id: row?.project_id ?? undefined,
    title: row?.title ?? undefined,
    description: row?.description ?? undefined,
    category_code: row?.category_code ?? undefined,
    probability: row?.probability ?? undefined,
    impact: row?.impact ?? undefined,
    status_code: row?.status_code ?? undefined,
    owner_id: row?.owner_id ?? undefined,
    mitigation_plan: row?.mitigation_plan ?? undefined,
    contingency_plan: row?.contingency_plan ?? undefined,
    due_date: row?.due_date ?? undefined,
    trigger_date: row?.trigger_date ?? undefined,
  };
}

/**
 * 表单值 → 后端入参。
 *
 * 库里九个 **NOT NULL** 列一个都不能少(后端 `create_service` 不做兜底,
 * 直接 `CRUD.create(data=data)` ⇒ 少一个就是 INSERT NULL,新增必然 500):
 *
 * `project_id` / `title` / `category_code` / `probability` / `impact` /
 * `score` / `status_code` / `owner_id` / `created_via_code`
 *
 * 两个是**算出来/定死**的,不是用户填的:
 *
 * - `score` = 概率 × 影响(INV-08):后端**只存不算**,由前端算好送进去;
 *   概率与影响是人可改的,所以分数每次提交都跟着重算
 * - `created_via_code`:人登记的风险是「手动」(`manual`;字典里另一项是
 *   `ai_suggested`)。更新时**原样回传行里的值** —— 它不是用户可编辑的,
 *   但后端 UpdateSchema 继承 CreateSchema、这一列是必填,不带就 422
 *
 * 可空的列带 null:更新是**整对象 PUT**,带 null 才是「清空」,
 * 不带则是原样保留库里的值。
 */
function toPayload(
  values: RiskFormValues,
  createdViaCode: string,
): RiskCreateParams {
  return {
    project_id: values.project_id,
    title: values.title,
    description: values.description ?? null,
    category_code: values.category_code,
    probability: values.probability,
    impact: values.impact,
    score: values.probability * values.impact,
    status_code: values.status_code,
    owner_id: values.owner_id,
    mitigation_plan: values.mitigation_plan ?? null,
    contingency_plan: values.contingency_plan ?? null,
    due_date: values.due_date ?? null,
    trigger_date: values.trigger_date ?? null,
    created_via_code: createdViaCode,
  };
}

/**
 * 风险表单。
 *
 * 后端的坑:
 * - 更新是**整对象 PUT**(UpdateSchema 继承 CreateSchema,没有 PATCH),
 *   缺必填字段就 422 ⇒ 编辑时表单必须拿齐全部必填字段
 * - 编辑**直接用列表行填表**:列表返回的 `ModulePmRiskOutSchema` 继承
 *   CreateSchema,行里已经带着表单要的每一个字段 —— 不发详情请求,
 *   于是编辑只要 `…:update` 一个权限(详情接口另要 `…:detail`)
 * - `score` 后端**不算**,由前端按概率 × 影响算好送进去
 * - `created_via_code` 不是用户可编辑的:新增固定「手动」,
 *   编辑原样回传行里的值(AI 建议登记的风险不会被改成「手动」)
 */
const RiskModalForm: React.FC<RiskModalProps> = ({
  open,
  record,
  onOpenChange,
  onSubmit,
  projectId,
  projectName,
}) => {
  // 编辑对象的 id(新增时是 null)
  const editing = record?.id != null;

  /*
    **项目详情页签模式**（issue #621）：传了 projectId ⇒ 「所属项目」**显示但不可操作**
    ⇒ `project_id` 自动用**记录自身的**（编辑）/ 传进来的 projectId（新增）。
    菜单页（不传 projectId）⇒ 下拉框照旧显示、必填校验照旧。
    （issue #659：原先是「**不渲染**」⇒ 下面的输入框顶上来 ⇒ 行位置不固定。）
  */
  const lockProject = projectId != null;
  const fixedProjectId = record?.project_id ?? projectId;

  /**
   * ⭐ **候选就绪门**（issue #691）：候选没到齐 ⇒ **只显示载入态，不渲染字段**
   * ⇒ 打开弹窗不会先闪 `in_progress` / `123` 这类线上码 / id。
   *
   * ⚠️ **锁定「所属项目」时（详情页页签）那个下拉根本不渲染**
   * ⇒ ⇒ 那时**不必**预加载项目候选（省一次请求）。
   */
  const { ready: candidatesReady } = useFormCandidatesReady([
    {
      key: 'dict:module_pm_risk_category',
      load: () => toProSelectRequest('module_pm_risk_category')(),
    },
    {
      key: 'dict:module_pm_risk_status',
      load: () => toProSelectRequest('module_pm_risk_status')(),
    },
    { key: 'users', load: loadUserPage },
    ...(lockProject ? [] : [{ key: 'projects', load: loadProjectPage }]),
  ]);

  /**
   * ⭐ **当前登录用户**（issue #644）——
   * 「新增风险时，负责人默认是**我**」⇒ ⇒ **新增态**的负责人默认当前用户
   * （与项目表单 #593 同款取法：`useModel('@@initialState')`）。
   *
   * ⚠️ **编辑态不覆盖**：已有风险的负责人是**别人**时不能被我打开表单就改掉
   * ⇒ ⇒ 只在**新增**时给默认值。
   */
  const { initialState } = useModel('@@initialState');
  const currentUser = initialState?.currentUser;
  const currentUserId = currentUser?.id;

  return (
    <ModalForm<RiskFormValues>
      title={editing ? '编辑风险' : '新增风险'}
      open={open}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      // 顺带保证每次打开都是一张干净的表单(不会带上一次的残留值)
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
      // 表单值直接来自列表行(编辑)或空(新增)—— 同步就有,不用等详情
      // ⚠️ **项目详情页签模式**（issue #621）：`project_id` 用当前项目（新增）
      //    / 记录自身的 project_id（编辑）—— 下拉框不渲染 ⇒ 它不在表单值里
      //    ⇒ 提交时另外补上（见 onFinish）
      initialValues={{
        ...toFormValues(record),
        project_id: fixedProjectId ?? undefined,
        /*
          ⭐ issue #644：**新增**时给默认值（分类 进度 / 概率 1 / 影响 1 / 状态 已识别
          / 负责人 当前登录用户），编辑态一律用记录里的原值（不被默认值覆盖）。
          ⇒ 五个下拉框**仍然显示**（用户可改），只是预选了默认值。
        */
        category_code:
          record?.category_code ?? (editing ? undefined : 'schedule'),
        probability: record?.probability ?? (editing ? undefined : 1),
        impact: record?.impact ?? (editing ? undefined : 1),
        status_code: record?.status_code ?? (editing ? undefined : 'identified'),
        owner_id: record?.owner_id ?? (editing ? undefined : currentUserId),
      }}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        // 创建方式不是用户可编辑的:新增固定「手动」,编辑原样回传行里的值
        const createdViaCode = editing
          ? (record?.created_via_code ?? 'manual')
          : 'manual';
        /*
          **项目详情页签模式补回 `project_id`**（issue #621）：
          下拉框不渲染 ⇒ 表单里没有这一项 ⇒ 提交时必须补上
          （后端 Create / 整对象 PUT 都必填 `project_id`）。
          菜单页不补 —— 用户在下拉里选的 `project_id` 原样提交。
        */
        const payload = toPayload(values, createdViaCode);
        return onSubmit(
          lockProject && fixedProjectId != null
            ? { ...payload, project_id: fixedProjectId }
            : payload,
        );
      }}
    >
      {/*
        ⭐ **第一行：风险标题在左 · 所属项目在右**（issue #671）——
        两列栅格（`colProps={{ span: 12 }}`）⇒ **先渲染的占左边**
        ⇒ ⇒ 把「所属项目」挪到「风险标题」**后面**即可
        （与里程碑弹窗 #618 的口径一致：名称在左 · 所属项目在右）。
      */}
      {candidatesReady ? (
        <>
      <ProFormText
        name="title"
        label="风险标题"
        rules={[{ required: true, message: '请输入风险标题' }]}
      />
      {/*
        **项目详情页签模式：「所属项目」显示但不可操作**（issue #659）——
        默认就是当前项目 ⇒ **渲染出来**（行位置与菜单页完全一致）· 但**用户动不了**
        （disabled ⇒ 灰底、点不开、搜不了）· 显示的是**当前项目名**。
      */}
      {lockProject ? (
        <LockedProjectSelect
          projectId={fixedProjectId ?? projectId ?? 0}
          projectName={projectName}
        />
      ) : (
        <ProFormSelect
          name="project_id"
          label="所属项目"
          showSearch
          debounceTime={300}
          fieldProps={{ placeholder: '输入项目名搜索' }}
          rules={[{ required: true, message: '请选择所属项目' }]}
          /*
            远程搜索:候选来自 listProjects(候选可能很多,不做侧载)。
            ProFormSelect 默认 showSearch: true,与列级 select 不同
            (列级必须显式开,见工单页处理人列的注释)。
          */
          request={fetchProjectOptions}
        />
      )}
      {/*
        字典下拉。

        ⚠️ 用 `ProFormSelect` + `toProSelectRequest`，**不用 `ProForm.Item`**：
        `ProForm.Item` 不是 `ProFormField`，它不参与栅格 ⇒ 会被压成一条窄缝。
      */}
      <ProFormSelect
        name="category_code"
        label="分类"
        request={toProSelectRequest('module_pm_risk_category')}
        rules={[{ required: true, message: '请选择分类' }]}
      />
      {/* 概率与影响都是 1-5:用下拉,免得填出后端不认的值 */}
      <ProFormSelect
        name="probability"
        label="概率"
        options={SCALE_OPTIONS}
        // 数字只占几个字符 ⇒ 铺满一格反而更难看 ⇒ 限宽（issue #312）
        width={MODAL_FORM_NUMERIC_WIDTH}
        fieldProps={{ placeholder: '选择概率(1-5)' }}
        rules={[{ required: true, message: '请选择概率' }]}
      />
      <ProFormSelect
        name="impact"
        label="影响"
        options={SCALE_OPTIONS}
        width={MODAL_FORM_NUMERIC_WIDTH}
        fieldProps={{ placeholder: '选择影响(1-5)' }}
        rules={[{ required: true, message: '请选择影响' }]}
      />
      <ProFormSelect
        name="status_code"
        label="状态"
        request={toProSelectRequest('module_pm_risk_status')}
        rules={[{ required: true, message: '请选择状态' }]}
      />
      <ProFormSelect
        name="owner_id"
        label="负责人"
        showSearch
        debounceTime={300}
        fieldProps={{ placeholder: '输入姓名搜索' }}
        rules={[{ required: true, message: '请选择负责人' }]}
        // 行里的负责人(owner_by)一并当候选:远程搜索只回一页,
        // 负责人不在那一页里时,编辑框里就只是个裸 id
        // ⭐ issue #644：新增时把**当前登录用户**也当候选 ⇒ 默认值显示的是名字
        //    而不是裸 id（提交的值仍然是 id）
        request={(params) =>
          fetchUserOptions(
            params,
            record?.owner_by ?? (!editing ? currentUser : null),
          )
        }
      />
      <ProFormTextArea
        name="mitigation_plan"
        label="缓解措施"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 2 }}
      />
      <ProFormTextArea
        name="contingency_plan"
        label="应急计划"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 2 }}
      />
      {/* ModalForm 默认 dateFormatter='string',提交的就是 YYYY-MM-DD 字符串 */}
      <ProFormDatePicker
        name="due_date"
        label="缓解截止"
        fieldProps={{ placeholder: '缓解截止日期', style: MODAL_FORM_DATE_PICKER_STYLE }}
      />
      {/* 升级触发时间是 datetime(后端是 DateTime 列) */}
      <ProFormDateTimePicker
        name="trigger_date"
        label="升级触发"
        fieldProps={{ placeholder: '升级触发时间', style: MODAL_FORM_DATE_PICKER_STYLE }}
      />
      {/*
        ⭐ **「风险描述」挪到最后一项**（issue #644）：字段本身
        （ProFormTextArea · label · colProps · rows · placeholder）**一字不改**，
        只是位置变了。
      */}
      <ProFormTextArea
        name="description"
        label="风险描述"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 3, placeholder: '支持 Markdown' }}
      />
        </>
      ) : (
        <Spin tip="正在加载候选项…" />
      )}
    </ModalForm>
  );
};

export default RiskModalForm;
