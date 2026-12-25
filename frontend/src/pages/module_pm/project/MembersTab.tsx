/**
 * 项目详情页的**成员页签**。
 *
 * ## 为什么单独一个文件
 *
 * 以前它住在 `detail.tsx` 里 ⇒ 想给它写单测就得把整个详情页（连带甘特图、
 * 三个页签的视图）都拉进来 ⇒ 测试又重又脆。
 * ⇒ 抽成独立组件：**只测这一块**。
 *
 * ## 接口形状
 *
 * `getProjectMembers` 是**路径参数**接口（`/pm_project/pm_project/members/{id}`），
 * 返回的是**数组**（带 `user_info` 冗余），**不是**分页信封 ⇒ `res?.data ?? []`。
 *
 * ## 增删成员（issue #383）
 *
 * - **权限码**：`module_pm_project:pm_project:member:write`（**四段**）。
 *   菜单里只有「项目成员新增」一个按钮节点 ⇒ **添加与移除共用这一条码**。
 *   ⚠️ 门控口径 = **有该码才渲染按钮**（不是 disabled）：没码的角色看不到入口。
 * - 写操作路径是 `/member/add` 与 `/member/remove`（**单数**），
 *   与读列表的 `/members/{id}`（复数）**不是同一个**。
 * - 成功后**重新拉成员列表**（不本地改数组 ⇒ 与后端一致）。
 */
import { PlusOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { Alert, Button, Popconfirm, Table, type TableProps } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DictTag } from '@/components/pm/DictTag';
import MemberModalForm, {
  DEFAULT_MEMBER_ROLE,
  type MemberFormValues,
} from '@/components/pm/project/MemberModalForm';
import {
  addProjectMember,
  getProjectMembers,
  type ProjectMemberOut,
  removeProjectMember,
} from '@/services/api/pm/project';
import { readableErrorMessage } from '@/services/response';

/**
 * 成员增删的权限码（**四段**：模块:插件:实体:动作）。
 *
 * ⚠️ **别按三段式种** —— `frontend/README.md` 的 PM 菜单那节写着
 * 「项目成员那条是四段：`module_pm_project:pm_project:member:write`」。
 * 查证方式：登录后取线上 `GET /system/user/current/info` 的 `menus` 树，
 * 「项目清单 → 项目成员新增」那个按钮级节点的 `permission` 就是它。
 */
export const MEMBER_WRITE_PERMISSION = 'module_pm_project:pm_project:member:write';

/**
 * 成员页签。
 *
 * ⚠️ **要有载入指示**（issue #66）：以前请求期间表格一片空白
 * ⇒ 用户看着像「这个项目没有成员」⇒ 用 antd Table 原生的 `loading`。
 * （`loading` 与「确实没有成员」天然区分得开：前者转圈，后者显示空状态。）
 *
 * ## ⭐ **项目负责人不可移除**（issue #593）
 *
 * 人 2026-12-24 原话：「我可以增加成员，但是在该项目里面，不能删除我」
 * ⇒ 澄清：「**项目负责人是不能删除的，谁都删除不了**」
 * ⇒ ⇒ 所以判据是 **`record.user_id === ownerId`**（**项目负责人**）
 * ⇒ ⇒ **不是**「是不是当前登录用户」⇒ ⇒ 就算你是有 `member:write` 权限的别人，
 * ⇒ ⇒ **也**删不掉负责人。
 * ⇒ ⇒ 实现上：**那一行不渲染「移除」按钮**（不是 disabled）。
 */
