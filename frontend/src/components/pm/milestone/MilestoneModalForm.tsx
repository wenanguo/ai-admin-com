import {
  ModalForm,
  ProForm,
  ProFormDateRangePicker,
  ProFormDigit,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { Col, Spin, Tooltip } from 'antd';
import type React from 'react';
import { DictTag } from '@/components/pm/DictTag';
import LockedProjectSelect from '@/components/pm/LockedProjectSelect';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_NUMERIC_WIDTH,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import {
  RULE_ENGINE_STATUSES,
  RULE_ENGINE_TOOLTIP,
} from '@/components/pm/ruleEngineStatus';
import { fetchFirstPage } from '@/components/pm/candidateFirstPage';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import { useFormCandidatesReady } from '@/components/pm/useFormCandidatesReady';
import { listProjects } from '@/services/api/pm/project';
import type {
  MilestoneCreateParams,
  MilestoneOut,
} from '@/services/api/pm/milestone';

export type MilestoneModalProps = {
  open: boolean;
  record?: MilestoneOut;
  /**
   * 当前项目（**项目详情页的「里程碑」页签**传 —— issue #618）。
   *
   * ⚠️ **判据是「传没传 projectId」，不是 `embedded`**：
   *    `embedded` 管的是布局（不套白卡 · issue #336），
   *    `projectId` 管的是「哪个项目的里程碑」⇒ 两件事分开。
   *
   * 传了 ⇒ **显示**「所属项目」但**不可操作**（issue #659：原先是「不渲染」，
   * 导致下面的输入框顶上来占掉那一行 ⇒ 行位置不固定）⇒ `project_id` 自动用
   * 记录自身的 / 传进来的 projectId；不传（菜单页 `/pm/milestone`）⇒ 照旧显示。
   */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（下拉里显示项目名，不是裸 id）⇒ 表单值仍是 `project_id`（id）。
   */
  projectName?: string | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: MilestoneCreateParams) => Promise<boolean>;
};

/**
 * **新增里程碑时的默认状态**（issue #642）—— 字典 `module_pm_milestone_status`
 * 里的 `upcoming`（「未开始」）。
 *
 * ⚠️ **只影响新增**：编辑时用记录原值，不被这个默认值覆盖。
 * ⚠️ 规则独占的状态（`at_risk`/`missed`）不在下拉候选里 ⇒ 碰不到这里。
 */
const DEFAULT_NEW_STATUS = 'upcoming';

/**
 * 表单的值:交付物用 JSON 文本编辑(方便手写),
 * 提交前还原成后端要的 dict —— 后端是 JSON 列,不是字符串。
 */
type MilestoneFormValues = Omit<
  MilestoneCreateParams,
  'deliverables' | 'start_date' | 'due_date'
> & {
  deliverables?: string;
  /**
   * 计划起止日期（表单里是**一个**范围选择器，issue #622）。
   *
   * 形态：`[开始, 截止]`（两个 `YYYY-MM-DD` 字符串）。
   * 只有开始日期时是**半截** `[开始]`（后端允许只有一个日期）。
   * ⚠️ **这个字段只活在表单里** ⇒ 提交时拆成后端的 `start_date` / `due_date`
   *   两个字段（见 `onFinish`）⇒ 后端契约一个字都不改。
   */
  date_range?: (string | null | undefined)[];
};

/**
 * 行里的两个日期 → 表单里的**一个**范围数组（issue #622，照抄任务表单
 * `TaskModalForm.tsx` 的 `toDateRange`，issue #327 同款口径）。
 *
 * - 两个都有 ⇒ `[开始, 截止]`
 * - 只有一个有 ⇒ **半截** `[开始]`（后端允许只有一个日期；范围选择器只回填一半）
 * - 都没有 ⇒ `undefined`（表单里就是空的）
 *
 * ⚠️ 半截数组**不许**被补成 `[开始, 开始]` —— 那会凭空造出一个截止日期。
 */
function toDateRange(
  start?: string | null,
  due?: string | null,
): (string | undefined)[] | undefined {
  if (!start && !due) return undefined;
  return [start ?? undefined, due ?? undefined];
}

