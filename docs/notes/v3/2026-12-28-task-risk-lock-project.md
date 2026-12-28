# 项目详情页签里的任务/风险弹窗：隐藏「所属项目」下拉框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #621 · PR #631（已合并 · squash 提交 `6d6db2fc`）
- **一句话**：**项目详情页**的「任务」页签 / 「风险」页签里，新增 / 修改**任务**和**风险**都**不渲染**「所属项目」下拉框（默认就是当前项目）⇒ `project_id` 自动用当前项目（新增）/ 记录自身的项目（编辑）并随提交发出；菜单页 `/pm/task` · `/pm/risk`（不传 `projectId`）**照旧显示**下拉框，行为不变。

人 2026-12-24 原话：「新增/修改任务，新增/修改风险也是一样的逻辑，在项目详情页里面，默认就是当前项目，不应该再进行选择所属项目」。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `6d6db2fc`；PR #631 · issue #621 已随之关闭）。

⚠️ **期间 CI 的 e2e 红过一次**：`task-form-defaults.spec.ts` 里 #365 那条「详情页签里『所属项目』显示当前项目」的断言 —— 它的口径**已被 #621 覆盖**（详情页签里压根没有这个下拉框）⇒ 那条断言改成「**没有**『所属项目』这一项」，其余（类型 / 状态 / 优先级 / 负责人 / 预估工时 / 评审人）**一个字没动**。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `302ce3d4` | `frontend/src/components/pm/task/TaskModalForm.tsx`：新增 `lockProject = projectId != null`；为真时**不渲染**「所属项目」`ProFormSelect`（不是 disabled，不加只读提示文字）；`fixedProjectId = record?.project_id ?? projectId` 用于 `onFinish` 里补 `project_id`（整对象 PUT / Create 都必填它 ⇒ 不补就 422） |
| `302ce3d4` | `frontend/src/components/pm/risk/RiskModalForm.tsx`：同款（新增 `projectId?: number` prop + `lockProject` + `fixedProjectId` + 隐藏下拉框 + `initialValues.project_id` + 提交补 `project_id`） |
| `302ce3d4` | `frontend/src/components/pm/risk/RiskListView.tsx`：`<RiskModalForm … projectId={projectId} />`（任务侧 `TaskListView` / `TaskGantt` **本来就传了** `projectId` ⇒ 只差弹窗里的隐藏逻辑） |
| `302ce3d4` | **新单测** `frontend/src/components/pm/risk/RiskModalForm.test.tsx`（6 条）：详情模式新增/编辑无下拉框 · 详情模式提交带当前 / 记录自身的 `project_id` · 菜单模式仍有下拉框且必填校验不变 · 菜单模式编辑回显项目名 |
| `302ce3d4` | `frontend/src/components/pm/task/TaskModalForm.test.tsx`：新增「项目详情页签隐藏「所属项目」（issue #621）」一组（6 条）；**改**了 #365 那条「新增时：所属项目默认是「当前项目」」⇒ 现在详情模式下**没有这个下拉框**（判据从「预填」改成「隐藏 + 自动用当前项目」） |
| `302ce3d4` | **新守卫** `scripts/e2e/modal-project-lock.static.cjs`（22 项）：隐藏判据 · 提交补 `project_id` · 编辑用记录自身的 · 列表接线 · **菜单页不受影响** · 后端契约零改动 |
| `302ce3d4` · `c1815e65` | 本 note + `docs/notes/INDEX.md` 一行 + e2e 那条断言跟着 #621 改 |

**下一步（具体到文件与命令）**：

