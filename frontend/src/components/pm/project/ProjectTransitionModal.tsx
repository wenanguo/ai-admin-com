import { ModalForm, ProFormSelect, ProFormTextArea } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { useMemo } from 'react';
import type React from 'react';
import {
  MODAL_FORM_LABEL_COL,
  MODAL_FORM_WRAPPER_COL,
} from '@/components/pm/ModalFormLayout';
import { toProSelectRequest } from '@/components/pm/useDictOptions';
import type { ProjectOut } from '@/services/api/pm/project';
import { transitionProject } from '@/services/api/pm/project';
import { getMessage } from '@/utils/appMessage';

/**
 * **项目状态推进**弹窗（issue #436 · Phase 1）。
 *
 * ## 为什么要有这个弹窗
 *
 * 项目状态以前是在**普通编辑表单**里随手改的 ⇒
 * - 状态变更**不写 audit 日志**（后端只有 `transition` 端点写）
 * - 「谁把项目从 A 推到 B、为什么」查不到
 *
 * ⇒ 状态变更改走**专门的推进入口**（本弹窗）：
 * 要选**目标状态**、可以填**变更原因**，走后端
 * `POST /pm_project/pm_project/transition/{id}`。
 *
 * ## 三条硬规矩
 *
 * 1. **目标状态来自字典**（`module_pm_project_status`）
 *    ⇒ 前端**不另建状态码常量**（字典是唯一出处）。
 * 2. **当前状态那一个选项 disabled** —— 纯 UX（避免用户白点一次必然失败）。
 *    ⚠️ 这**不是**迁移矩阵：其它状态之间互相可不可达，**前端一概不判断**
 *    （后端 `transition_service` 明写「不校验合法迁移」⇒ 前端不许比后端多管）。
 * 3. **失败提示只弹一次**：请求带了 `skipErrorHandler: true`
 *    ⇒ 全局 errorHandler **不弹** ⇒ 失败由本弹窗弹（红/黄各一条，不是红+黄两条）。
 *
 * ⚠️ **不许按 `code` 分支**：后端 `ErrorResponse` 的 `code` 是
 * `RET.EXCEPTION.code`（**不是业务码**）⇒ 只看 `msg` 文案。
 */

export type ProjectTransitionModalProps = {
  open: boolean;
  /** 被推进的项目（要它的 id 与当前状态码） */
  record?: ProjectOut;
  onOpenChange: (open: boolean) => void;
  /** 推进成功后的回调（由调用方刷新数据） */
  onSuccess?: () => void;
};

/** 推进状态需要的权限码（**与 `update` 是两个码**） */
export const PROJECT_TRANSITION_PERMISSION =
  'module_pm_project:pm_project:transition';

/** 变更原因的长度上限（后端 `ProjectTransitionSchema.reason` 也是 256） */
export const TRANSITION_REASON_MAX_LENGTH = 256;

/** 从异常里取出后端给的那句人话（**只看文案，不看 code**） */
function readErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const candidate = error as {
      info?: { msg?: string };
      response?: { data?: { msg?: string } };
      message?: string;
    };
    return (
      candidate.info?.msg ??
      candidate.response?.data?.msg ??
      candidate.message ??
      ''
    );
  }
  return '';
}

const ProjectTransitionModal: React.FC<ProjectTransitionModalProps> = ({
  open,
  record,
  onOpenChange,
  onSuccess,
}) => {
  const access = useAccess();
  const canTransition = access.hasPermission(PROJECT_TRANSITION_PERMISSION);

  // 当前状态码：字典里的**线上码**（与弹窗提交的 value 同一个口径）
  const currentStatus = record?.status_code ?? undefined;

  /**
   * 目标状态候选 = 字典 `module_pm_project_status`。
   *
   * ⚠️ **当前状态那一个 disabled**（纯 UX）。
   * ⚠️ 其余状态之间**互不判断**（前端不造迁移矩阵）。
   *
   * ⚠️ 用 `useMemo` 固定住函数引用 ⇒ ProFormSelect 不会每次渲染都重拉字典
   *    （字典本身有模块级缓存 ⇒ 不重拉也不会发重复请求，但引用稳定更干净）。
   */
  const requestStatusOptions = useMemo(() => {
    return async (): Promise<
      { label: string; value: string; disabled?: boolean }[]
    > => {
      const options = await toProSelectRequest('module_pm_project_status')();
      return options.map((option) =>
        option.value === currentStatus
          ? { ...option, disabled: true }
          : { ...option },
      );
    };
  }, [currentStatus]);

  // ⚠️ 没有 `module_pm_project:pm_project:transition` 权限 ⇒ **整个弹窗不渲染**
  // （不是 disabled：不能推进就别给人一个点不动的框）
  // ⚠️ 这个 early return 必须在**所有 hook 之后**（hook 顺序不能变）。
  if (!canTransition) return null;

  return (
    <ModalForm<{ status_code?: string; reason?: string }>
      title="推进项目状态"
      open={open}
      // 每次打开都是干净的表单（不带上一次的残留值）
      modalProps={{ destroyOnHidden: true }}
      width={640}
      // 标签在左边（与其它业务弹窗一致）
      layout="horizontal"
      labelCol={MODAL_FORM_LABEL_COL}
      wrapperCol={MODAL_FORM_WRAPPER_COL}
      initialValues={{}}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        if (!record?.id) {
          getMessage().error('缺少项目 id，无法推进状态');
          return false;
        }
        try {
          await transitionProject(record.id, {
            status_code: values.status_code ?? '',
            reason: values.reason?.trim() ? values.reason.trim() : null,
          });
        } catch (error) {
          const msg = readErrorMessage(error);
          // ⚠️ 「状态未变化」是**用户自己能改**的问题 ⇒ 黄色提示更贴切
          if (msg.includes('状态未变化')) {
            getMessage().warning('状态未变化：请选择一个与当前不同的状态');
          } else {
            getMessage().error(msg || '推进失败');
          }
          // ⚠️ 失败 ⇒ 弹窗**不关闭**、不刷新、不当作成功
          return false;
        }
        // 成功提示由请求层统一弹（后端信封里的 msg），这里只做回调 + 关窗
        onSuccess?.();
        return true;
      }}
    >
      <ProFormSelect
        name="status_code"
        label="目标状态"
        request={requestStatusOptions}
        rules={[{ required: true, message: '请选择目标状态' }]}
      />
      <ProFormTextArea
        name="reason"
        label="变更原因"
        fieldProps={{
          rows: 3,
          maxLength: TRANSITION_REASON_MAX_LENGTH,
          showCount: true,
          placeholder: '选填：为什么推进到这个状态（≤256 字）',
        }}
        rules={[
          {
            max: TRANSITION_REASON_MAX_LENGTH,
            message: `变更原因最多 ${TRANSITION_REASON_MAX_LENGTH} 字`,
          },
        ]}
      />
    </ModalForm>
  );
};

export default ProjectTransitionModal;
