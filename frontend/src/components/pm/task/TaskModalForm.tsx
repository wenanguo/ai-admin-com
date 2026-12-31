import {
  ModalForm,
  ProForm,
  ProFormDateRangePicker,
  ProFormDependency,
  ProFormDigit,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useModel } from '@umijs/max';
import { Alert, Form, Spin } from 'antd';
import type React from 'react';
import { useEffect } from 'react';
import { DictSelect } from '@/components/pm/DictSelect';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_NUMERIC_WIDTH,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { fetchFirstPage } from '@/components/pm/candidateFirstPage';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import { useFormCandidatesReady } from '@/components/pm/useFormCandidatesReady';
import type { ProjectOption } from '@/components/pm/useProjectNames';
import {
  normalizeTagList,
  parseTagList,
  serializeTagList,
} from '@/components/pm/tagInput';
import { listMilestones } from '@/services/api/pm/milestone';
import type {
  TaskCreateParams,
  TaskOut,
  TaskUpdateParams,
} from '@/services/api/pm/task';
import { listTasks } from '@/services/api/pm/task';
import { listUsers } from '@/services/api/system/user';
import LockedProjectSelect from '@/components/pm/LockedProjectSelect';

export type TaskModalProps = {
  open: boolean;
  record?: TaskOut;
  onOpenChange: (open: boolean) => void;
  /**
   * 提交载荷。
   *
   * 新增与更新的载荷**形状不同**(见 TaskCreateParams / TaskUpdateParams),
   * 所以这里是并集:表单自己知道是新增还是编辑。
   */
  onSubmit: (values: TaskCreateParams | TaskUpdateParams) => Promise<boolean>;
  /** 侧载的项目选项(列表页已拉过,表单不再发请求) */
  projectOptions: ProjectOption[];
  /** 侧载是否还在途(在途时下拉是空的,先转圈别让人干瞪眼) */
  optionsLoading: boolean;
  /**
   * **当前项目**(issue #365:新增时「所属项目」默认填它)。
   *
   * ⚠️ **不传 = 独立任务页(`/pm/task`)⇒ 不预填**:
   *    独立页看的是**全部项目**,没有「当前项目」这回事
   *    ⇒ 一刀切预填会把任务挂到某个项目上(用户的本意是「还没定」)。
   *
   * ⭐ **issue #621**：传了它 ⇒ **项目详情页的「任务」页签视角** ⇒
   *    **新增 / 修改都不渲染「所属项目」下拉框**(默认就是当前项目)；
   *    不传（菜单页 `/pm/task`）⇒ 下拉框照旧显示。
   *    —— 判据是「传没传 projectId」，不是 `embedded`（`embedded` 管的是布局）。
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
 * 只包含表单里有的字段。**不在表单里**的字段有:
 *
 * - `actual_start_date` / `actual_end_date`:后端自己维护(实际起止)
 * - `reporter_id` / `sort_order` / `created_via_code`:这三列**不是用户可编辑的**
 *   (报告人是创建人、排序是看板顺序、创建方式是来源),新增时由 payload 构造器
 *   按固定规则补齐,更新时一个都不带
 * - `reviewers`:**评审人字段已从弹窗里移除**(issue #365:人 2026-12-14 说
 *   「评审人不要显示这个字段」)⇒ 表单里**没有**这一项
 *   ⇒ 编辑保存时**原值照旧带回去**(见 `toBasePayload`),不被清空
 *
 * 提交时表单外的字段一个都不带 ⇒ 后端 `model_dump(exclude_unset=True)`
 * 原样保留库里的值,不会被「整对象 PUT」抹掉。
 */
type TaskFormValues = {
  /** 所属项目(必填) */
  project_id: number;
  /** 所属里程碑 */
  milestone_id?: number;
  /** 父任务 */
  parent_id?: number;
  /** 任务标题(必填) */
  title: string;
  /** 任务描述(Markdown) */
  description?: string;
  /** 类型(字典 module_pm_task_type) */
  type_code: string;
  /** 状态(字典 module_pm_task_status) */
  status_code: string;
  /** 优先级(字典 module_pm_priority) */
  priority_code: string;
  /**
   * 预估工时(后端是 Decimal,提交数字)。
   *
   * - **新增态**:自动算(计划起止推出来的),**只读**(issue #365)
   * - **编辑态**:**保留行里的原值**(不按日期重算),**可手改**(issue #376)
   */
  estimate_hours?: number;
  /** 实际工时(后端是 Decimal,提交数字) */
  actual_hours?: number;
  /** 负责人 */
  assignee_id?: number;
  /**
   * 标签(表单里是 **chip 数组** ⇒ 提交时序列化成 JSON 字符串)。
   *
   * ⚠️ issue #607：标签字段改成了**标签输入框**（antd `Select mode="tags"`）
   * ⇒ 表单里的值不再是 JSON 文本，而是 `string[]` ⇒ 出表单时序列化
   * （`serializeTagList`，空 ⇒ `null`）。
   */
  labels?: string[];
  /**
   * 计划起止日期(表单里是**一个**范围选择器,issue #327)。
   *
   * 形态:`[开始, 截止]`(两个 `YYYY-MM-DD` 字符串)。
   * 只有开始日期时是**半截**`[开始]`(后端允许只有一个日期)。
   * ⚠️ **这个字段只活在表单里** ⇒ 提交时拆成后端的 `start_date` / `due_date`
   *   两个字段(见 `toBasePayload`)⇒ 后端契约一个字都不改。
   */
  date_range?: (string | null | undefined)[];
  /** 阻塞原因 */
  blocked_reason?: string;
};

/**
 * 用户远程搜索的候选(负责人用)。
 *
 * ⚠️ 这个接口在后端要 module_system:user:query 权限;
 * 没有时表单里只有这一项填不了,其它不受影响。
 *
 * `current` 是**行里的负责人**(后端随行返回的 assignee_by 冗余字段):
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

/**
 * 所属里程碑 / 父任务候选的**首屏**（issue #691）——
 *
 * ⭐ 走**模块级缓存**（键里带项目 id ⇒ 不同项目的候选不串）⇒ 与「候选就绪门」
 * 的预加载**共用同一个 Promise** ⇒ **只发一次请求**。
 */
function loadMilestonePage(
  projectId: number,
): ReturnType<typeof listMilestones> {
  return fetchFirstPage(`milestones:${projectId}`, () =>
    listMilestones({
      page_no: 1,
      page_size: 100,
      project_id: projectId,
    }),
  );
}

function loadTaskPage(projectId: number): ReturnType<typeof listTasks> {
  return fetchFirstPage(`tasks:${projectId}`, () =>
    listTasks({
      page_no: 1,
      page_size: 100,
      project_id: projectId,
    }),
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
 * 行里的两个日期 → 表单里的**一个**范围数组(issue #327)。
 *
 * - 两个都有 ⇒ `[开始, 截止]`
 * - 只有一个有 ⇒ **半截**`[开始]`(后端允许只有一个日期;范围选择器只回填一半)
 * - 都没有 ⇒ `undefined`(表单里就是空的)
 *
 * ⚠️ 半截数组**不许**被补成 `[开始, 开始]`——那会凭空造出一个截止日期。
 */
function toDateRange(
  start?: string | null,
  due?: string | null,
): (string | undefined)[] | undefined {
  if (!start && !due) return undefined;
  return [start ?? undefined, due ?? undefined];
}

/* -------------------------------------------------------------------------- */
/* 默认值与自动计算(issue #365)                                                */
/* -------------------------------------------------------------------------- */

/**
 * 新增时的默认值 —— **字典项一律用线上码**(后端不认中文)。
 *
 * ⚠️ 这三个码是**后端种子数据里的真实值**:
 * 类型 `feature`(功能) · 状态 `todo`(待办) · 优先级 `P3`(低)。
 */
const DEFAULT_TYPE_CODE = 'feature';
const DEFAULT_STATUS_CODE = 'todo';
const DEFAULT_PRIORITY_CODE = 'P3';

/** 一天算几个小时的工时(人 2026-12-14:「每天算 8 个小时」)。 */
const HOURS_PER_DAY = 8;

/**
 * 表单里的日期值 → `YYYY-MM-DD`。
 *
 * ⚠️ **表单里存的是 dayjs 对象**(`dateFormatter='string'` 只影响**提交**的载荷)
 * ⇒ 直接 `format('YYYY-MM-DD')`,**不转 Date** ⇒ 不踩时区(转 Date 会差一天)。
 */
function toYmd(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 10) : undefined;
  }
  if (value && typeof (value as { format?: unknown }).format === 'function') {
    return (value as { format: (pattern: string) => string }).format(
      'YYYY-MM-DD',
    );
  }
  return undefined;
}

/** `YYYY-MM-DD` → 天数序号(**按 UTC 算** ⇒ 不踩时区)。 */
function ymdToDayNumber(value: string): number | undefined {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!matched) return undefined;
  const [, year, month, day] = matched;
  const stamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(stamp) ? undefined : Math.floor(stamp / 86_400_000);
}

/**
 * 计划起止 → 预估工时(**含首尾**,人 2026-12-14 拍板:`(截止 - 开始 + 1) × 8`)。
 *
 * - 例:8/1 → 8/10 ⇒ **10 天 = 80 小时**
 * - **只填了一个日期 ⇒ 不算**(留空)—— 拍板点 ②
 * - 截止早于开始 ⇒ 不算(负天数没有意义)
 */
export function calcEstimateHours(
  dateRange?: (unknown | null)[] | null,
): number | undefined {
  const start = toYmd(dateRange?.[0]);
  const due = toYmd(dateRange?.[1]);
  if (!start || !due) return undefined;
  const startDay = ymdToDayNumber(start);
  const dueDay = ymdToDayNumber(due);
  if (startDay === undefined || dueDay === undefined) return undefined;
  const days = dueDay - startDay + 1;
  if (days <= 0) return undefined;
  return days * HOURS_PER_DAY;
}

/**
 * 新增时的默认值(issue #365)。
 *
 * - 所属项目 = **当前项目**(独立任务页没有「当前项目」⇒ 不预填)
 * - 类型 = 功能(`feature`) · 状态 = 待办(`todo`) · 优先级 = 低(`P3`)
 * - 负责人 = **当前登录用户**
 *
 * ⚠️ **编辑态不用它** —— 编辑一律用列表行里的值(见 `toFormValues`)。
 */
function defaultFormValues(params: {
  projectId?: number;
  currentUserId?: number | null;
}): Partial<TaskFormValues> {
  return {
    project_id: params.projectId,
    type_code: DEFAULT_TYPE_CODE,
    status_code: DEFAULT_STATUS_CODE,
    priority_code: DEFAULT_PRIORITY_CODE,
    assignee_id: params.currentUserId ?? undefined,
  };
}

/**
 * 列表行 → 表单值(只取表单里的字段)。
 *
 * 编辑**直接用列表行填表**,不再发详情请求:后端的列表返回
 * `ModulePmTaskOutSchema`(它继承 CreateSchema),行里已经带着表单要的
 * 每一个字段。再发一次 `/pm_project/pm_task/detail/` 只会多要一个 `…:detail` 权限 ——
 * 有 update 没 detail 的角色会打开一个「加载任务详情失败」的废弹窗。
 *
 * ⚠️ **不含 `reviewers`**:评审人字段已从弹窗里移除(issue #365)
 * ⇒ 原值由载荷构造器直接带回去(见 `toBasePayload`)。
 */
function toFormValues(row: TaskOut | undefined): Partial<TaskFormValues> {
  return {
    project_id: row?.project_id ?? undefined,
    milestone_id: row?.milestone_id ?? undefined,
    parent_id: row?.parent_id ?? undefined,
    title: row?.title ?? undefined,
    description: row?.description ?? undefined,
    type_code: row?.type_code ?? undefined,
    status_code: row?.status_code ?? undefined,
    priority_code: row?.priority_code ?? undefined,
    estimate_hours: row?.estimate_hours ?? undefined,
    actual_hours: row?.actual_hours ?? undefined,
    assignee_id: row?.assignee_id ?? undefined,
    // ⚠️ issue #607：后端存的是 JSON 字符串 ⇒ 表单里要的是**数组**
    //   （坏 JSON / 空串 ⇒ 容错成空数组，弹窗照样能打开）
    labels: parseTagList(row?.labels),
    // ⚠️ 两个日期合成**一个**范围(issue #327):表单里只有一个范围选择器
    date_range: toDateRange(row?.start_date, row?.due_date),
    blocked_reason: row?.blocked_reason ?? undefined,
  };
}

/**
 * 表单值 → 后端入参(**不含**创建时才补的三列)。
 *
 * 必填字段(project_id / title / type_code / status_code / priority_code)
 * 一个都不能少 —— 后端缺任何一个都 422。
 * 没在表单里的字段(actual_start_date / actual_end_date / reporter_id /
 * sort_order / created_via_code)不提交,后端 `exclude_unset=True` ⇒ 原样保留。
 *
 * @param reviewers **评审人原值**(issue #365:弹窗里没有这个字段了,
 *   但编辑保存时**不能把它清空** ⇒ 由调用方把行里的原值带回来)
 */
function toBasePayload(
  values: TaskFormValues,
  reviewers?: string | null,
): TaskUpdateParams {
  return {
    project_id: values.project_id,
    title: values.title,
    type_code: values.type_code,
    status_code: values.status_code,
    priority_code: values.priority_code,
    milestone_id: values.milestone_id ?? null,
    parent_id: values.parent_id ?? null,
    description: values.description ?? null,
    estimate_hours: values.estimate_hours ?? null,
    actual_hours: values.actual_hours ?? null,
    assignee_id: values.assignee_id ?? null,
    // ⚠️ 弹窗里**没有**评审人字段(issue #365)⇒ 这里带的是**行里的原值**
    //   (新增时没有原值 ⇒ null)
    reviewers: reviewers ?? null,
    // ⚠️ issue #607：标签在表单里是**数组** ⇒ 这里序列化回后端要的
    //   **JSON 字符串**（空 ⇒ `null`，⛔ 不是 `"[]"`、不是 `""`）
    labels: serializeTagList(values.labels),
    // ⚠️ **后端契约一个字都不改**:表单里是一个范围,这里**拆成两个字段**
    //   (`date_range` 是纯前端字段,后端不认识它)
    // - 清空 ⇒ 两个都是 `null`(不是 undefined、不是旧值)
    // - 只有开始日期 ⇒ `start_date` 有值、`due_date` 是 `null`
    start_date: values.date_range?.[0] ?? null,
    due_date: values.date_range?.[1] ?? null,
    blocked_reason: values.blocked_reason ?? null,
  };
}

/**
 * 新增载荷:补上后端 **NOT NULL** 的三列。
 *
 * 这三列在库里都是 NOT NULL(`module_pm_task`),而后端 `create_service`
 * **不做任何兜底**(直接 `CRUD.create(data=data)`)⇒ 不带就是 INSERT NULL,
 * 新增必然 500。所以新增时必须由前端按固定规则补齐:
 *
 * - `reporter_id`:创建人 = 当前登录用户(拿不到就别提交,见组件里的处理)
 * - `sort_order`:看板排序,新建的任务一律 0
 * - `created_via_code`:创建方式 = 字典 `module_pm_task_created_via` 里的
 *   「手动」(`manual`)—— 字典里没有 'web' 这一项
 */
function toCreatePayload(
  values: TaskFormValues,
  reporterId: number,
): TaskCreateParams {
  return {
    ...toBasePayload(values),
    reporter_id: reporterId,
    sort_order: 0,
    created_via_code: 'manual',
  };
}

/** 整行字段（标题/描述这类长文本）：占满一行。 */
const FULL_WIDTH = { span: 24 } as const;

/**
 * **一行三列**的字段（类型 / 状态 / 优先级，issue #327）。
 *
 * 24 栅格 ⇒ 8 + 8 + 8 正好放满一行 ⇒ 三个字段并排、等宽。
 */
const THIRD_WIDTH = { span: 8 } as const;

/**
 * **预估工时的自动回填**（issue #365 · issue #376）。
 *
 * 人 2026-12-14：「预估工时不用手工填写，是根据开始日期减去截止日期自动计算，
 * 每天算8个小时」⇒ 公式 `(截止 - 开始 + 1) × 8`（**含首尾**，拍板点 ①）。
 *
 * ⚠️ **必须放在 `ModalForm` 的 children 里** —— 只有在表单上下文里，
 *    `Form.useWatch` / `Form.useFormInstance` 才拿得到那张表
 *    （写在 `TaskModalForm` 自己身上 ⇒ 拿不到上下文 ⇒ 报错）。
 *
 * ⚠️ **只填了一个日期 ⇒ 不算**（留空）—— 拍板点 ②。
 *
 * ⚠️ **编辑态不自动覆盖**（issue #376 · 人 2026-12-16 拍板）：
 *    - **新增态** ⇒ 照旧自动算（值由计划起止推出来，字段只读）
 *    - **编辑态** ⇒ **保留行里的原值**（人手工填过的历史工时不许被覆盖）
 *      ⇒ 改了计划起止日期也**不重算**（编辑时保留原值是拍板口径）
 *
 * ⭐ **算法一个字不许动**（`calcEstimateHours` 仍是 `(截止 - 开始 + 1) × 8`）。
 */
function AutoEstimateHours({ editing }: { editing: boolean }): null {
  // ⚠️ 表单里存的是 **dayjs 对象**（`dateFormatter='string'` 只影响**提交**的载荷）
  const dateRange = Form.useWatch('date_range') as unknown[] | undefined;
  const form = Form.useFormInstance();
  const estimate = calcEstimateHours(dateRange);

  useEffect(() => {
    // ⚠️ **编辑态不自动覆盖**（issue #376）⇒ 保留行里的原值
    //    （编辑时也重算 ⇒ 人手工填过的历史工时会被覆盖 ⇒ 拍板不许这样）
    if (editing) return;
    // 算不出（只填了一个日期 / 清空 / 截止早于开始）⇒ **留空**
    form.setFieldsValue({ estimate_hours: estimate });
  }, [estimate, form, editing]);

  return null;
}

/**
 * 任务表单。
 *
 * 后端的坑:
 * - 更新是**整对象 PUT**(UpdateSchema 继承 CreateSchema,没有 PATCH),
 *   缺必填字段就 422 ⇒ 编辑时表单必须拿齐全部必填字段
 * - 编辑**直接用列表行填表**:列表返回的 `ModulePmTaskOutSchema` 继承
 *   CreateSchema,行里已经带着表单要的每一个字段 —— 不发详情请求,
 *   于是编辑只要 `…:update` 一个权限(详情接口另要 `…:detail`)
 * - `reviewers` 是逗号分隔的 id 字符串、`labels` 是 JSON 数组字符串 ——
 *   后端存的就是字符串,表单原样提交(不是数组)
 *   ⚠️ **issue #607**:标签字段改成了**标签输入框**(antd `Select mode="tags"`)
 *   ⇒ 表单里是**数组** ⇒ 进表单时解析(`parseTagList`)、出表单时序列化
 *   (`serializeTagList`)⇒ **请求体的形状与改动前完全一致**
 * - `estimate_hours` / `actual_hours` 是数字(后端是 Decimal)
 * - `reporter_id` / `sort_order` / `created_via_code` 不在表单里:
 *   新增时按固定规则补齐,更新时一个都不带
 *
 * ## 布局：两列
 *
 * 字段有十多个，一列排下来要滚很久 ⇒ 用 `ProForm` 自带的栅格
 * （`grid` + `rowProps` + `colProps`）排成**两列**，标题/描述这类长字段占整行。
 * 标签在**左边**（`labelCol`/`wrapperCol`），和原型一致。
 *
 * ## 布局：label 右对齐 + 控件铺满（issue #312）
 *
 * 以前是 `labelCol={{span:5}}` + `wrapperCol={{span:19}}` + `labelAlign="start"`
 * ⇒ label 左对齐、控件右边永远空一截 ⇒ 看着参差。
 * ⇒ 现在统一成 `ModalFormLayout` 里的那套（label 固定 96px 右对齐、
 * 控件吃满剩下的宽度），**四个业务弹窗一模一样**。
 *
 * ## 布局：类型/状态/优先级一行三列 + 计划起止一个范围框（issue #327）
 *
 * - 人 2026-12-10：「类型，任务，优先级三个放到一行里面的三个列」
 *   ⇒ 这三个字段 `colProps={{ span: 8 }}`（8+8+8 = 24 栅格 = 整行）
 *   ⇒ **其余字段仍是两列**（`colProps={{ span: 12 }}` 的默认值，一个都没改）
 * - 「开始日期和截止日期使用一个输入口选择时间范围」
 *   ⇒ 两个 `ProFormDatePicker` 换成一个 `ProFormDateRangePicker`
 *   ⇒ 表单里只有**一个**字段 `date_range` ⇒ 提交时拆成后端那两个字段
 */
const TaskModalForm: React.FC<TaskModalProps> = ({
  open,
  record,
  onOpenChange,
  onSubmit,
  projectOptions,
  optionsLoading,
  projectId,
  projectName,
}) => {
  // 编辑对象的 id(新增时是 null)
  const taskId = record?.id ?? null;
  const editing = taskId != null;

  /*
    **项目详情页签模式**（issue #621）：传了 `projectId` ⇒ 「所属项目」**显示但不可操作**
    ⇒ `project_id` 自动用**记录自身的**（编辑）/ 传进来的 projectId（新增）。
    菜单页（不传 `projectId`）⇒ 下拉框照旧显示、必填校验照旧。
    （issue #659：原先是「**不渲染**」⇒ 下面的输入框顶上来 ⇒ 行位置不固定。）

    ⚠️ **判据是「传没传 projectId」**（与 #618 里程碑同款口径）：
      `embedded` 管的是布局（不套白卡），`projectId` 管的是「当前是哪个项目」。
  */
  const lockProject = projectId != null;
  /** 被锁定的项目 id（编辑优先用记录自身的 ⇒ 它才是事实）。 */
  const fixedProjectId = record?.project_id ?? projectId;

  // 当前登录用户:新增任务的创建人(reporter_id)是后端的 NOT NULL 列,
  // 只能由前端带 —— 拿不到就不能提交(宁可报错也不发一个 null 上去)
  // ⚠️ useModel('@@initialState') 拿到的是**模型**(initialState / loading / …),
  // 真正的初始状态在它的 initialState 上(与 plugin-access 的读法一致)
  const { initialState } = useModel('@@initialState');
  const currentUser = initialState?.currentUser;
  const currentUserId = currentUser?.id ?? null;

  // 侧载还在途时,项目/里程碑的下拉是空的 —— 先转圈别让人干瞪眼
  // 新增必须有当前登录用户(编辑不带 reporter_id,不受影响)
  const reporterMissing = !editing && currentUserId == null;

  /**
   * ⭐ **候选就绪门**（issue #691）：候选没到齐 ⇒ **只显示载入态，不渲染字段**
   * ⇒ 打开弹窗不会先闪 `in_progress` / `123` 这类线上码 / id。
   *
   * ⚠️ 里程碑 / 父任务候选**依赖所选项目** ⇒ 只有**项目已知**时
   * （详情页页签的当前项目，或编辑态记录里的项目）才预加载；
   * 菜单页里项目是空的 ⇒ 那两个字段本来就没有值 ⇒ **不会闪**。
   */
  const candidatesProjectId = projectId ?? record?.project_id ?? null;
  const { ready: candidatesReady } = useFormCandidatesReady([
    {
      key: 'dict:module_pm_task_type',
      load: () => toProSelectRequest('module_pm_task_type')(),
    },
    {
      key: 'dict:module_pm_task_status',
      load: () => toProSelectRequest('module_pm_task_status')(),
    },
    {
      key: 'dict:module_pm_priority',
      load: () => toProSelectRequest('module_pm_priority')(),
    },
    { key: 'users', load: loadUserPage },
    ...(candidatesProjectId
      ? [
          {
            key: `milestones:${candidatesProjectId}`,
            load: () => loadMilestonePage(candidatesProjectId),
          },
          {
            key: `tasks:${candidatesProjectId}`,
            load: () => loadTaskPage(candidatesProjectId),
          },
        ]
      : []),
  ]);

  const formReady = !optionsLoading && !reporterMissing && candidatesReady;

  /*
    表单的初始值(issue #365):

    - **编辑** ⇒ 列表行里的值(`toFormValues`)⇒ 默认值**不许**盖掉行内值;
    - **新增** ⇒ 默认值(当前项目 / 功能 / 待办 / 低 / 当前登录用户)
      ⇒ 独立任务页**没有**「当前项目」⇒ `projectId` 不传 ⇒ 所属项目**不预填**。
  */
  const initialValues = editing
    ? toFormValues(record)
    : defaultFormValues({ projectId, currentUserId });

  return (
    <ModalForm<TaskFormValues>
      title={editing ? '编辑任务' : '新增任务'}
      open={open}
      // 两列布局 ⇒ 弹窗要宽一点,否则每列挤得没法看
      width={920}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      // 顺带保证每次打开都是一张干净的表单(不会带上一次的残留值)
      modalProps={{
        destroyOnHidden: true,
        okButtonProps: { disabled: !formReady },
      }}
      // 两列栅格：默认每格半宽,单个字段可以用 `colProps` 改成整行
      grid
      rowProps={{ gutter: 16 }}
      colProps={{ span: 12 }}
      // 标签在**左边**（原型就是左标签）：ProForm v3 默认是竖排，要显式改
      layout="horizontal"
      // label 固定 96px + 右对齐、控件吃满剩下的宽度（issue #312）
      // ⇒ 参数在 `ModalFormLayout` 里**只写一遍**，四个弹窗共用
      // ⇒ 「四个弹窗一致」是结构保证，不是靠自觉
      labelCol={MODAL_FORM_LABEL_COL}
      wrapperCol={MODAL_FORM_WRAPPER_COL}
      // 表单值直接来自列表行(编辑)或默认值(新增)—— 同步就有,不用等详情
      initialValues={initialValues}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        /*
          **项目详情页签模式补回 `project_id`**（issue #621）：
          下拉框不渲染 ⇒ 表单里没有这一项 ⇒ 提交时必须补上
          （后端 Create / 整对象 PUT 都必填 `project_id`）。
          菜单页不补 —— 用户在下拉里选的 `project_id` 原样提交。
        */
        const withProject = (payload: TaskCreateParams | TaskUpdateParams) =>
          lockProject && fixedProjectId != null
            ? { ...payload, project_id: fixedProjectId }
            : payload;
        // 新增要带上后端 NOT NULL 的三列;更新一个都不带
        // (后端 `exclude_unset=True` ⇒ 库里的值原样保留)
        if (!editing) {
          // 拿不到当前登录用户就别提交(弹窗里已经给了错误提示)
          if (currentUserId == null) return false;
          // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
          return onSubmit(withProject(toCreatePayload(values, currentUserId)));
        }
        // ⚠️ 评审人字段已从弹窗里移除(issue #365)⇒ 这里把**行里的原值**带回去
        //   (不带就是 null ⇒ 编辑保存一次就把库里的评审人清空了)
        return onSubmit(
          withProject(toBasePayload(values, record?.reviewers ?? null)),
        );
      }}
    >
      {formReady ? (
        <>
          {/* 标题占整行 */}
          <ProFormText
            name="title"
            label="任务标题"
            colProps={FULL_WIDTH}
            rules={[{ required: true, message: '请输入任务标题' }]}
          />
          {/*
            **项目详情页签模式：「所属项目」显示但不可操作**（issue #659）——
            默认就是当前项目 ⇒ **渲染出来**（行位置与菜单页完全一致）· 但**用户动不了**
            （disabled ⇒ 灰底、点不开、搜不了）· 显示的是**当前项目名**。

            ⚠️ 表单里这一项的值**仍是 `project_id`**（那个 id）⇒ 提交形状不变；
            onFinish 里那层「补 project_id」的兜底也保留（见上）。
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
              fieldProps={{
                optionFilterProp: 'label',
                placeholder: '选择所属项目',
              }}
              // 候选来自侧载的项目列表(页面已经拉过,不再单独发请求)
              options={projectOptions}
              rules={[{ required: true, message: '请选择所属项目' }]}
            />
          )}
          {/*
            里程碑与父任务都跟着所选项目走(INV-02:不能跨项目)。

            里程碑的候选是**按所选项目单独拉**的(不是全局侧载的那 100 条):
            侧载只覆盖最新的 100 个里程碑,跨项目一多就漏 —— 按项目拉才能只取
            所选项目的那些(依赖 project_id 变化重新请求)。
            ⚠️ 按项目拉也躲不开后端 100 条的上限:单个项目的里程碑超过 100 个时,
            下拉里只有最新的 100 个。
          */}
          <ProFormSelect
            name="milestone_id"
            label="所属里程碑"
            showSearch
            dependencies={['project_id']}
            fieldProps={{
              optionFilterProp: 'label',
              placeholder: '先选项目,再选里程碑',
            }}
            request={async ({
              project_id,
              keyWords,
            }: {
              project_id?: number;
              keyWords?: string;
            }) => {
              if (project_id == null) return [];
              const keyword = keyWords?.trim();
              // ⭐ issue #691：首屏走**模块级缓存** ⇒ 与预加载共用同一个 Promise
              const res = keyword
                ? await listMilestones({
                    page_no: 1,
                    page_size: 100,
                    project_id,
                    name: keyword,
                  })
                : await loadMilestonePage(project_id);
              return (res?.data?.items ?? []).flatMap((milestone) =>
                milestone.id == null
                  ? []
                  : [
                      {
                        label: milestone.name ?? String(milestone.id),
                        value: milestone.id,
                      },
                    ],
              );
            }}
          />
          {/*
            字典下拉（类型 / 状态 / 优先级）。

            ⚠️ 用 `ProFormSelect` + `toProSelectRequest`，**不用 `ProForm.Item`**：
            `ProForm.Item` 不是 `ProFormField`，它不会渲染栅格的 `Col`
            ⇒ 直接躺在 `Row` 里会被压成一条窄缝（实测宽度只剩 60px）。
            `toProSelectRequest` 与 `DictSelect` 共用同一份字典缓存。

            ⚠️ **这三个是「一行三列」**（issue #327）：`colProps={{ span: 8 }}`
            ⇒ 24 栅格正好放满一行（8 + 8 + 8）。
            ⇒ 它们**必须从一行的开头开始**（前面那个字段要占满整行，
            否则三个字段会被行尾挤到两行去）⇒ 「父任务」因此挪到了它们后面。
          */}
          <ProFormSelect
            name="type_code"
            label="类型"
            colProps={THIRD_WIDTH}
            request={toProSelectRequest('module_pm_task_type')}
            rules={[{ required: true, message: '请选择类型' }]}
          />
          <ProFormSelect
            name="status_code"
            label="状态"
            colProps={THIRD_WIDTH}
            request={toProSelectRequest('module_pm_task_status')}
            rules={[{ required: true, message: '请选择状态' }]}
          />
          <ProFormSelect
            name="priority_code"
            label="优先级"
            colProps={THIRD_WIDTH}
            request={toProSelectRequest('module_pm_priority')}
            rules={[{ required: true, message: '请选择优先级' }]}
          />
          <ProFormDependency name={['project_id']}>
            {({ project_id }: { project_id?: number }) => (
              <ProFormSelect
                name="parent_id"
                label="父任务"
                showSearch
                debounceTime={300}
                fieldProps={{ placeholder: '搜索同项目的父任务' }}
                /*
                  父任务是**同项目**的任务(INV-02),所以没有项目就不给候选。
                  远程搜索:候选来自 listTasks,按标题过滤。
                */
                request={async ({ keyWords }: { keyWords?: string }) => {
                  if (project_id == null) return [];
                  const keyword = keyWords?.trim();
                  // ⭐ issue #691：首屏走**模块级缓存** ⇒ 与预加载共用同一个 Promise
                  const res = keyword
                    ? await listTasks({
                        page_no: 1,
                        page_size: 100,
                        project_id,
                        title: keyword,
                      })
                    : await loadTaskPage(project_id);
                  return (res?.data?.items ?? []).flatMap((task) =>
                    // 自己不能当自己的父任务
                    task.id == null || task.id === taskId
                      ? []
                      : [
                          {
                            label: task.title ?? String(task.id),
                            value: task.id,
                          },
                        ],
                  );
                }}
              />
            )}
          </ProFormDependency>
          <ProFormSelect
            name="assignee_id"
            label="负责人"
            showSearch
            debounceTime={300}
            fieldProps={{ placeholder: '输入姓名搜索' }}
            /*
              负责人候选 = 远程搜索 + 一个「补位」的:

              - **编辑** ⇒ 行里的负责人(assignee_by)一并当候选:远程搜索只回一页,
                负责人不在那一页里时,编辑框里就只是个裸 id;
              - **新增** ⇒ 默认值是**当前登录用户**(issue #365)⇒ 把他也当候选
                ⇒ 当前用户不在那一页里时,框里显示的是**名字**而不是裸 id。
            */
            request={(params) =>
              fetchUserOptions(
                params,
                editing ? record?.assignee_by : currentUser,
              )
            }
          />
          {/*
            预估工时（issue #365 · issue #376）。

            - **新增态** ⇒ **只读**：值由 `<AutoEstimateHours />` 按
              `(截止 - 开始 + 1) × 8`（**含首尾**）回填 ⇒ 这里**不许手填**
              （`readOnly` ⇒ 输入框只读，提交的值仍是后端要的数字）。
            - **编辑态** ⇒ **可手改**（人 2026-12-16 拍板）：
              「只读 + 不重算」⇒ 用户**永远改不了工时** ⇒ 编辑时给一个可编辑的框。
              ⚠️ 数值约束照旧（`min={0}` ⇒ 负数填不进去）。
          */}
          <ProFormDigit
            name="estimate_hours"
            label="预估工时"
            min={0}
            // 数字只占几个字符 ⇒ 铺满一格反而更难看 ⇒ 限宽（issue #312）
            width={MODAL_FORM_NUMERIC_WIDTH}
            fieldProps={{
              // ⭐ **只读与否取决于新增/编辑**（issue #376）：
              //    新增 ⇒ 只读（自动算的值不许人改）· 编辑 ⇒ 可手改（保留原值）
              readOnly: !editing,
              placeholder: '按计划起止自动算(每天 8 小时)',
            }}
          />
          <ProFormDigit
            name="actual_hours"
            label="实际工时"
            min={0}
            width={MODAL_FORM_NUMERIC_WIDTH}
            fieldProps={{ placeholder: '实际工时(>= 0)' }}
          />
          {/*
            计划起止：**一个**范围选择器（issue #327）。

            ⚠️ 表单里只有**一个**字段(`date_range`) ⇒ 提交时在 `toBasePayload`
            里**拆成**后端的 `start_date` / `due_date` 两个字段
            ⇒ 后端契约一个字都不改（`services/api/pm/task.ts` 零改动）。
            ⚠️ ModalForm 默认 `dateFormatter='string'` ⇒ 提交的是
            `YYYY-MM-DD` 字符串（与原来的两个单日期框**完全一致**）。
          */}
          <ProFormDateRangePicker
            name="date_range"
            label="计划起止"
            fieldProps={{
              placeholder: ['开始日期', '截止日期'],
              style: MODAL_FORM_DATE_PICKER_STYLE,
            }}
          />
          {/*
            **预估工时的自动回填**（issue #365）：盯着「计划起止」，
            按 `(截止 - 开始 + 1) × 8`（含首尾）算 ⇒ 写进「预估工时」。
            ⚠️ 它渲染不出任何东西（返回 null）⇒ 不占栅格。
            ⚠️ **编辑态不自动覆盖**（issue #376）⇒ 保留行里的原值。
          */}
          <AutoEstimateHours editing={editing} />
          {/*
            ⚠️ **「评审人」字段已整个去掉**（issue #365：人 2026-12-14 说
            「评审人不要显示这个字段」）⇒ 弹窗里**没有**这一项
            ⇒ DOM 里连那个 label 都不存在。

            编辑保存时**原值照旧**（不被清空）⇒ 由 `toBasePayload` 把行里的
            `reviewers` 带回去（见 onFinish）。
          */}
          {/*
            标签：**标签输入框**（issue #607）—— antd `Select mode="tags"`。

            - 输入文字按**回车** ⇒ 造一个 chip；点 chip 上的 `x` ⇒ 删掉；
            - 表单里的值是**数组**（`string[]`）⇒ 提交时由 `toBasePayload`
              序列化成后端要的 **JSON 字符串**（service 层原样透传）；
            - ⛔ 不再有「JSON 语法校验」⇒ 用户不用手写 JSON 了
              （旧的 `validateLabels` 校验器已删除，见 `components/pm/tagInput.ts`）；
            - ⭐ **trim + 去重**：antd 的 `Select mode="tags"` 把**输入框里的
              原始文字**直接变成 chip（不 trim、不去重）⇒ 这里用 antd
              `Form.Item` 的 `getValueFromEvent` 在**值进表单store之前**规范化
              一遍（每项 trim 后非空才算数 · 重复的只留一个）。
              ⚠️ **表单的值管理仍然归 ProForm 管** ⇒ 不是自己写受控 state
              顶掉它。
            - ⚠️ **不开下拉**（issue #607 的「上下文」里点名了这个做法）：
              下拉里会把**已有的标签**列成候选项 ⇒ 回车会变成「取消选中」
              （重复输入同一个标签 ⇒ 标签被删掉，而不是「只留一个」）；
              不开下拉 ⇒ 回车走 rc-select 的 **submit** 路径
              ⇒ **自动 trim + 自动去重**（与验收标准一致）；
              顺便没有下拉面板挡着「确定」按钮。
          */}
          <ProFormSelect<string>
            name="labels"
            label="标签"
            colProps={FULL_WIDTH}
            fieldProps={{
              mode: 'tags',
              placeholder: '输入标签后按回车添加',
              open: false,
            }}
            getValueFromEvent={(value: string[]) => normalizeTagList(value)}
          />
          <ProFormTextArea
            name="blocked_reason"
            label="阻塞原因"
            colProps={FULL_WIDTH}
            fieldProps={{ rows: 2 }}
          />
          <ProFormTextArea
            name="description"
            label="任务描述"
            colProps={FULL_WIDTH}
            fieldProps={{ rows: 3, placeholder: '支持 Markdown' }}
          />
        </>
      ) : (
        <div style={{ padding: '24px 0', textAlign: 'center' }}>
          {reporterMissing ? (
            <Alert
              type="error"
              showIcon
              message="拿不到当前登录用户"
              description="新增任务要带上创建人(后端的必填列),请刷新页面后重试。"
            />
          ) : (
            <Spin tip="正在加载候选项…" />
          )}
        </div>
      )}
    </ModalForm>
  );
};

export default TaskModalForm;