export function MembersTab({
  projectId,
  ownerId,
}: {
  projectId: number;
  /**
   * ⭐ **项目负责人的用户 id**（issue #593）——
   * 由详情页从项目详情里取（`project.owner_id`）传进来。
   *
   * ⚠️ **不传 ⇒ 不启用「负责人不可移除」这条**（保持旧行为）。
   */
  ownerId?: number | null;
}) {
  const access = useAccess();
  /** 有没有成员增删的权限码（没有 ⇒ 两个入口都不渲染） */
  const canWrite = access.hasPermission(MEMBER_WRITE_PERMISSION);

  const [members, setMembers] = useState<ProjectMemberOut[]>([]);
  /** 请求期间为 true ⇒ 表格转圈 */
  const [loading, setLoading] = useState(true);
  /** 「添加成员」弹窗是否打开 */
  const [addOpen, setAddOpen] = useState(false);
  /** 移除失败的提示（显示在表格上方） */
  const [removeError, setRemoveError] = useState<string | null>(null);
  /** 改它就重新拉成员列表（增删成功后 +1） */
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getProjectMembers(projectId)
      .then((res) => {
        if (!cancelled) setMembers(res?.data ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadKey]);

  /** 重新拉成员列表 */
  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  /** 已在成员列表里的用户 id（候选下拉要剔掉他们） */
  const memberUserIds = useMemo(
    () =>
      members
        .map((member) => member.user_id)
        .filter((id): id is number => id != null),
    [members],
  );

  /**
   * 添加成员。
   *
   * **失败要 throw** ⇒ 弹窗里会把错误显示出来并保持打开（不静默失败）。
   */
  const handleAdd = async (values: MemberFormValues): Promise<void> => {
    if (values.user_id == null) {
      throw new Error('请选择用户');
    }
    await addProjectMember({
      project_id: projectId,
      user_id: values.user_id,
      role_code: values.role_code ?? DEFAULT_MEMBER_ROLE,
    });
    reload();
  };

  /** 移除成员（软删）—— 失败时给出可读提示，成员仍在列表里 */
  const handleRemove = async (record: ProjectMemberOut): Promise<void> => {
    if (record.user_id == null) return;
    setRemoveError(null);
    try {
      await removeProjectMember({
        project_id: projectId,
        user_id: record.user_id,
      });
      reload();
    } catch (error) {
      setRemoveError(
        readableErrorMessage(error, '移除成员失败，请稍后重试'),
      );
    }
  };

  const columns: TableProps<ProjectMemberOut>['columns'] = [
    {
      title: '成员',
      dataIndex: 'user_id',
      render: (_, record) =>
        record.user_info?.name ?? record.user_info?.username ?? '-',
    },
    {
      title: '角色',
      dataIndex: 'role_code',
      render: (_, record) =>
        record.role_code ? (
          <DictTag dictType="module_pm_project_role" value={record.role_code} />
        ) : (
          '-'
        ),
    },
    {
      title: '加入时间',
      dataIndex: 'joined_at',
      // 后端 datetime 序列化成 ISO(带 T),展示时换成空格
      render: (_, record) =>
        record.joined_at ? record.joined_at.replace('T', ' ') : '-',
    },
    // ⚠️ **没有权限码就不渲染这一列**（口径：有码才渲染，不是 disabled）
    ...(canWrite
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 100,
            render: (_: unknown, record: ProjectMemberOut) =>
              // ⭐ issue #593：**项目负责人那一行不渲染「移除」**（谁都删不了）
              ownerId != null && record.user_id === ownerId ? (
                <span
                  data-testid="member-owner-hint"
                  style={{ color: 'rgba(0, 0, 0, 0.45)', fontSize: 12 }}
                >
                  负责人
                </span>
              ) : (
                <Popconfirm
                  title="确认移除该成员?"
                  okText="移除"
                  cancelText="取消"
                  onConfirm={() => handleRemove(record)}
                >
                  <Button type="link" size="small" danger>
                    移除
                  </Button>
                </Popconfirm>
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      {canWrite ? (
        <div className="mb-3 flex justify-end">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setAddOpen(true)}
          >
            添加成员
          </Button>
        </div>
      ) : null}
      {removeError ? (
        <Alert
          type="error"
          showIcon
          title="移除成员失败"
          description={removeError}
          className="mb-3"
        />
      ) : null}
      <Table<ProjectMemberOut>
        rowKey="id"
        columns={columns}
        dataSource={members}
        loading={loading}
      />
      {canWrite ? (
        <MemberModalForm
          open={addOpen}
          onOpenChange={setAddOpen}
          onSubmit={handleAdd}
          memberUserIds={memberUserIds}
        />
      ) : null}
    </>
  );
}
