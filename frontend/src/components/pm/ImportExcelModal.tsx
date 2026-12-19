import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { Alert, Button, Modal, Upload } from 'antd';
import type { UploadFile } from 'antd';
import { useState } from 'react';
import { readableErrorMessage } from '@/services/response';

/**
 * **导入弹窗**（issue #434）—— 四个模块（任务/里程碑/项目/风险）共用同一个。
 *
 * ## 弹窗里有什么
 *
 * 1. 「**下载模板**」按钮 ⇒ 下载**后端给的**模板文件（前端不拼模板）
 * 2. 上传区（只收 `.xlsx`）⇒ 选文件
 * 3. 确认 ⇒ 上传 ⇒ **展示后端返回的导入结果**
 *
 * ## 为什么模板按钮在弹窗里而不是工具栏上
 *
 * 工具栏是**一行**（搜索 + 筛选 + 导出 + 导入 + 新增）⇒ 再加一个「下载模板」
 * 就把那一行塞满了 ⇒ 模板只是「导入」的前置步骤 ⇒ 放进**同一个弹窗**里
 * （一个按钮链：不会导入 ⇒ 先下模板）。
 *
 * ## 前端**不做**字段校验 / 预检
 *
 * ⚠️ **字段映射由后端定**（后端 `batch_import_service(update_support=True)`）
 *    ⇒ 前端只管「上传 + 展示后端返回的结果」
 *    ⇒ 成功/失败条数或明细**原样显示后端给的那句话**，前端不自己算。
 */
export interface ImportExcelModalProps {
  /** 弹窗开着吗 */
  open: boolean;
  /** 关掉弹窗（父组件管 `open`） */
  onClose(): void;
  /** 实体名（「任务」/「里程碑」/「项目」/「风险」）—— 标题与文案 */
  entityName: string;
  /** 上传：把文件交给后端 ⇒ 返回**后端给的**结果文案 */
  onImport(file: File): Promise<string>;
  /** 下载模板（后端给的模板文件） */
  onDownloadTemplate(): Promise<void>;
  /** 有没有「下载模板」的权限（**没有 ⇒ 那个按钮不渲染**） */
  canDownloadTemplate: boolean;
}

export function ImportExcelModal(props: ImportExcelModalProps) {
  const {
    open,
    onClose,
    entityName,
    onImport,
    onDownloadTemplate,
    canDownloadTemplate,
  } = props;

  /** 选中的文件（还没上传） */
  const [file, setFile] = useState<File | undefined>(undefined);
  /** 后端返回的导入结果（有值 ⇒ 弹窗进入「看结果」状态） */
  const [result, setResult] = useState<string | undefined>(undefined);
  /** 导入中 */
  const [submitting, setSubmitting] = useState(false);
  /** 下载模板中 */
  const [downloading, setDownloading] = useState(false);

  /** 关掉 ⇒ 把上一次的选文件与结果都清掉（下次打开是干净的） */
  const handleClose = () => {
    setFile(undefined);
    setResult(undefined);
    onClose();
  };

  /** 选文件（**不自动上传** ⇒ 上传时机由人点「导入」决定） */
  const handleSelect = (selected: File) => {
    setFile(selected);
    setResult(undefined);
  };

  /** 上传 ⇒ 把**后端返回的结果**显示出来 */
  const handleImport = async () => {
    if (!file) return;
    setSubmitting(true);
    try {
      setResult(await onImport(file));
    } catch (error) {
      // 请求层已经把错误弹过一次了 ⇒ 弹窗里再留一句人话
      setResult(readableErrorMessage(error, '导入失败，请稍后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  /** 下载模板 */
  const handleDownload = async () => {
    setDownloading(true);
    try {
      await onDownloadTemplate();
    } finally {
      setDownloading(false);
    }
  };

  /** antd 的文件列表（受控）—— 只放选中的那一个 */
  const fileList: UploadFile[] = file
    ? [{ uid: 'import-excel-file', name: file.name, status: 'done' }]
    : [];

  return (
    <Modal
      open={open}
      title={`导入${entityName}`}
      onCancel={handleClose}
      onOk={result ? handleClose : handleImport}
      okText={result ? '关闭' : '导入'}
      cancelText="取消"
      confirmLoading={submitting}
      // 没选文件时「导入」点不动（后端要的是一个 .xlsx）
      okButtonProps={{ disabled: !result && !file }}
      destroyOnHidden
      data-testid="import-excel-modal"
    >
      {/*
        「下载模板」在弹窗**顶部** ⇒ 它是导入的前置步骤（不会导入 ⇒ 先下模板）。
        ⛔ **没有下载权限 ⇒ 整个按钮不渲染**（不是 disabled）。
      */}
      {canDownloadTemplate ? (
        <Button
          data-testid="import-template-button"
          icon={<DownloadOutlined />}
          loading={downloading}
          onClick={handleDownload}
        >
          下载模板
        </Button>
      ) : null}
      <Upload.Dragger
        accept=".xlsx"
        maxCount={1}
        // ⛔ 返回 false ⇒ **不自动上传**（上传由「导入」按钮触发）
        beforeUpload={(selected) => {
          handleSelect(selected);
          return false;
        }}
        fileList={fileList}
        onRemove={() => {
          setFile(undefined);
          return true;
        }}
        data-testid="import-excel-upload"
        style={{ marginTop: 16 }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">点击或拖拽 .xlsx 文件到此处</p>
        <p className="ant-upload-hint">
          只能选 Excel 文件（.xlsx）—— 字段怎么对应由后端说了算
        </p>
      </Upload.Dragger>
      {/* 后端返回的导入结果 ⇒ 原样显示（成功/失败条数或明细） */}
      {result ? (
        <Alert
          style={{ marginTop: 16 }}
          type="success"
          showIcon
          title="导入结果"
          description={result}
          data-testid="import-excel-result"
        />
      ) : null}
    </Modal>
  );
}
