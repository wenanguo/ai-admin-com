import { PlusOutlined, RobotOutlined } from '@ant-design/icons';
import { type ProColumns, ProTable } from '@ant-design/pro-components';
import { useAccess } from '@umijs/max';
import { Alert, Button } from 'antd';
import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CRUD_PAGINATION,
  useCrudColumns,
  useCrudTable,
} from '@/components/CrudTable';
import { riskColumns } from '@/components/pm/columns/risk';
import { AiRiskSuggestionModal } from '@/components/pm/risk/AiRiskSuggestionModal';
import { ImportExportButtons } from '@/components/pm/ImportExportButtons';
import {
  RISK_DETAIL_PERMISSION,
  RiskDetailDrawer,
} from '@/components/pm/risk/RiskDetailDrawer';
import RiskModalForm from '@/components/pm/risk/RiskModalForm';
import { RiskToolbar } from '@/components/pm/risk/RiskToolbar';
import { toValueEnum } from '@/components/pm/toValueEnum';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { listProjects } from '@/services/api/pm/project';
import type {
  RiskCreateParams,
  RiskListParams,
  RiskOut,
} from '@/services/api/pm/risk';
import {
  createRisk,
  deleteRisks,
  downloadRiskTemplate,
  exportRisks,
  importRisks,
  listRisks,
  updateRisk,
} from '@/services/api/pm/risk';
import { triggerDownload } from '@/services/download';
import { toProTableRequest } from '@/services/paginate';
import RiskHeatmap, { type RiskCell } from './RiskHeatmap';
import type { RiskFilterInitial, RiskFilterValues } from './useRiskFilters';
import { useRiskFilters } from './useRiskFilters';

const requestRisks = toProTableRequest<RiskOut>(listRisks);

/** 侧载一次的上限:后端 page_size 最大 100(同 CRUD_PAGINATION) */
const SIDE_LOAD_PARAMS = {
  page_no: 1,
  page_size: 100,
  // 排序显式写出来:后端的默认排序也是 id 倒序,但写出来才能保证
  // 「侧载到的是最新的 100 条」是构造出来的,而不是后端改了默认值才知道
  order_by: JSON.stringify([{ id: 'desc' }]),
} as const;

/** 项目下拉选项(label 给人看,value 是项目 id) */
interface ProjectOption {
  label: string;
  value: number;
}

/**
 * 项目名的**侧载**。
 *
 * 风险的响应里没有 project_by,只有 project_id —— 名字要自己把项目表
 * 拉下来做映射。三条纪律(与任务页的侧载同款):
 * 1. **一次**:挂载时拉一次,不是在每行的 render 里发请求
 * 2. **查表**:列的 render 只做 Map 查表
 * 3. **降级**:拉失败只是没有名字(失败提示由请求层统一弹,这里不抛)
 *
 * ⚠️ 侧载有上限(后端 page_size 最大 100):这里取的是**最新的** 100 个项目,
 * 更早的项目在表格里只能看到 id(见 lookupProjectName)。上限**不静默**:
 * 后端的总数会带出去,页面据此给提示。
 */