```
以后还有「某字段在项目详情页签里默认锁定」的需求时：
  1. 弹窗接 projectId?: number，用 `projectId != null` 作判据（不是 embedded）
  2. 隐藏字段后记得在 onFinish 里补回必填值（否则后端 422）
  3. 单测直接渲染弹窗（RiskModalForm.test.tsx 是可抄的模板），
     列表接线交给 scripts/e2e/modal-project-lock.static.cjs 钉
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **隐藏判据用 `projectId != null`**（不是 `embedded`） | 与 **#618 里程碑**同款口径（同一个需求、同一批单）⇒ 两处行为一致；`embedded` 管的是**布局**（不套白卡 · #336），`projectId` 管的是「当前是哪个项目」⇒ 两件事分开。菜单页永远不传 `projectId`、详情页签永远传 ⇒ 在本仓实际等价 | 用 `embedded` 判 ⇒ 任务/风险侧与里程碑侧口径分裂，以后回想不起为什么 |
| **不渲染（而不是 disabled）** | issue 明确「不渲染下拉框」+「不加只读提示文字」 | 渲染成 disabled ⇒ 仍然占一行、跟需求不符 |
| **提交时在 `onFinish` 里补 `project_id`**（`lockProject && fixedProjectId != null` 才补） | 字段不渲染 ⇒ 表单值里没有它 ⇒ 后端 Create / 整对象 PUT 都必填 `project_id` ⇒ 不补就 422。⚠️ **只在 `lockProject` 时补**：菜单页用户在下拉里选的 `project_id` 不许被覆盖 | 无条件补 ⇒ 菜单页编辑时改了所属项目会被静默改回旧值 |
| **编辑用 `record?.project_id ?? projectId`**（记录自身优先） | 记录自身的 `project_id` 是事实；`projectId` 只是兜底 | 只用 `projectId` ⇒ 跨项目场景（若有）会改错项目 |
| **任务弹窗里依赖 `project_id` 的字段（里程碑 / 父任务候选）一个都没动** | 隐藏的是**下拉框**，不是「项目这个概念」⇒ 里程碑候选仍按当前项目拉（`dependencies={['project_id']}` + `request` 里带 `project_id`）⇒ 用户在详情页签里照样能选本项目的里程碑 | 一并隐藏那些字段 ⇒ 详情页签里没法选里程碑/父任务（功能倒退） |
| **任务的 `initialValues.project_id` 照旧**（`toFormValues` / `defaultFormValues`） | `defaultFormValues` 已经在铺 `project_id: params.projectId`（#365）⇒ 详情模式新增时表单里本来就有这个值 ⇒ `ProFormDependency` 拿得到 ⇒ 候选下拉正常 | 改成不铺 ⇒ `dependencies` 拿不到 `project_id` ⇒ 里程碑候选空 |
| **风险弹窗的 `initialValues.project_id` 改成 `fixedProjectId`** | 风险弹窗原来**新增时压根不预填** `project_id`（只有编辑才有）⇒ 详情模式新增必须显式铺上当前项目，否则 `ProFormDependency` 之类拿不到 | 不铺 ⇒ 详情模式新增时表单里没有项目值 |
| **菜单页的「所属项目」下拉框保留远程搜索 / 必填校验** | issue 明确「菜单页照旧」⇒ 一个字都不动 | 顺手统一 ⇒ 菜单页用户没法选项目（功能倒退） |

## 怎么验

```bash
cd frontend

# ① 单测（任务弹窗 + 风险弹窗）
npx vitest run src/components/pm/task/TaskModalForm.test.tsx    # 36 passed
npx vitest run src/components/pm/risk/RiskModalForm.test.tsx     # 6 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/modal-project-lock.static.cjs          # 22 项
npm run e2e:static                                                # 42 个脚本全绿
```

实测（2026-12-28 本机）：

- ① `TaskModalForm.test.tsx` 36 passed · `RiskModalForm.test.tsx` 6 passed
- ② `lint`（Biome + tsc）无 error（10 条既有告警）
- ③ `modal-project-lock.static.cjs` 22 项 · `e2e:static` 42 个脚本全绿
- ④ 整仓单测 **1335 passed**（串行跑；⚠️ 见「坑」第 1 条）

## 坑与提醒

1. ⚠️ **别并行跑两个 vitest 实例**（比如一边在主 checkout 跑全量、一边在工作区跑单文件）⇒ 抢 CPU ⇒ 既有 flaky（`PermissionModal`）随机红。工作区跑完再跑主 checkout 的基线。
2. ⚠️ **antd v6 的下拉要 pointer 事件打开**（DOM 层的 `.click()` 打不开）；且**同时只能有一个可见下拉面板** ⇒ 断言候选时只认**最后一个** `.ant-select-dropdown:not(.ant-select-dropdown-hidden)`（多个下拉候选文案可能一样，风险弹窗的「概率 / 影响」都是 1-5 ⇒ 点错面板会选到另一个下拉的同名候选）。
3. ⚠️ **antd 的 id 是 nanoid 拼的**（首字符是数字 ⇒ 不是合法 CSS 选择器）⇒ 单测里写值要用原生 setter + `input` 事件（`RiskModalForm.test.tsx` 的 `setInputValue`），别用 `userEvent.type`。
4. ⚠️ **`ProFormSelect` 要等 `request` 回来才渲染 `.ant-select`** ⇒ 断言前先 `vi.waitFor` 等下拉出现。
5. ⛔ **不要动**菜单页（`/pm/task` · `/pm/risk`）的行为 · 后端 · 列表列 / 筛选 / 详情抽屉（issue #621 的「不做」栏）。
6. ⚠️ 工作区的 `frontend/node_modules` 是指向主 checkout 的 junction ⇒ utoopack 解析不过 ⇒ 本地要跑浏览器 e2e 得**在主 checkout 里 build + 跑 playwright**（把改动源文件拷过去跑完再 `git checkout --` 还原），或等 CI 跑（同 #618 记的坑）。

## 关联

- issue #621（本次）· #618（里程碑弹窗同款口径）· #365（任务弹窗默认值 / `projectId` 预填）· #336（`embedded` 不套白卡）
