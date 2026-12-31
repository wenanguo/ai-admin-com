import {
  ModalForm,
  ProForm,
  ProFormDatePicker,
  ProFormDigit,
  ProFormSelect,
  ProFormText,
} from '@ant-design/pro-components';
import { App, Col, Spin } from 'antd';
import dayjs from 'dayjs';
import type React from 'react';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_NUMERIC_WIDTH,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import { useFormCandidatesReady } from '@/components/pm/useFormCandidatesReady';
import type {
  MeetingCreateParams,
  MeetingOut,
} from '@/services/api/pm/meeting';
import { extractNames, type MeetingFormValues, toMeetingPayload } from './meetingPayload';
import { RichTextEditor } from './RichTextEditor';

/** 会议记录弹窗的 props */
export interface MeetingModalFormProps {
  /** 弹窗是否打开 */
  open: boolean;
  /** 正在编辑的那一行（`undefined` = 新增） */
  record?: MeetingOut;
  /** 所属项目（页签是项目级的 ⇒ 表单改不了它） */
  projectId: number;
  /** 弹窗开关变化 */
  onOpenChange: (open: boolean) => void;
  /** 提交（成功 true / 失败 false ⇒ 决定弹窗是否关闭） */
  onSubmit: (values: MeetingCreateParams) => Promise<boolean>;
}

/** 会议时间的时间格式（后端 `meeting_time` 是 `datetime`） */
const DATE_TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';

/** 会议时长的默认值（分钟 · issue #675：人拍板「默认为 30 分钟」） */
const DEFAULT_DURATION_MINUTES = 30;

/** 会议时长的**步长**（分钟 · issue #675：每次 ▲/▼ 递增或递减 30 分钟） */
const DURATION_STEP = 30;

/** 状态的默认值（issue #675：人拍板「默认为草稿」⇒ 字典 `module_pm_meeting_status` 的 `draft`） */
const DEFAULT_STATUS_CODE = 'draft';

/**
 * 后端 `content` 的长度上限（后端注释「≤ 8000 字」）。
 *
 * ⚠️ **HTML 标签也占字** ⇒ ⇒ 提交前要**拦住**（不许静默超限被后端截断）。
 */
const MAX_CONTENT_LENGTH = 8000;

/**
 * 会议记录的新增 / 编辑弹窗（issue #471）。
 *
 * ## 字段（照后端 `ModulePmMeetingCreateSchema`）
 *
 * 会议名称 · 会议时间 · 时长 · 参会人 · 状态 · 会议纪要。
 *
 * ## ⚠️ **不做的字段**（issue 的「不做」栏 · 硬要求）
 *
 * `audio_url`（录音）/ `transcript_url`（转写）/ `ai_summary`（AI 总结）/
 * `ai_action_items`（AI 行动项）—— **本仓没有对应能力**
 * （没有上传通道 · v2.0 已删 AI 线）⇒ 显示空位只会让人以为坏了
 * ⇒ ⇒ **弹窗里根本没有这几个字段**，提交时也**不发**它们。
 *
 * ## ⚠️ 参会人的**类型陷阱**
 *
 * 后端 `attendees` 的声明类型是 `dict[str, Any] | None`
 * ⇒ ⛔ **发数组会被 pydantic 拒（422）** ⇒ 表单里存的是**数组**，
 * 提交前由 `toMeetingPayload` 转成**对象** `{"user_ids": [...]}`。
 */
