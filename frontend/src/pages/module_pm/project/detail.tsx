import { useAccess, useParams } from '@umijs/max';
import {
  Button,
  Card,
  Descriptions,
  type DescriptionsProps,
  Empty,
  Modal,
  Space,
  Spin,
  Tabs,
} from 'antd';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import AssistantChat from '@/components/pm/assistant/AssistantChat';
import { DictTag } from '@/components/pm/DictTag';
import { MyStatsCards } from '@/components/pm/MyStatsCards';
import ProjectTransitionModal, {
  PROJECT_TRANSITION_PERMISSION,
} from '@/components/pm/project/ProjectTransitionModal';
import { renderJsonTags } from '@/components/pm/JsonTags';
import {
  CommentsPanel,
  PM_COMMENT_PERMS,
} from '@/components/pm/comment/CommentsPanel';
import { MilestoneListView } from '@/components/pm/milestone/MilestoneListView';
import { MeetingListView } from '@/components/pm/meeting/MeetingListView';
import { ProgressTab } from '@/components/pm/progress/ProgressTab';
import { RiskListView } from '@/components/pm/risk/RiskListView';
import { TaskWorkspace } from '@/components/pm/task/TaskWorkspace';
import { getProjectDetail, type ProjectOut } from '@/services/api/pm/project';
import { MembersTab } from './MembersTab';

/**
 * **概览 tab**（issue #543）—— 自上而下三块：
 *
 * ① **项目基本信息**（详情接口的字段原样呈现 · 字典字段用 DictTag 转成中文标签）；
 * ② **我的统计**（issue #435 的三个框 ⇒ ⚠️ **是「我」的统计、不是本项目的统计**
 *    ⇒ 必须有小标题说明，别让人误读）；
 * ③ **进度**（issue #491 的四个指标 ⇒ ⚠️ **组件复用、不重写**
 *    ⇒ 口径仍来自 `@/components/pm/progress/health`（唯一口径实现））。
 */
function OverviewTab({
  project,
  projectId,
}: {
  project: ProjectOut;
  /** 当前项目 id（进度取数按它过滤 ⇒ 单项目口径） */
  projectId: number;
}) {
  const items: DescriptionsProps['items'] = [
    { key: 'code', label: '项目编码', children: project.code ?? '-' },
    { key: 'name', label: '项目名称', children: project.name ?? '-' },
    {
      key: 'status',
      label: '状态',
      children: project.status_code ? (
        <DictTag
          dictType="module_pm_project_status"
          value={project.status_code}
        />
      ) : (
        '-'
      ),
    },
    {
      key: 'priority',
      label: '优先级',
      children: project.priority_code ? (
        <DictTag dictType="module_pm_priority" value={project.priority_code} />
      ) : (
        '-'
      ),
    },
    {
      key: 'visibility',
      label: '可见性',
      children: project.visibility_code ? (
        <DictTag
          dictType="module_pm_visibility"
          value={project.visibility_code}
        />
      ) : (
        '-'
      ),
    },
    {
      key: 'owner',
      label: '负责人',
      children: project.owner_by?.name ?? '-',
    },
    {
      key: 'plan',
      label: '计划区间',
      children: dateRange(project.start_date, project.due_date),
    },
    { key: 'tags', label: '标签', children: renderJsonTags(project.tags) },
    {
      key: 'description',
      label: '描述',
      children: project.description ?? '-',
    },
    {
      key: 'created',
      label: '创建时间',
      children: project.created_time ?? '-',
    },
    {
      key: 'updated',
      label: '更新时间',
      children: project.updated_time ?? '-',
    },
  ];

  return (
    /*
      ⚠️ **上间距 16px**（issue #578）——

      人 2026-12-24 原话：「项目详情 的概览部分，页面内容跟上面标签页贴得太近了，
      文字都顶着最上面了，加一个间隔」⇒ ⇒ **只给概览**加这一条上间距。

      ⛔ **不动 `Tabs` 的 `styles={{ header: { marginBottom: 0 } }}`**
        （issue #346 收掉页签栏下方空白带的口径不变）
      ⛔ **不动其余六个页签**（间隔只加在概览这一处）。
    */
    <div data-testid="pm-overview-tab" style={{ paddingTop: 16 }}>
      {/* ① 项目基本信息 */}
      <Descriptions column={{ xs: 1, md: 2, xl: 3 }} items={items} />

      {/*
        ② **我的统计**（issue #435 ⇒ issue #543 从「页签之上」搬进「概览」）。

        ⚠️ **它是「我」的统计、不是「这个项目」的统计**（数据源是 `meStats`
          ⇒ 我名下的任务）⇒ ⇒ 所以这里**必须有小标题与一句说明**
          ⇒ ⇒ 别让人把它误读成项目维度的数据。

        ⚠️ `ai_used` 后端恒为 0 ⇒ 照常显示这张卡（说明在 MyStatsCards 里）。
      */}
      <section
        data-testid="pm-overview-my-stats"
        style={{ marginTop: 16 }}
      >
        <div
          data-testid="pm-overview-my-stats-title"
          style={{ fontSize: 14, fontWeight: 600 }}
        >
          我的统计
        </div>
        <div
          data-testid="pm-overview-my-stats-note"
          style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
        >
          这是我个人的统计（我名下的任务），不是本项目的统计。
        </div>
        <MyStatsCards />
      </section>

      {/*
        ③ **进度**（issue #491 ⇒ issue #543 从「进度」页签搬进「概览」）。

        ⚠️ **组件复用、不重写** ⇒ 四个指标的口径与文案一字未改
          ⇒ ⇒ 口径仍全部来自 `@/components/pm/progress/health`
          ⇒ ⇒ 仓里**不许出现第二份算法**（守卫 `progress-health-single-source.static.cjs` 盯着）。
      */}
      <section data-testid="pm-overview-progress" style={{ marginTop: 16 }}>
        <div
          data-testid="pm-overview-progress-title"
          style={{ fontSize: 14, fontWeight: 600 }}
        >
          进度
        </div>
        <ProgressTab projectId={projectId} embedded />
      </section>
    </div>
  );
}

