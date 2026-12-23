import { PlusOutlined, RobotOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Button, Empty } from 'antd';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import {
  CRUD_PAGINATION,
  useCrudColumns,
  useCrudTable,
} from '@/components/CrudTable';
import { deleteConfirmContent } from '@/components/CrudTable/deleteConfirmText';
import { MeetingDetailDrawer } from '@/components/pm/meeting/MeetingDetailDrawer';
import { AiMeetingSummaryModal } from '@/components/pm/meeting/AiMeetingSummaryModal';
import MeetingModalForm from '@/components/pm/meeting/MeetingModalForm';
import { meetingColumns } from '@/components/pm/meeting/meetingColumns';
import type {
  MeetingCreateParams,
  MeetingOut,
  MeetingUpdateParams,
} from '@/services/api/pm/meeting';
import {
  createMeeting,
  deleteMeeting,
  listMeetings,
  updateMeeting,
} from '@/services/api/pm/meeting';
import { toProTableRequest } from '@/services/paginate';

/**
 * **会议记录列表**（issue #471）—— 挂在**项目详情页的「会议记录」页签**里。
 *
 * ## 为什么挂在项目详情页
 *
 * 会议记录**天然有 `project_id`** ⇒ 挂在项目详情页是最自然的落点
 * ⇒ ⇒ **不用后端加菜单** ⇒ **纯前端**。
 *
 * ## 权限门控（issue #471 的验收标准）
 *
 * - 没有 `…:query` ⇒ **页签里显示空态提示**（不是白屏、不报错、也不发请求）；
 * - 没有 `…:create` ⇒ **「新增」按钮整个不渲染**（**不是 disabled**）。
 */

/** 查询权限码（后端 list 接口要的那个） */
export const MEETING_QUERY_PERMISSION = 'module_pm_meeting:pm_meeting:query';
/** 新增权限码 */
export const MEETING_CREATE_PERMISSION = 'module_pm_meeting:pm_meeting:create';
/** 编辑权限码 */
export const MEETING_UPDATE_PERMISSION = 'module_pm_meeting:pm_meeting:update';
/** 删除权限码 */
export const MEETING_DELETE_PERMISSION = 'module_pm_meeting:pm_meeting:delete';

/**
 * **行序：按会议时间倒序**（issue #471 的验收标准）。
 *
 * ⚠️ 后端默认按 `id` 排 ⇒ 那是**录入顺序** ⇒ 每次请求都得带上 `order_by`。
 */
export const MEETING_ORDER_BY = JSON.stringify([
  { meeting_time: 'desc' },
  { id: 'desc' },
]);

const requestMeetings = toProTableRequest<MeetingOut>(listMeetings);

/**
 * 列定义 —— **模块作用域**（不在组件里建）。
 *
 * ⚠️ react-doctor 的 `prefer-module-scope-static-value`：组件里建的话每次渲染都是
 *    一个**新数组** ⇒ 看起来每次都变 ⇒ 会破掉 memo 化的子组件。
 */
const MEETING_COLUMNS: ProColumns<MeetingOut>[] = meetingColumns();

/** 会议记录列表界面的 props */
export interface MeetingListViewProps {
  /**
   * 限定到某个项目。
   *
   * ⚠️ 本单**恒传**（页签是项目级的）⇒ 不传时列表是**全部项目**的会议记录。
   */
  projectId?: number;
  /**
   * **嵌在项目详情页的页签里**（issue #336 的口径）。
   *
   * - `true` ⇒ **不套白卡**（`cardProps={false}`）⇒ 表格直接贴在 Card body 里；
   * - 不传 ⇒ 保持默认（仍有白卡）。
   */
  embedded?: boolean;
}

/**
 * 会议记录列表界面（**有权限**时的那一半）。
 *
 * ⚠️ 权限判断在**外层**组件里做（`MeetingListView`）⇒
 *    没权限时**连这个组件都不渲染** ⇒ 不会发任何请求。
 */