const MeetingModalForm: React.FC<MeetingModalFormProps> = ({
  open,
  record,
  projectId,
  onOpenChange,
  onSubmit,
}) => {
  /** 提示消息（用 App 的实例，主题才跟着） */
  const { message } = App.useApp();

  /**
   * ⭐ **候选就绪门**（issue #691）：候选（这里是状态的字典）没到齐 ⇒
   * **只显示载入态，不渲染字段** ⇒ 打开弹窗不会先闪 `transcribed` 这类线上码。
   */
  const { ready: candidatesReady } = useFormCandidatesReady([
    {
      key: 'dict:module_pm_meeting_status',
      load: () => toProSelectRequest('module_pm_meeting_status')(),
    },
  ]);

  return (
    <ModalForm<MeetingFormValues>
      title={record?.id ? '编辑会议记录' : '新增会议记录'}
      open={open}
      initialValues={{
        title: record?.title ?? undefined,
        content: record?.content ?? undefined,
        // ⭐ issue #675：新增时**默认 30 分钟**（编辑时保留记录里的原值）
        duration_minutes:
          record?.duration_minutes ?? DEFAULT_DURATION_MINUTES,
        // 表单里存 dayjs 对象（`dateFormatter` 只影响**提交**的载荷）
        // ⭐ issue #675：新增时**默认当前时间**（编辑时保留记录里的原值）
        meeting_time: record?.meeting_time
          ? dayjs(record.meeting_time)
          : dayjs(),
        // ⭐ issue #675：新增时**默认「草稿」**（编辑时保留记录里的原值）
        status_code: record?.status_code ?? DEFAULT_STATUS_CODE,
        // 参会人：**标签式自由输入**（issue #675）⇒ 编辑时把**新老两种形状**的名字回填
        attendee_names: extractNames(record?.attendees),
      }}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      modalProps={{ destroyOnHidden: true }}
      // ⭐ issue #675：弹窗**加宽**到 1100（纪要是富文本编辑区 ⇒ 920 太窄）
      width={1100}
      grid
      rowProps={{ gutter: 16 }}
      colProps={{ span: 12 }}
      layout="horizontal"
      labelCol={MODAL_FORM_LABEL_COL}
      wrapperCol={MODAL_FORM_WRAPPER_COL}
      // ⚠️ 会议时间是 **datetime** ⇒ 提交 `YYYY-MM-DD HH:mm:ss`（不是纯日期）
      dateFormatter={DATE_TIME_FORMAT}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        // ⭐ issue #675：后端 `content` 上限 8000 字（**HTML 标签也占字**）
        // ⇒ ⇒ 超了就**明确提示**并**不提交**（不许静默被后端截断）
        const content = values.content ?? '';
        if (content.trim() && content.length > MAX_CONTENT_LENGTH) {
          message.error(
            `会议纪要太长了（${content.length} 字，上限 ${MAX_CONTENT_LENGTH} 字）⇒ 请删减一些再保存`,
          );
          return false;
        }
        const payload = toMeetingPayload(
          {
            ...values,
            // ⚠️ 表单里是 dayjs ⇒ 这里统一成字符串（dateFormatter 失效时的兜底）
            meeting_time: values.meeting_time
              ? dayjs(values.meeting_time).format(DATE_TIME_FORMAT)
              : null,
          },
          { projectId: record?.project_id ?? projectId },
        );
        // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
        return onSubmit(payload);
      }}
    >
      {candidatesReady ? (
        <>
      <ProFormText
        name="title"
        label="会议名称"
        rules={[{ required: true, message: '请输入会议名称' }]}
      />
      <ProFormDatePicker
        name="meeting_time"
        label="会议时间"
        fieldProps={{
          showTime: true,
          style: MODAL_FORM_DATE_PICKER_STYLE,
        }}
      />
      <ProFormDigit
        name="duration_minutes"
        label="会议时长"
        min={0}
        width={MODAL_FORM_NUMERIC_WIDTH}
        // ⭐ issue #675：点 ▲/▼ 每次 **±30 分钟**（仍可手输任意分钟数）
        fieldProps={{ placeholder: '分钟', step: DURATION_STEP }}
      />
      {/*
        **参会人** —— ⭐ issue #675 改成**标签式自由输入**
        （人 2026-12-29：「参考人使用标签的方式，不需要绑定具体系统的成员」）。

        ⇒ antd `Select mode="tags"` ⇒ **可以手打任意名字**成 chip
        ⇒ ⛔ **不再远程搜索系统成员**（不再调 `listUsers` ⇒ 也不再有 id→名字表）
        ⇒ 提交时是 `{"names": [...]}`（由 `toMeetingPayload` 转）
      */}
      <ProFormSelect
        name="attendee_names"
        label="参会人"
        mode="tags"
        fieldProps={{
          placeholder: '输入名字后回车（自由输入）',
          // ⭐ 与 #607 的标签字段**同一口径**：trim + 去重（照抄那边的写法）
          tokenSeparators: [',', '，'],
        }}
      />
      {/*
        **状态** —— 字典 `module_pm_meeting_status`（不硬编码）。
        ⚠️ 用 `ProFormSelect`（不是 `ProForm.Item`）：后者不参与栅格 ⇒ 会被压成一条窄缝。
      */}
      <ProFormSelect
        name="status_code"
        label="状态"
        request={toProSelectRequest('module_pm_meeting_status')}
        rules={[{ required: true, message: '请选择状态' }]}
      />
      {/*
        ⭐ **会议纪要 = 富文本编辑器**（issue #675）——
        所见即所得（Quill 薄壳，见 ./RichTextEditor）· 编辑区 ≈320px · **独占整行**。

        ⚠️ 内容存 **HTML** ⇒ **渲染前必须净化**（见 ./SanitizedHtml）。
        ⚠️ `ProForm.Item` **不参与栅格**（会被压成一条窄缝）⇒ 外面手写一个 `Col`
           （与里程碑弹窗里那个「规则状态」同款做法）。
      */}
      <Col span={24}>
        <ProForm.Item
          name="content"
          label="会议纪要"
          rules={[
            { max: MAX_CONTENT_LENGTH, message: `最多 ${MAX_CONTENT_LENGTH} 字` },
          ]}
        >
          <RichTextEditor data-testid="meeting-content-editor" />
        </ProForm.Item>
      </Col>
        </>
      ) : (
        <Spin tip="正在加载候选项…" />
      )}
      {/*
        ⚠️ **录音 / 转写 / AI 总结 / AI 行动项** —— **故意不渲染**
           （本仓没有上传通道 · AI 线已删 ⇒ 显示空位只会让人以为坏了）。
      */}
    </ModalForm>
  );
};

export default MeetingModalForm;