/** 日期区间的展示:两个日期中缀一个 ~,空值用占位符 */
function dateRange(start?: string | null, end?: string | null): string {
  return `${start ?? '-'} ~ ${end ?? '-'}`;
}

/**
 * 项目详情页 —— 路由 /pm/project/:id(菜单里没有这一项,从列表页进)。
 *
 * 七个 tab:概览/里程碑/任务/风险/评论/会议记录/成员。
 * ⚠️ issue #543：「进度」页签**已删** ⇒ 它的内容并进「概览」（页签 8 → 7）。
 * antd Tabs 默认懒挂载:面板首次激活才渲染 ⇒ 各 tab 的数据在首次
 * 打开时才拉,进页面只发 detail 一个业务请求;切走的面板保持挂载,
 * 切回不重拉
 */
const ProjectDetail: React.FC = () => {
  // 项目 id 是路径参数(umi 路由占位符 :id)
  const params = useParams<{ id: string }>();
  const projectId = Number(params?.id);
  const validId = Number.isInteger(projectId) && projectId > 0;

  const [project, setProject] = useState<ProjectOut | null>(null);
  const [loading, setLoading] = useState(true);

  /*
    **推进状态**（issue #436）。
    ⚠️ **权限码与 `update` 是两个码** ⇒ 「能编辑项目」**不等于**「能推进状态」。
    ⚠️ 没有这个码 ⇒ **整个按钮不渲染**（不是 disabled）⇒ 与两个列表视图同一口径。
  */
  const access = useAccess();
  const canTransition = access.hasPermission(PROJECT_TRANSITION_PERMISSION);
  /*
    **「评论」页签的权限门控**（issue #493）——

    ⛔ 没有 `module_pm_comment:pm_comment:query` ⇒ **页签整个不渲染**
    （不是 disabled）⇒ ⇒ 不给一个点开是空白的页签。
  */
  const canQueryComments = access.hasPermission(PM_COMMENT_PERMS.query);
  const [transitionOpen, setTransitionOpen] = useState(false);
  /*
    **「问本项目」弹窗**（issue #524）——

    ⭐ **入口不依赖侧边栏**（侧边栏没有 AI 入口 ⇒ 菜单由后端下发）
      ⇒ ⇒ 项目详情页自带一个按钮 ⇒ 直接带上 `project_id`。
    ⚠️ 弹窗里的对话**只在内存里** ⇒ 关掉就没了（⛔ 本版不做会话持久化）。
  */
  const [assistantOpen, setAssistantOpen] = useState(false);

  /** 重新拉一次详情（推进成功后刷新页面自己的 state） */
  const reloadDetail = useCallback(() => {
    if (!validId) return;
    getProjectDetail(projectId)
      .then((res) => {
        setProject(res?.data ?? null);
      })
      .catch(() => {
        // 失败提示由请求层统一弹,这里保持现有内容
      });
  }, [projectId, validId]);

  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    setLoading(true);
    // 失败提示由请求层统一弹,这里落地成空态
    getProjectDetail(projectId)
      .then((res) => {
        if (cancelled) return;
        setProject(res?.data ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, validId]);

  if (!validId) {
    return (
      <Card>
        <Empty description="无效的项目 ID" />
      </Card>
    );
  }

  return (
    <>
      <Card
        title={
        <Space size="middle" wrap>
          <span>{project?.name ?? (loading ? '加载中…' : '项目详情')}</span>
          {project?.code ? <span>编码 {project.code}</span> : null}
          {/*
            ⚠️ 这里**曾经**有一个「← 工作台」回链（issue #490 ⇒ #539 改指 home 页）——
              **issue #560 把它删了**（人 2026-12-24 的需求「把项目详情页里面的 工作台的链接删除」）
              ⇒ ⇒ 标题栏只留「项目名 + 编码」，不再有回链。
              ⇒ ⇒ 「工作台」入口仍在 **ProjectListView 的工具栏**里（那一处不动）。
          */}
        </Space>
      }
      /*
        ⚠️ **页签内容区四周的留白收窄**（issue #336 · 人拍板的方案「乙」）：

        - **上**：12px（#247 特意收窄的那一处 ⇒ 值不变）
        - **左 / 右 / 下**：24 → **12**（#247 时代只动了「上面」这一处，
          左右与下方还是 24 ⇒ 页签内容区四周的留白太大 ⇒ 这次一起收）

        ⚠️ **实测的间距账**（issue #336 · playwright 量出来的，改前 → 改后）：
          详情页左右 = ProLayout 页面容器 **18** + Card 边框 **1** + 本层 Card body **12**
                    + 页签里**不再套白卡**（0）= **31px**（改前 67px · ≤ 32px ✅）
          独立页左右 = ProLayout **18** + ProTable 的 ProCard **24** = **42px**（**不变**）
          详情页底部 = 页面容器 **16** + Card 边框 **1** + Card body **12** = **29px**（改前 57px）

        ⚠️ 本层**只管这个页面** ⇒ 全站的 18px（ProLayout 页面容器）不许动。
      */
      styles={{ body: { padding: 12 } }}
      extra={
        <Space size="small">
          {project?.status_code ? (
            <DictTag
              dictType="module_pm_project_status"
              value={project.status_code}
            />
          ) : null}
          {project?.priority_code ? (
            <DictTag
              dictType="module_pm_priority"
              value={project.priority_code}
            />
          ) : null}
          {/*
            **「推进状态」入口**（issue #436）——
            与状态/优先级标签**同一区域**（Card 的 extra 区）。
            ⚠️ 没有 `module_pm_project:pm_project:transition` 权限
              ⇒ **整个按钮不渲染**（不是 disabled）。
            ⚠️ 失败提示由**弹窗自己**弹 ⇒ 这里不再弹一次。
          */}
          {canTransition ? (
            <Button size="small" onClick={() => setTransitionOpen(true)}>
              推进状态
            </Button>
          ) : null}
          {/*
            **「问本项目」入口**（issue #524）——

            ⭐ **不依赖侧边栏**（侧边栏没有 AI 菜单 ⇒ 那是后端仓的事）
              ⇒ ⇒ 项目详情页自带一个入口 ⇒ 带上 `project_id` 打开项目助理。
            ⚠️ 与「推进状态」同一个区域（Card 的 extra 区）。
          */}
          <Button
            size="small"
            data-testid="pm-project-ask-assistant"
            onClick={() => setAssistantOpen(true)}
          >
            问本项目
          </Button>
        </Space>
      }
    >
      <Tabs
        /*
          ⚠️ **收掉页签栏与内容之间那条空白带**（issue #346）：

          - antd 6 的 `.ant-tabs-nav`（页签栏）自带 **`margin: 0 0 16px 0`**
            ⇒ 页签栏与它下方的内容之间**天然有一条 16px 的空白带**；
          - antd 给「Card 里的 Tabs」还有一层 `--ant-card-tabs-margin-bottom`（负值）
            ⇒ **两层 margin 会叠加**（Tabs 是 flex 列容器 ⇒ 子项 margin 不折叠）
            ⇒ ⇒ 必须**一起看净效果**（别改成负间距、也别反而更大）。

          ⇒ 用 antd 6 的**语义化样式 prop**（`styles.header` = 页签栏那块）
            **精确收掉这一条** ⇒ **不写全局 CSS 覆盖 `.ant-tabs-nav`**
            （那会影响全站所有页面的 Tabs）。
        */
        styles={{ header: { marginBottom: 0 } }}
        items={[
          {
            /*
              **「概览」页签**（issue #543）——

              ⚠️ **「进度」页签已删**（页签 8 → 7）⇒ 它的内容并进这里
                ⇒ ⇒ 概览自上而下 = 项目基本信息 · **我的统计** · **进度**。
              ⛔ **其余六个页签的内容与顺序一字不动**。
            */
            key: 'overview',
            label: '概览',
            children: loading ? (
              <Spin />
            ) : project ? (
              <OverviewTab project={project} projectId={projectId} />
            ) : (
              <Empty description="项目不存在或已被删除" />
            ),
          },
          {
            key: 'milestones',
            label: '里程碑',
            /*
              ⚠️ **`embedded`**（issue #336）：页签里**不套白卡**
              ⇒ 表格直接贴在 Card body 里（左右留白 12px，而不是再套 24px）。
              ⇒ 独立页（`/pm/milestone`）**不传** ⇒ 保持现状（仍有白卡）。
            */
            children: <MilestoneListView projectId={projectId} embedded />,
          },
          {
            key: 'tasks',
            label: '任务',
            children: <TaskWorkspace projectId={projectId} embedded />,
          },
          {
            key: 'risks',
            label: '风险',
            children: <RiskListView projectId={projectId} embedded />,
          },
          ...(canQueryComments
            ? [
                {
                  /*
                    **「评论」页签**（issue #493）——

                    ⭐ 项目级的评论（`target_type_code='project'` + `target_id=项目 id`）
                      ⇒ 面板用**通用**的 `CommentsPanel`（与任务侧同一份实现）。

                    ⚠️ **插在「风险」之后、「会议记录」之前**（对齐原型里「风险 → 评论」
                      的相对次序）⇒ 既有页签的 key 与顺序**一字不动**（只插入）。

                    ⚠️ **形态与其它页签一致**：`embedded` ⇒ 不套白卡，直接贴在
                      Card body 里。
                  */
                  key: 'comments',
                  label: '评论',
                  children: (
                    <CommentsPanel
                      embedded
                      targetTypeCode="project"
                      targetId={projectId}
                    />
                  ),
                },
              ]
            : []),
          {
            /*
              **「会议记录」页签**（issue #471）——

              会议记录**天然有 `project_id`** ⇒ 挂在项目详情页是最自然的落点
              ⇒ ⇒ 不用后端加菜单 ⇒ 纯前端。

              ⚠️ 权限门控在 `MeetingListView` 里做（没有 `…:query` 权限
                ⇒ 页签里是**空态提示**，不是白屏）。
            */
            key: 'meetings',
            label: '会议记录',
            children: <MeetingListView projectId={projectId} embedded />,
          },
          {
            key: 'members',
            label: '成员',
            children: (
              // ⭐ issue #593：把**项目负责人 id** 传进去
              //    ⇒ 负责人那一行**不渲染「移除」**（谁都删不了）
              <MembersTab
                projectId={projectId}
                ownerId={project?.owner_id ?? null}
              />
            ),
          },
        ]}
      />
      </Card>
      {/*
        **推进状态弹窗**（issue #436）——
        ✅ 成功 ⇒ 重新拉详情（`getProjectDetail`）⇒ 页面顶部的状态标签立刻是新的。
      */}
      <ProjectTransitionModal
        open={transitionOpen}
        record={project ?? undefined}
        onOpenChange={setTransitionOpen}
        onSuccess={() => {
          reloadDetail();
        }}
      />
      {/*
        **「问本项目」弹窗**（issue #524）——

        ⭐ **直接带 `project_id`** ⇒ 项目助理自己去取数（只用现有 list 端点）。
        ⚠️ 对话**不落盘** ⇒ 关闭即清空（⛔ 本版不做会话持久化 ⇒ 界面上有写明）。
      */}
      <Modal
        open={assistantOpen}
        title="问本项目"
        footer={null}
        width={720}
        onCancel={() => setAssistantOpen(false)}
      >
        <AssistantChat
          projectId={projectId}
          projectName={project?.name ?? null}
        />
      </Modal>
    </>
  );
};

export default ProjectDetail;
