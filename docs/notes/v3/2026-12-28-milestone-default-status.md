# 里程碑弹窗：新增默认状态「未开始」+ 描述挪到最后一行（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #642 · PR #649
- **一句话**：里程碑弹窗（`MilestoneModalForm`）两处 ⇒ ① **新增**时「状态」下拉**预选「未开始」**（字典码 `upcoming`，用户可改；**编辑时用记录原值**）② 「里程碑描述」字段**挪到最后一项**（在「显示排序」之后 · 字段本身一字不改）。

## 状态

**已合并**（PR #649 · issue #642 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 里程碑弹窗新增默认状态「未开始」+ 描述挪到最后` | `frontend/src/components/pm/milestone/MilestoneModalForm.tsx`：新增常量 `DEFAULT_NEW_STATUS = 'upcoming'`；`initialValues.status_code` 由 `ruleEngineStatus ? undefined : currentStatus` 改成 `ruleEngineStatus ? undefined : (currentStatus ?? (record?.id ? undefined : DEFAULT_NEW_STATUS))`（**新增**才用默认值 · **编辑**用记录原值）⇒ 「里程碑描述」`ProFormTextArea` 从「所属项目」之后挪到 `sort_order`（显示排序）之后（字段本身 · label · `colProps={{ span: 24 }}` · `rows: 3` **一字不改**） |
| 同上 | `frontend/src/components/pm/milestone/MilestoneModalForm.test.tsx`：新增 `describe('里程碑弹窗：新增默认状态「未开始」+ 描述挪到最后（issue #642）')` 3 条 —— 新增时预选「未开始」且**不点下拉也能提交 `status_code='upcoming'`** · 编辑时显示记录原值「进行中」· 「里程碑描述」是最后一项 |
| 同上 | `frontend/e2e/pm-milestone.spec.ts`：新增一条 e2e（新增时状态下拉预选「未开始」+ 「里程碑描述」是最后一个表单项） |

**下一步（具体到文件与命令）**：

```
本单已完结。若要接着做同族的「风险弹窗默认值 + 描述挪到最后」（issue #644）：
  1. 抄 MilestoneModalForm.tsx 这两处改法（默认值只在「新增」态生效；编辑用记录原值）
  2. 抄 MilestoneModalForm.test.tsx 的新 describe（含「默认值进提交体」那条）
  3. e2e 抄 pm-milestone.spec.ts 里那条（预选值 + 最后一项）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **默认值只对「新增」生效**（判据用 `record?.id` 有没有值，不是「`currentStatus` 为空」） | issue 的验收标准写死「**编辑**时状态显示记录原值（**不被默认值覆盖**）」⇒ 判据必须区分**新增 / 编辑**两种态；若只用「`currentStatus` 为空」⇒ 一条**没有状态字段的旧记录**在编辑时会被塞进 `upcoming` ⇒ 提交体把服务端状态改掉了（后端是整对象 PUT） | 编辑一条状态为空的记录 ⇒ 静默改成「未开始」 |
| **默认值写成模块级常量 `DEFAULT_NEW_STATUS`**（不是内联字面量） | 字典码只在一个出处 ⇒ 以后字典改码只改一处；单测与 e2e 也引用同一口径 | 内联字面量散落多处 ⇒ 改码漏改 |
| **描述字段只挪位置，内容与校验一字不改** | issue 明确「只是**位置**变了」⇒ 保留 `rows: 3` / `colProps={{ span: 24 }}` / label 文案 ⇒ 已有断言与 e2e 一律不用改 | 顺手改了 rows 之类 ⇒ 超出 issue 范围，且布局断言会被带偏 |
| **「描述在最后」用「表单项**顺序**」断言**（不是「有没有这个字段」）** | 只断言「存在」⇒ 挪回原位也照样绿 ⇒ 钉不住需求 | 需求回退无人察觉 |
| **不新增 static 守卫** | issue 的验收标准是「static 守卫**如有**涉及字段顺序的断言**同步改**钉新口径」⇒ 实查 `scripts/e2e/modal-form-layout.static.cjs` **没有**任何字段顺序断言 ⇒ 无需改；本单的行为由**单测 + 浏览器 e2e** 两条钉住 | — |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/milestone/MilestoneModalForm.test.tsx   # 12 passed
npx playwright test e2e/pm-milestone.spec.ts                              # 14 passed
npm run lint                                                                # biome + tsc
cd .. && npm run e2e:static                                                 # 43 个脚本全绿
```

## 坑与提醒

- ⚠️ **antd v6 的单选下拉把选中项渲染成 `.ant-select-content-value`**（**不是**老版本的 `.ant-select-selection-item`）⇒ 断言「预选了什么」要用前者（老类名在本仓查得到的是**多选** chip 的 `.ant-select-selection-item-content`）。
- ⚠️ **worktree 里 `node_modules` 若是 junction ⇒ `npm run build`（utoopack）会报 1065 个 `Module not found`**（vitest 却正常）⇒ utoopack 解析不过 Windows junction ⇒ **在 worktree 里跑 e2e 前先删掉 junction、真装一份**（`cmd /c rmdir node_modules` + `npm ci`，约几分钟）；主 checkout 的 `dist` 不能顶替（那是别的代码的产物）。
- 📌 **范围外的发现**：整仓前端单测里 `frontend/src/pages/module_system/role/PermissionModal.test.tsx` 仍是**已知 flaky**（#517 / #193 记过）—— 本单整仓连跑时它红了一次、单独跑绿 ⇒ 与本单无关，未处理。