function MeetingTable({
  projectId,
  embedded,
}: MeetingListViewProps): React.ReactElement {
  const access = useAccess();

  const crud = useCrudTable<
    MeetingOut,
    MeetingCreateParams | MeetingUpdateParams
  >({
    create: createMeeting,
    update: updateMeeting,
    remove: deleteMeeting,
  });

  const [detailRecord, setDetailRecord] = useState<MeetingOut | undefined>(
    undefined,
  );

  /*
    **「AI 总结」弹窗**（issue #523）——

    ⚠️ **针对某一条会议**（不是整个页签）⇒ 弹窗里带的是那条会议的内容。
    ⛔ 没有「建任务 / 建风险」权限时 ⇒ 弹窗里那两个按钮**整个不渲染**
      （在 `AiMeetingSummaryModal` 里判）。
  */
  const [summaryRecord, setSummaryRecord] = useState<MeetingOut | undefined>(
    undefined,
  );
  const openSummary = useCallback((record: MeetingOut) => {
    setSummaryRecord(record);
  }, []);
  const closeSummary = useCallback(() => {
    setSummaryRecord(undefined);
  }, []);

  /**
   * 「AI 总结」列（issue #523）—— 每行一个入口。
   *
   * ⚠️ 用 `useMemo` 建（不是每次渲染新建数组）⇒ 不破掉 memo 化的子组件。
   */
  const aiSummaryColumn = useMemo<ProColumns<MeetingOut>[]>(
    () => [
      {
        title: 'AI 总结',
        key: 'ai-summary',
        valueType: 'option',
        render: (_dom, record) => (
          <Button
            data-testid="meeting-ai-summary-button"
            size="small"
            icon={<RobotOutlined />}
            onClick={() => openSummary(record)}
          >
            AI 总结
          </Button>
        ),
      },
    ],
    [openSummary],
  );
  const openDetail = useCallback((record: MeetingOut) => {
    setDetailRecord(record);
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  const operationColumns = useCrudColumns<MeetingOut>({
    onEdit: crud.openEdit,
    onDelete: crud.handleDelete,
    editPerm: MEETING_UPDATE_PERMISSION,
    deletePerm: MEETING_DELETE_PERMISSION,
    entityName: '会议记录',
    /*
      删除二次确认的内容 —— **文案照 `components/CrudTable/deleteConfirmText.ts`**
      （列表与其它模块逐字一致）⇒ 带这一行的名字（会议名称）。
    */
    deleteContent: (record) => deleteConfirmContent(record.title ?? ''),
    /*
      「详情」= **只读**入口 ⇒ 数据来自**列表行**（打开时不请求 detail 接口）
      ⇒ ⇒ 门控用**已有的查询权限**（不新造权限码）。
    */
    onDetail: openDetail,
    detailPerm: MEETING_QUERY_PERMISSION,
  });

  return (
    <>
      <ProTable<MeetingOut>
        headerTitle="会议记录"
        rowKey="id"
        actionRef={crud.actionRef}
        columns={[...MEETING_COLUMNS, ...aiSummaryColumn, ...operationColumns]}
        request={requestMeetings}
        cardProps={embedded ? false : undefined}
        /*
          ⚠️ **每次请求都要带 `order_by`**（按会议时间倒序）
          ⇒ 筛掉/合并 `params` 时**不许把它丢掉**。
        */
        params={{
          order_by: MEETING_ORDER_BY,
          ...(projectId ? { project_id: projectId } : {}),
        }}
        search={false}
        pagination={CRUD_PAGINATION}
        scroll={{ x: 'max-content' }}
        // 错误提示由请求层统一弹,这里只需阻止 ProTable 把 rejection 重新抛出
        onRequestError={() => {}}
        toolBarRender={() => {
          const toolbar: React.ReactElement[] = [];
          /*
            ⛔ 没有 `…:create` 权限 ⇒ **整个按钮不渲染**（不是 disabled）
            （issue #471 的验收标准）。
          */
          if (access.hasPermission(MEETING_CREATE_PERMISSION)) {
            toolbar.push(
              <Button
                key="create"
                type="primary"
                icon={<PlusOutlined />}
                onClick={crud.openCreate}
              >
                新增
              </Button>,
            );
          }
          return toolbar;
        }}
      />
      <MeetingModalForm
        open={crud.modalOpen}
        record={crud.editing}
        projectId={projectId ?? 0}
        onOpenChange={crud.closeModal}
        onSubmit={crud.handleSubmit}
      />
      <MeetingDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
      />
      {/*
        **「AI 总结」弹窗**（issue #523）——

        ⚠️ 会议内容从**列表行**取（打开时不请求详情接口）⇒ 与「详情」抽屉同一口径。
      */}
      <AiMeetingSummaryModal
        open={summaryRecord != null}
        meeting={summaryRecord}
        projectId={projectId}
        onClose={closeSummary}
      />
    </>
  );
}

/**
 * 会议记录列表界面。
 *
 * @param props `projectId` 限定项目；不传就是全部
 */
export function MeetingListView(
  props: MeetingListViewProps,
): React.ReactElement {
  const access = useAccess();

  /*
    ⛔ 没有 `…:query` 权限 ⇒ **空态提示**
    （不是白屏、不报错 ⇒ 也不发请求 —— 发了就是 403）。
  */
  if (!access.hasPermission(MEETING_QUERY_PERMISSION)) {
    return (
      <Empty
        data-testid="meeting-no-permission"
        description="没有查看会议记录的权限"
      />
    );
  }

  return <MeetingTable {...props} />;
}

export default MeetingListView;