function useProjectSideLoad(): {
  names: Map<number, string>;
  options: ProjectOption[];
  /** 后端一共多少个项目 */
  total: number;
} {
  const [options, setOptions] = useState<ProjectOption[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listProjects(SIDE_LOAD_PARAMS)
      .then((res) => {
        if (cancelled) return;
        const next: ProjectOption[] = [];
        for (const project of res?.data?.items ?? []) {
          if (project.id == null) continue;
          next.push({
            label: project.name ?? String(project.id),
            value: project.id,
          });
        }
        setOptions(next);
        setTotal(res?.data?.total ?? 0);
      })
      .catch(() => {
        // 失败提示由请求层统一弹,这里降级成空选项
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const names = useMemo(
    () => new Map(options.map((option) => [option.value, option.label])),
    [options],
  );

  return { names, options, total };
}

/**
 * **风险列表界面**（独立页与项目详情页共用）。
 *
 * ## 为什么抽出来
 *
 * 风险列表出现在两个地方：
 * - 菜单里的「风险」（`/pm/risk`）—— **全部项目**的风险
 * - 项目详情页的「风险」页签 —— **当前这个项目**的风险
 *
 * ⚠️ 以前这是**两个各写各的页面**：一个是「热力图 + 表格」，另一个是一个 List
 * ⇒ 用户看着像两个不同的页面，而且改一个字段要改两个地方。
 *
 * ⇒ 现在是**同一个组件**，唯一的差别是 `projectId`。
 *
 * ## 这个界面长什么样
 *
 * 上面是 5×5 **热力图**(横轴影响、纵轴概率,每格是落在该格的风险数,
 * 颜色取该格最高分对应的等级),下面是风险列表;点格子过滤列表。
 *
 * 一个特别之处:**等级是派生量** —— 后端只存 score(= 概率 × 影响),
 * 没有 level 字段,等级一律用共享件 riskLevel 现算(不在这页另写一套阈值)。
 *
 * ## 搜索与筛选（issue #295）
 *
 * 搜索与筛选收在**表格上方的工具栏**（`[🔍 搜索框] [查询] [筛选]`）
 * ⇒ ProTable 自带的查询表单**关掉**（`search={false}`）。
 * 交互约定与任务列表（#246）**一字不差**：关键词回车/点「查询」才生效 ·
 * 筛选「确定」才应用 · 「重置」立即清空 · 搜索框「×」立即清掉已生效关键词。
 *
 * ⚠️ **筛选在后端跑**（`request={requestRisks}` 是后端分页）
 *    ⇒ 已生效条件经 ProTable 的 `params` **原样**传给后端 ⇒ 参数名照
 *    `RiskListParams`（`title` / `project_id` / `category_code` / `status_code` /
 *    `owner_id`）⇒ **前端不猜 LIKE/eq · 后端不用改**。
 */

/** 风险列表界面的 props。 */
export interface RiskListViewProps {
  /**
   * 限定到某个项目。
   *
   * ⚠️ **不传 = 全部项目**（菜单里的入口）；传了 = 只看这个项目
   *    （项目详情页的「风险」页签）。
   */
  projectId?: number;
  /**
   * 当前项目的**名字**（issue #659）—— 项目详情页把它顺着 props 传下来。
   *
   * ⛔ **只用于显示**（「所属项目」那一栏显示项目名，不是裸 id）。
   */
  projectName?: string | null;
  /**
   * **嵌在项目详情页的页签里**（issue #336）。
   *
   * ⚠️ **判据是这个显式标记，不是「有没有 projectId」**——
   *    「有 projectId」不等于「在详情页里」（将来独立页若支持按项目过滤，
   *    靠 projectId 判就会**误判**）⇒ 语义要清楚 ⇒ 由详情页显式传。
   *
   * - `true` ⇒ **不套白卡**（`cardProps={false}`）⇒ 表格直接贴在详情页的
   *   Card body 里 ⇒ **页面的**左右留白 = ProLayout 18 + Card 边框 1 + Card body 12
   *   = **31px**（改之前是 18 + 1 + 24 + 24 = **67px**）。
   * - 不传（独立页 `/pm/risk`）⇒ **保持现状**（仍有白卡）。
   */
  embedded?: boolean;
  /**
   * **筛选条件的初始值**（issue #433）—— 从 URL 上解析出来的。
   *
   * ⚠️ **不传 = 不做 URL 同步**（详情页的页签里就是这个情况）。
   */
  initialFilters?: RiskFilterInitial;
  /**
   * **已生效**条件变化时回调（issue #433）⇒ 上层据此写回 URL。
   *
   * ⚠️ 只回调**已生效**的（草稿不回调）。
   */
  onAppliedChange?: (next: {
    keyword: string;
    applied: RiskFilterValues;
  }) => void;
}

/**
 * 风险列表界面。
 *
 * 骨架逻辑(操作列 / 分页)在共享脚手架 @/components/CrudTable 里,
 * 这里只留「列定义 + service 调用 + 声明式 JSX」,与其它模块同范式。
 *
 * @param props `projectId` 限定项目；不传就是全部
 */
export function RiskListView({
  projectId,
  projectName,
  embedded,
  initialFilters,
  onAppliedChange,
}: RiskListViewProps): React.ReactElement {
  const access = useAccess();

  /*
    **搜索与筛选的状态**（工具栏上的搜索框 + 筛选面板）。
    ⚠️ 关键词与筛选条件各有「草稿 / 已生效」两段：
    点「查询」/ 回车才应用关键词，点「确定」才应用筛选条件 ⇒ 见 ./useRiskFilters。
  */
  const filters = useRiskFilters({ initial: initialFilters, onAppliedChange });

  // 侧载的项目名字:一次拉,列里查表映射成名字
  const {
    names: projectNames,
    options: projectOptions,
    total: projectTotal,
  } = useProjectSideLoad();

  // 字典选项:表格标签(DictTag 内部也用它)与搜索下拉(valueEnum)共用,
  // useDictOptions 有模块级缓存,这里两个类型各只发一次请求
  const { options: categoryOptions } = useDictOptions(
    'module_pm_risk_category',
  );
  const { options: statusOptions } = useDictOptions('module_pm_risk_status');

  const categoryValueEnum = useMemo(
    () => toValueEnum(categoryOptions),
    [categoryOptions],
  );
  const statusValueEnum = useMemo(
    () => toValueEnum(statusOptions),
    [statusOptions],
  );

  /*
    **导出 / 导入 / 下载模板**（issue #434）。

    ⚠️ **导出带上的是「当前的筛选条件」**（`filters.params` + 页签限定的
    `project_id`）⇒ 导出的行 = 后端在**同一组条件**下的**全部**行
    （后端 export 走 `list_service`，不分页 ⇒ 不受前端分页影响）。
  */
  const exportParams = useMemo(
    () =>
      ({
        ...(filters.params as RiskListParams),
        ...(projectId ? { project_id: projectId } : {}),
      }) as RiskListParams,
    [filters.params, projectId],
  );

  /** 导出：后端给的 xlsx ⇒ 交给浏览器下载 */
  const handleExport = useCallback(async () => {
    triggerDownload(await exportRisks(exportParams));
  }, [exportParams]);

  /** 导入：上传文件 ⇒ 展示**后端给的**结果 */
  const handleImport = useCallback(async (file: File) => {
    const response = await importRisks(file);
    return response?.data ?? response?.msg ?? '导入完成';
  }, []);

  /** 下载模板：后端给的模板文件 */
  const handleDownloadTemplate = useCallback(async () => {
    triggerDownload(await downloadRiskTemplate());
  }, []);

  /**
   * 热力图要统计**全部**风险(不是当前页),所以单独拉一次。
   *
   * 后端 page_size 上限 100 ⇒ 超过 100 条时热力图只统计前 100 条,
   * 页面会给一条提示(与任务看板页的处理同款)。
   */
  const [allRisks, setAllRisks] = useState<RiskOut[]>([]);
  const [allTotal, setAllTotal] = useState(0);

  const loadAllRisks = useCallback(() => {
    listRisks({
      ...SIDE_LOAD_PARAMS,
      // ⚠️ 限定项目时，热力图也只统计**这个项目**的风险
      ...(projectId ? { project_id: projectId } : {}),
    })
      .then((res) => {
        setAllRisks(res?.data?.items ?? []);
        setAllTotal(res?.data?.total ?? 0);
      })
      .catch(() => {
        // 失败提示由请求层统一弹,这里降级成空热力图
      });
  }, []);

  useEffect(() => {
    loadAllRisks();
  }, [loadAllRisks]);

  /*
    ⚠️ **这个 hook 放在 `loadAllRisks` 之后**（它要把它当「批量删除成功后的回调」）
      ⇒ 早于它声明会撞上 TDZ（const 还没初始化）。
  */
  const crud = useCrudTable<RiskOut, RiskCreateParams>({
    create: createRisk,
    update: updateRisk,
    remove: deleteRisks,
    /*
      **批量删除**（issue #472）—— **可选**：不给就没有多选、也没有按钮。

      ⚠️ 权限码与**单条删除同一个**（`…:delete`）⇒ 没有它 ⇒ 按钮**整个不渲染**。
      ⚠️ 风险是**后端分页** ⇒ 刷新走默认的 `actionRef.reload()`；
        热力图统计的是**全量**风险 ⇒ 删完要重拉一次（`onDeleted`）。
    */
    batch: {
      deletePerm: 'module_pm_risk:pm_risk:delete',
      entityName: '风险',
      onDeleted: loadAllRisks,
    },
  });

  /** 热力图上选中的格子(null = 不过滤) */
  const [cell, setCell] = useState<RiskCell | null>(null);

  /*
    **「AI 给建议」弹窗**（issue #523）——

    ⚠️ **只在项目详情页的页签里有**（`projectId` 传了才有）⇒ 独立页
      （`/pm/risk` · 全部项目）**不出现**这个入口 —— AI 要的是**一个项目**的上下文。
    ⛔ 没有 `…:create` 权限 ⇒ **整个按钮不渲染**（不是 disabled）。
  */
  const [aiOpen, setAiOpen] = useState(false);
  const handleSelectCell = useCallback((next: RiskCell | null) => {
    setCell(next);
  }, []);

  const columns: ProColumns<RiskOut>[] = [
    ...riskColumns({
      statusValueEnum,
      categoryValueEnum,
      projectOptions,
      projectNames,
      /*
        ⭐ issue #683：**项目详情页签**里隐藏「所属项目」列
        （当前就在这个项目下 ⇒ 这一列冗余）；独立列表页（不传 `projectId`）**保留**。
        ⚠️ 判据用 `projectId != null`（“有没有限定项目”），**不是** `embedded`。
      */
      hideProject: projectId != null,
    }),
  ];

  /*
    **详情抽屉的状态**（issue #433）。
    ⚠️ **只存行数据** ⇒ 抽屉**打开时不请求** detail 接口。
  */
  const [detailRecord, setDetailRecord] = useState<RiskOut | undefined>(
    undefined,
  );
  const openDetail = useCallback((record: RiskOut) => {
    setDetailRecord(record);
  }, []);
  const closeDetail = useCallback(() => {
    setDetailRecord(undefined);
  }, []);

  const operationColumns = useCrudColumns<RiskOut>({
    onEdit: crud.openEdit,
    onDelete: async (record) => {
      await crud.handleDelete(record);
      // 热力图统计的是全量风险,删除后要重新拉一次
      loadAllRisks();
    },
    editPerm: 'module_pm_risk:pm_risk:update',
    deletePerm: 'module_pm_risk:pm_risk:delete',
    entityName: '风险',
    /*
      「详情」= **只读**入口（issue #433）⇒ 在「编辑」左边。
      ⚠️ **权限码用后端 detail 接口要的那个码**
        （`module_pm_risk:pm_risk:detail`）。
      ⚠️ `onDetail` 与 `detailPerm` **必须成对**给（缺一 ⇒ 按钮不渲染）。
    */
    onDetail: openDetail,
    detailPerm: RISK_DETAIL_PERMISSION,
  });

  return (
    <div className="flex flex-col gap-4">
      <RiskHeatmap
        risks={allRisks}
        selected={cell}
        onSelect={handleSelectCell}
      />
      {allTotal > allRisks.length ? (
        <Alert
          type="info"
          showIcon
          title={`热力图最多统计前 ${allRisks.length} 条风险(共 ${allTotal} 条),其余请到下面的列表里翻页查看`}
        />
      ) : null}
      {/*
        项目名的侧载也有上限:后端 page_size 最大 100,这里取的是最新的 100 个
        项目 ⇒ 更早的项目在表格里显示为 id。这条上限不静默,给一条提示。
        标题说**上限**(后端一次最多给 100 个),描述说**实际拿到几个** ——
        两句分开说才不互相打架。
      */}
      {projectTotal > projectOptions.length ? (
        <Alert
          type="info"
          showIcon
          title="项目名来自侧载列表,后端一次最多给 100 个"
          description={`后端一共 ${projectTotal} 个项目,侧载只拿到最新的 ${projectOptions.length} 个,更早的项目在表格里显示为项目 id。`}
        />
      ) : null}
      <ProTable<RiskOut>
        headerTitle="风险登记册"
        rowKey="id"
        actionRef={crud.actionRef}
        columns={[...columns, ...operationColumns]}
        request={requestRisks}
        /*
          ⚠️ **多选是可选能力**（issue #472）：勾选框（表头 + 行）由共享脚手架给
            ⇒ 四个 PM 列表**同一份**实现。
        */
        rowSelection={crud.rowSelection}
        /*
          ⚠️ **`cardProps={false}` = 不套白卡**（issue #336 · 详情页的页签）：
          ProTable 内部默认用一张 `ProCard` 包着表格 ⇒ 那张卡左右各 24px
          ⇒ 详情页里左右留白 = 18（页面容器）+ 12（Card body）+ 24（这张卡）= 54px。
          ⇒ 详情页里**不要这张卡** ⇒ 表格直接贴在 Card body 里 ⇒ 左右 30px。
          ⚠️ **独立页不传** ⇒ 保持现状（仍有白卡）⇒ 别做成全局行为。
        */
        cardProps={embedded ? false : undefined}
        // 热力图选中的格子 = 列表的过滤条件(后端就是按这两个字段等值过滤的)
        // ⚠️ **项目限定**：项目详情页的页签传了 projectId ⇒ 只看这个项目；
        //    菜单里的入口不传 ⇒ 全部项目。
        /*
          ⚠️ **两个 params 要合并**（issue #295）：
          - `filters.params` = 已生效的筛选条件（关键词 ⇒ `title`，其余 ⇒
            `project_id` / `category_code` / `status_code` / `owner_id`）
            ⇒ ProTable 会把它们合并进 `request` 的入参 ⇒ **后端收到的参数名与
            改造前完全一致**（`RiskListParams`）⇒ **后端不用改**；
          - 热力图选中的格子（`probability` / `impact`）**不许丢** ⇒ 丢了热力图
            就不再过滤列表；
          - ⚠️ **项目限定 `project_id` 写在最后** ⇒ 页签限定**优先**于筛选面板里
            选的「所属项目」⇒ 项目详情页的页签**永远只显示这个项目**的风险
            （把它写前面 ⇒ 筛选面板能把它顶掉 ⇒ 页签变成「全部项目的风险」）。
        */
        params={{
          ...filters.params,
          ...(cell
            ? { probability: cell.probability, impact: cell.impact }
            : {}),
          ...(projectId ? { project_id: projectId } : {}),
        }}
        /*
          ⚠️ **关掉 ProTable 自带的搜索表单**（issue #295）：
          搜索与筛选都收进工具栏（搜索框 + 「查询」+ 「筛选」面板）⇒ 不要那一整块表单。
          （与任务列表 / 项目列表 / 里程碑列表同一口径）
        */
        search={false}
        pagination={CRUD_PAGINATION}
        // 列多的时候横向滚动,不要把表头挤成竖排的一列字
        // (列多的时候横向滚动,不要把表头挤成竖排的一列字)
        scroll={{ x: 'max-content' }}
        // 错误提示由请求层统一弹,这里只需阻止 ProTable 把 rejection 重新抛出
        // (ProComponents v3 在 onRequestError 未定义时会 rethrow,产生未捕获的 promise rejection)
        onRequestError={() => {}}
        toolBarRender={() => [
          /*
            搜索框 + 「查询」+ 「筛选」都收在这里（见 ./RiskToolbar）。
            ⚠️ 「新增」仍在**它的右边**（工具栏右端）⇒ 位置与权限判断都没变。
          */
          <RiskToolbar
            key="toolbar"
            keyword={filters.keyword}
            onKeywordChange={filters.setKeyword}
            onQuery={filters.query}
            onClearKeyword={filters.clearKeyword}
            draft={filters.draft}
            onDraftChange={filters.setDraft}
            onApplyFilters={filters.apply}
            onResetFilters={filters.reset}
            projectOptions={projectOptions}
            categoryValueEnum={categoryValueEnum}
            statusValueEnum={statusValueEnum}
          />,
          /*
            「导出 Excel」与「导入」在**搜索/筛选的右边**、「新增」的左边
            ⇒ 四个模块**同一位置**（issue #434）。
            ⛔ 没有权限 ⇒ **整个按钮不渲染**（不是 disabled）。
          */
          <ImportExportButtons
            key="import-export"
            entityName="风险"
            exportPerm="module_pm_risk:pm_risk:export"
            importPerm="module_pm_risk:pm_risk:import"
            downloadPerm="module_pm_risk:pm_risk:download"
            onExport={handleExport}
            onImport={handleImport}
            onDownloadTemplate={handleDownloadTemplate}
            testIdPrefix="risk"
          />,
          /*
            「批量删除」（issue #472）—— **勾选后才出现**；
            没有 `:delete` 权限 ⇒ **整个按钮不渲染**。
          */
          crud.batchDeleteButton,
          /*
            **「AI 给建议」**（issue #523）—— 与「新增」同一区域（工具栏右端）。

            ⚠️ 只在**项目详情页的页签**里出现（`projectId` 传了才有）⇒
              独立页（全部项目）不给这个入口（AI 需要一个项目的上下文）。
            ⛔ 没有 `…:create` 权限 ⇒ **整个按钮不渲染**（不是 disabled）。
          */
          projectId && access.hasPermission('module_pm_risk:pm_risk:create') ? (
            <Button
              key="ai-suggest"
              data-testid="risk-ai-suggest-button"
              icon={<RobotOutlined />}
              onClick={() => setAiOpen(true)}
            >
              AI 给建议
            </Button>
          ) : null,
          <Button
            key="create"
            type="primary"
            icon={<PlusOutlined />}
            disabled={!access.hasPermission('module_pm_risk:pm_risk:create')}
            onClick={crud.openCreate}
          >
            新增
          </Button>,
        ]}
      />
      <RiskModalForm
        open={crud.modalOpen}
        record={crud.editing}
        onOpenChange={crud.closeModal}
        /*
          ⚠️ **当前项目**（issue #621）：项目详情页的「风险」页签传了 projectId
          ⇒ 弹窗**显示**「所属项目」但**不可操作**（issue #659：原先是
          「不渲染」⇒ 下面的输入框顶上来 ⇒ 行位置不固定）；
          菜单页 `/pm/risk` 不传 ⇒ 下拉框照旧显示。
        */
        projectId={projectId}
        projectName={projectName}
        onSubmit={async (values) => {
          const ok = await crud.handleSubmit(values);
          // 热力图统计的是全量风险,写操作之后要重新拉一次
          if (ok) loadAllRisks();
          return ok;
        }}
      />
      {/*
        **只读详情抽屉**（issue #433）⇒ 数据来自**列表行**，不请求 detail 接口。
      */}
      <RiskDetailDrawer
        open={detailRecord != null}
        record={detailRecord}
        onClose={closeDetail}
        projectNames={projectNames}
      />
      {/*
        **「AI 给建议」弹窗**（issue #523）——

        ⚠️ 采纳后要刷新：列表（ProTable）+ 热力图（统计的是全量风险）⇒
          两边都要重拉 ⇒ 否则新风险**看不见**。
      */}
      <AiRiskSuggestionModal
        open={aiOpen}
        projectId={projectId}
        onClose={() => setAiOpen(false)}
        onCreated={() => {
          crud.actionRef.current?.reload();
          loadAllRisks();
        }}
      />
    </div>
  );
}