/** 是不是一个 JSON 对象(不是数组、不是 null) */
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 交付物(JSON 对象)的校验:表单里编辑的是 JSON 文本,
 * 前端只保证它能解析成一个 JSON **对象** —— 序列化是表单层的职责。
 */
function validateDeliverables(
  _: unknown,
  value: string | undefined,
): Promise<void> {
  if (!value?.trim()) return Promise.resolve();
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isJsonObject(parsed)) {
      return Promise.reject(
        new Error('交付物必须是 JSON 对象,如 {"doc":"需求规格说明书"}'),
      );
    }
    return Promise.resolve();
  } catch {
    return Promise.reject(
      new Error('交付物必须是合法的 JSON 对象,如 {"doc":"需求规格说明书"}'),
    );
  }
}

/**
 * 表单的 JSON 文本 → 后端要的 dict。
 *
 * 校验规则已经保证它能解析(解析不了表单不会提交),这里的兜底只是
 * 「不把坏数据发给后端」。
 */
function toDeliverables(value?: string): Record<string, unknown> | null {
  if (!value?.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 状态不许手工设成规则引擎独占的那两个(INV-13)。
 *
 * 下拉里本来就没有这两项,这里是表单层的兜底:
 * 万一值是从别处塞进来的(比如手工改了 initialValues),也不让它进提交体。
 */
function rejectRuleEngineStatus(_: unknown, value?: string): Promise<void> {
  if (value && RULE_ENGINE_STATUSES.includes(value)) {
    return Promise.reject(new Error('该状态由规则引擎判定，不可手工设置'));
  }
  return Promise.resolve();
}

/**
 * 里程碑表单。
 *
 * 后端的坑:
 * - `deliverables` 是 **dict**(JSON 列),不是数组也不是字符串 —— 表单里用
 *   JSON 文本编辑,提交前还原成对象
 * - `progress` 是后端缓存的派生字段(任务完成率),**不在表单里**(也不提交)
 * - `health_score` 由规则/后端维护,v1 不开放手工改
 * - 更新是整对象 PUT(后端 UpdateSchema 继承 CreateSchema,必填集相同)
 */
/**
 * 所属项目候选的**首屏**（issue #691）——
 *
 * ⭐ 走**模块级缓存** ⇒ 与「候选就绪门」的预加载**共用同一个 Promise**
 * ⇒ 同一类候选**只发一次首屏请求**（远程搜索仍照旧打网络）。
 */
function loadProjectPage(): ReturnType<typeof listProjects> {
  return fetchFirstPage('projects', () =>
    listProjects({ page_no: 1, page_size: 100 }),
  );
}

const MilestoneModalForm: React.FC<MilestoneModalProps> = ({
  open,
  record,
  projectId,
  projectName,
  onOpenChange,
  onSubmit,
}) => {
  // 记录当前的状态(线上码)
  const currentStatus = record?.status_code ?? undefined;

  /*
    **项目详情页签模式**（issue #618）：传了 projectId ⇒ 「所属项目」**显示但不可操作**
    ⇒ project_id 自动用**记录自身的**（编辑）/ 传进来的 projectId（新增）。
    菜单页（不传 projectId）⇒ 下拉框照旧显示、必填校验照旧。
    （issue #659：原先是「**不渲染**」⇒ 下面的输入框顶上来 ⇒ 行位置不固定。）
  */
  const lockProject = projectId != null;
  const fixedProjectId = record?.project_id ?? projectId;

  /**
   * ⭐ **候选就绪门**（issue #691）：候选没到齐 ⇒ **只显示载入态**。
   *
   * ⚠️ **锁定「所属项目」时（详情页页签）那个下拉根本不渲染**
   * ⇒ ⇒ 那时**不必**预加载项目候选（省一次请求）。
   */
  const { ready: candidatesReady } = useFormCandidatesReady([
    {
      key: 'dict:module_pm_milestone_status',
      load: () => toProSelectRequest('module_pm_milestone_status')(),
    },
    ...(lockProject ? [] : [{ key: 'projects', load: loadProjectPage }]),
  ]);

  /*
    规则引擎独占的状态(at_risk/missed,INV-13):编辑这样的里程碑时状态**只读**。
    下拉里本来就没有这两个选项,可 rc-select 会把匹配不上的值原样显示出来 ——
    字段里显示的是原始码 at_risk,人既看不懂也以为能改。
    所以这里改成只读展示:字典标签(「风险」)+ 「由规则引擎判定」的说明。
  */
  const ruleEngineStatus =
    currentStatus && RULE_ENGINE_STATUSES.includes(currentStatus)
      ? currentStatus
      : undefined;

  return (
    <ModalForm<MilestoneFormValues>
      title={record?.id ? '编辑里程碑' : '新增里程碑'}
      open={open}
      initialValues={{
        // 项目详情页签模式：自动填当前项目（新增）/ 记录自身的 project_id（编辑）
        project_id: fixedProjectId ?? undefined,
        name: record?.name ?? undefined,
        description: record?.description ?? undefined,
        // 开始 / 截止两个日期合成一个范围（issue #622）
        date_range: toDateRange(record?.start_date, record?.due_date),
        /*
          规则独占的状态不注册成表单字段(只读展示),这里也不回填。
          ⭐ **新增时默认「未开始」**（issue #642）—— 下拉照常显示、用户可改；
          **编辑时用记录原值**，不被默认值覆盖。
        */
        status_code: ruleEngineStatus
          ? undefined
          : (currentStatus ?? (record?.id ? undefined : DEFAULT_NEW_STATUS)),
        // 交付物存的是 dict,表单里编辑成 JSON 文本
        deliverables: record?.deliverables
          ? JSON.stringify(record.deliverables, null, 2)
          : undefined,
        sort_order: record?.sort_order ?? 0,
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
        // 交付物:JSON 文本 → dict(后端是 JSON 列)
        // date_range 是纯前端字段（issue #622）⇒ 不进提交体（后端不认识它）
        const { date_range, deliverables, ...rest } = values;
        const payload: MilestoneCreateParams = {
          ...rest,
          // ⚠️ **后端契约一个字都不改**：表单里是一个范围，这里**拆成两个字段**
          //    （`YYYY-MM-DD` 字符串，与原来的两个单日期框完全一致）
          //    必填规则（请选择计划起止日期）保证两者都有
          start_date: date_range?.[0] ?? '',
          due_date: date_range?.[1] ?? '',
          /*
            **项目详情页签模式**（issue #618）：没有「所属项目」下拉框 ⇒ 表单里
            没有这一项 ⇒ 提交时补上（整对象 PUT / Create 都必填 project_id）。
            菜单页不覆盖 —— 用户在下拉里选的 project_id 原样提交。
          */
          ...(lockProject && fixedProjectId != null
            ? { project_id: fixedProjectId }
            : {}),
          /*
            规则独占的状态:原样回传,人改不了它(字段是只读的)。
            少传是不行的 —— 后端是**整对象 PUT**,
            ModulePmMilestoneUpdateSchema 继承 CreateSchema,
            status_code 是必填,缺了会被 pydantic 判 422。
            回传的是记录里那个值,不是人挑的值。
          */
          status_code: ruleEngineStatus ?? values.status_code,
          deliverables: toDeliverables(deliverables),
        };
        // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
        return onSubmit(payload);
      }}
    >
      {candidatesReady ? (
        <>
      {/*
        **字段顺序**（issue #618）：里程碑名称在左、所属项目紧跟在右边（同一行）。
        两列栅格（`colProps={{ span: 12 }}`）⇒ 先渲染的在左。
      */}
      <ProFormText
        name="name"
        label="里程碑名称"
        rules={[{ required: true, message: '请输入里程碑名称' }]}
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
            远程搜索:候选来自 listProjects(与列表页的负责人下拉同款做法)。
            ProFormSelect 默认 showSearch: true,与列级 select 不同
            (列级必须显式开,见工单页处理人列的注释)。
          */
          request={async ({ keyWords }: { keyWords?: string }) => {
            const keyword = keyWords?.trim();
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
          }}
        />
      )}
      {/*
        计划起止：**一个**范围选择器（issue #622，照抄任务表单 issue #327 的做法）。
        ⚠️ 表单里只有**一个**字段（`date_range`）⇒ 提交时在 `onFinish` 里
        **拆成**后端的 `start_date` / `due_date` 两个字段
        ⇒ 后端契约一个字都不改（`services/api/pm/milestone.ts` 零改动）。
        ⚠️ ModalForm 默认 `dateFormatter='string'` ⇒ 提交的是 `YYYY-MM-DD` 字符串。
        ⚠️ 必填校验保留（原来两个日期框都必填）⇒ 合成范围必填；
        文案从「请选择计划开始/截止日期」合成一句「请选择计划起止日期」（issue #622）。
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
      {ruleEngineStatus ? (
        /*
          规则独占的状态:只读展示 —— 字典标签 + 「由规则引擎判定」的说明。
          刻意**不给 name**:不注册成表单字段,就没有「人挑的值」可言。
          Tooltip 的子元素要能接收事件与 ref(DictTag 是函数组件、不透传
          未知属性),所以外面包一层 span(与列表页 StatusCell 同款做法)。

          ⚠️ `ProForm.Item` 不是 `ProFormField`,它不参与栅格(不会渲染 `Col`)
          ⇒ 直接躺在 `Row` 里会被压成一条窄缝 ⇒ 外面手写一个 `Col`。
        */
        <Col span={12}>
          {/*
            ⚠️ **只读那个叫「规则状态」，可编辑的叫「状态」**（issue #312）：
            两个同名 label 并排 ⇒ 用户分不清哪个能改。
          */}
          <ProForm.Item label="规则状态">
            <Tooltip title={RULE_ENGINE_TOOLTIP}>
              <span>
                <DictTag
                  dictType="module_pm_milestone_status"
                  value={ruleEngineStatus}
                />
              </span>
            </Tooltip>
          </ProForm.Item>
        </Col>
      ) : (
        /*
          字典下拉。

          ⚠️ 用 `ProFormSelect` + `toProSelectRequest`，**不用 `ProForm.Item`**：
          `ProForm.Item` 不参与栅格 ⇒ 会被压成一条窄缝。
          规则独占的状态（`at_risk`/`missed`）在**选项里**就剔掉（INV-13）。
        */
        <ProFormSelect
          name="status_code"
          label="状态"
          request={toProSelectRequest(
            'module_pm_milestone_status',
            RULE_ENGINE_STATUSES,
          )}
          rules={[
            { required: true, message: '请选择状态' },
            // 兜底:规则独占的状态不许手工设(INV-13)
            { validator: rejectRuleEngineStatus },
          ]}
        />
      )}
      <ProFormTextArea
        name="deliverables"
        label="交付物"
        colProps={{ span: 24 }}
        fieldProps={{
          rows: 3,
          placeholder: '交付物的 JSON 对象,如 {"doc":"需求规格说明书"}',
        }}
        rules={[{ validator: validateDeliverables }]}
      />
      <ProFormDigit
        name="sort_order"
        label="显示排序"
        min={0}
        // 数字只占几个字符 ⇒ 铺满一格反而更难看 ⇒ 限宽（issue #312）
        width={MODAL_FORM_NUMERIC_WIDTH}
        fieldProps={{ placeholder: '越小越靠前' }}
        rules={[{ required: true, message: '请输入显示排序' }]}
      />
      {/*
        ⭐ **「里程碑描述」挪到最后一项**（issue #642）：字段本身
        （ProFormTextArea · label · colProps · rows）**一字不改**，只是位置变了。
      */}
      <ProFormTextArea
        name="description"
        label="里程碑描述"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 3 }}
      />
        </>
      ) : (
        <Spin tip="正在加载候选项…" />
      )}
    </ModalForm>
  );
};

export default MilestoneModalForm;
