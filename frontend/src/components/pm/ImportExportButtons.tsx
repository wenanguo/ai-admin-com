import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import { useAccess } from '@umijs/max';
import { Button } from 'antd';
import { useState } from 'react';
import { ImportExcelModal } from './ImportExcelModal';

/**
 * **工具栏上的「导出 Excel」与「导入」两个按钮**（issue #434）。
 *
 * 四个模块（任务/里程碑/项目/风险）**共用这一个组件** ⇒
 * 位置、文案、权限门控、弹窗结构**逐字一致**（改一处四个模块一起改）。
 *
 * ## 位置与文案（四个模块统一）
 *
 * 工具栏那一行：`[搜索 + 筛选] [导出 Excel] [导入] [新增]`
 * ⇒ 「新增」（primary）仍在**最右**，位置没变。
 *
 * ## 权限门控
 *
 * ⛔ **没有权限 ⇒ 整个按钮不渲染**（不是 disabled）——
 *   「禁用但看得见」等于告诉用户「这个功能存在，只是你用不了」⇒ 不如不出现。
 *   - 导出：`<模块>:export`
 *   - 导入：`<模块>:import`
 *   - 下载模板（在弹窗里）：`<模块>:download`
 */
export interface ImportExportButtonsProps {
  /** 实体名（「任务」/「里程碑」/「项目」/「风险」）—— 弹窗标题 */
  entityName: string;
  /** 导出的权限码 */
  exportPerm: string;
  /** 导入的权限码 */
  importPerm: string;
  /** 下载模板的权限码 */
  downloadPerm: string;
  /** 导出：把后端给的 xlsx 下载下来 */
  onExport(): Promise<void>;
  /** 导入：上传文件 ⇒ 返回**后端给的**结果文案 */
  onImport(file: File): Promise<string>;
  /** 下载模板（后端给的模板文件） */
  onDownloadTemplate(): Promise<void>;
  /** `data-testid` 的前缀（task / milestone / project / risk） */
  testIdPrefix: string;
}

export function ImportExportButtons(props: ImportExportButtonsProps) {
  const {
    entityName,
    exportPerm,
    importPerm,
    downloadPerm,
    onExport,
    onImport,
    onDownloadTemplate,
    testIdPrefix,
  } = props;

  const access = useAccess();
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const canExport = access.hasPermission(exportPerm);
  const canImport = access.hasPermission(importPerm);
  const canDownloadTemplate = access.hasPermission(downloadPerm);

  /** 导出：拿到后端给的 xlsx ⇒ 交给浏览器下载 */
  const handleExport = async () => {
    setExporting(true);
    try {
      await onExport();
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      {canExport ? (
        <Button
          data-testid={`${testIdPrefix}-export-button`}
          icon={<DownloadOutlined />}
          loading={exporting}
          onClick={handleExport}
        >
          导出 Excel
        </Button>
      ) : null}
      {canImport ? (
        <Button
          data-testid={`${testIdPrefix}-import-button`}
          icon={<UploadOutlined />}
          onClick={() => setImportOpen(true)}
        >
          导入
        </Button>
      ) : null}
      <ImportExcelModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        entityName={entityName}
        onImport={onImport}
        onDownloadTemplate={onDownloadTemplate}
        canDownloadTemplate={canDownloadTemplate}
      />
    </>
  );
}
