import {
  ModalForm,
  ProFormDatePicker,
  ProFormDigit,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import dayjs from 'dayjs';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { loadAssigneeOptions } from '@/components/pm/columns/assigneeOptions';
import {
  MODAL_FORM_DATE_PICKER_STYLE,
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_NUMERIC_WIDTH,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import type {
  MeetingCreateParams,
  MeetingOut,
} from '@/services/api/pm/meeting';
import {
  attendeeNameMap,
  extractIds,
  type MeetingFormValues,
  toMeetingPayload,
} from './meetingPayload';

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
  /**
   * **参会人 id → 名字**的表。
   *
   * ⚠️ 下拉的候选来自 `listUsers`（远程搜索）⇒ 选中后 antd 只把 **value（id）**
   *    交给表单 ⇒ 名字得**自己记**（`fieldProps.onChange` 的第二个参数
   *    就是选中的那些选项，带 label）⇒ 否则列表里只能显示 id。
   *
   * ⚠️ 用 **ref** 而不是 state：它**只在提交那一刻被读**（不需要触发重渲染）
   *    ⇒ state 会被 react-doctor 判成「State only used in handlers」。
   */
  const attendeeNames = useRef<Record<number, string>>({});

  /* 编辑时把记录里的名字灌进来（记录里存的是 `user_names`） */
  useEffect(() => {
    if (!open) return;
    attendeeNames.current = attendeeNameMap(record?.attendees);
  }, [open, record?.id, record?.attendees]);

  return (
    <ModalForm<MeetingFormValues>
      title={record?.id ? '编辑会议记录' : '新增会议记录'}
      open={open}
      initialValues={{
        title: record?.title ?? undefined,
        content: record?.content ?? undefined,
        duration_minutes: record?.duration_minutes ?? undefined,
        // 表单里存 dayjs 对象（`dateFormatter` 只影响**提交**的载荷）
        meeting_time: record?.meeting_time
          ? dayjs(record.meeting_time)
          : undefined,
        status_code: record?.status_code ?? undefined,
        // 参会人：表单里是 **id 数组** ⇒ 提交时转成对象
        attendee_ids: extractIds(record?.attendees),
      }}
      // antd v6 里 destroyOnClose 已废弃,用 destroyOnHidden
      modalProps={{ destroyOnHidden: true }}
      // 两列布局（与其它 PM 弹窗同一口径）
      width={920}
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
        const payload = toMeetingPayload(
          {
            ...values,
            // ⚠️ 表单里是 dayjs ⇒ 这里统一成字符串（dateFormatter 失效时的兜底）
            meeting_time: values.meeting_time
              ? dayjs(values.meeting_time).format(DATE_TIME_FORMAT)
              : null,
          },
          { projectId: record?.project_id ?? projectId, attendeeNames: attendeeNames.current },
        );
        // 成功提示由请求层统一弹(后端信封里的 msg),这里返回 true/false 决定是否关闭弹窗
        return onSubmit(payload);
      }}
    >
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
        fieldProps={{ placeholder: '分钟' }}
      />
      {/*
        **参会人** —— 远程搜索下拉（候选来自 `listUsers`，与「负责人」那套同款）。

        ⚠️ 提交时**不是数组** ⇒ 由 `toMeetingPayload` 转成 `{"user_ids": [...]}`
           （发数组后端 422 —— 与 #470 的 `mentions` 同一个坑）。
      */}
      <ProFormSelect
        name="attendee_ids"
        label="参会人"
        mode="multiple"
        showSearch
        debounceTime={300}
        fieldProps={{
          placeholder: '输入姓名搜索参会人',
          // 选中后把「id → 名字」记下来（列表里要显示名字，不是 id）
          onChange: (
            _value: unknown,
            option?:
              | { label?: string; value?: number }
              | { label?: string; value?: number }[]
              | undefined,
          ) => {
            const options = Array.isArray(option) ? option : option ? [option] : [];
            const next = { ...attendeeNames.current };
            for (const item of options) {
              if (typeof item?.value !== 'number') continue;
              if (item.label) next[item.value] = item.label;
              else delete next[item.value];
            }
            attendeeNames.current = next;
          },
        }}
        request={loadAssigneeOptions}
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
      <ProFormTextArea
        name="content"
        label="会议纪要"
        colProps={{ span: 24 }}
        fieldProps={{ rows: 4, placeholder: '原始转写文本（可选）' }}
      />
      {/*
        ⚠️ **录音 / 转写 / AI 总结 / AI 行动项** —— **故意不渲染**
           （本仓没有上传通道 · AI 线已删 ⇒ 显示空位只会让人以为坏了）。
      */}
    </ModalForm>
  );
};

export default MeetingModalForm;
