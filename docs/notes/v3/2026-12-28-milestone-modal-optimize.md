# 里程碑弹窗：名称放左 / 所属项目放右同排 + 项目详情页签里隐藏所属项目下拉框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #618 · PR #624
- **一句话**：里程碑弹窗（`MilestoneModalForm`）两处优化 ⇒ ① 字段顺序对调：**里程碑名称在左、所属项目紧跟右边**（同一行）② **项目详情「里程碑」页签**（`MilestoneListView` 传了 `projectId`）里**新增 / 编辑都不渲染「所属项目」下拉框**，`project_id` 自动用当前项目 / 记录自身的项目并随提交发出；菜单页 `/pm/milestone`（不传 `projectId`）照旧显示。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `93013088`；PR #624 · issue #618 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `c843802` | `frontend/src/components/pm/milestone/MilestoneModalForm.tsx`：`name`（里程碑名称）挪到 `project_id`（所属项目）之前（同一行左右格对调）；新增 `projectId?: number` prop；`lockProject = projectId != null` 时**不渲染**「所属项目」`ProFormSelect`（不是 disabled，不加只读提示文字）；`fixedProjectId = record?.project_id ?? projectId` 用于 `initialValues.project_id` 与提交时补 `project_id`（`lockProject && fixedProjectId != null` 才补 —— 菜单页不覆盖用户选的） |
| `c843802` | `frontend/src/components/pm/milestone/MilestoneListView.tsx`：`<MilestoneModalForm … projectId={projectId} />` 把 `projectId` 传下去 |
| `c843802` | **新单测** `frontend/src/components/pm/milestone/MilestoneModalForm.test.tsx`（5 条）：字段顺序（名称在所属项目之前且紧挨着）· 详情模式新增无下拉且提交带当前 `project_id` · 详情模式编辑无下拉且提交带记录自身 `project_id` · 菜单模式仍有下拉且必填校验不变 · 菜单模式编辑回显项目名 |
| `c843802` | `frontend/src/components/pm/milestone/MilestoneListView.test.tsx`：新增 `MilestoneListView · 弹窗的所属项目（issue #618）` 两条（传 `projectId` ⇒ 新增弹窗无「所属项目」；不传 ⇒ 仍有） |
| `c843802` | `scripts/e2e/modal-form-layout.static.cjs`：新增第 ⑧ 组 8 条断言（label 有名称/所属项目 · 名称在所属项目之前 · 接 `projectId` prop · `lockProject ? null : (` 隐藏 · 隐藏时补 `project_id` · 不加只读提示文字 · 列表把 `projectId` 传给弹窗）⇒ 71 → 79 项 |
| `c843802` | 本 note + `docs/notes/INDEX.md` |

**下一步（具体到文件与命令）**：

```
以后还有「某字段在项目详情页签里默认锁定」的需求时：
  1. 弹窗接 projectId?: number，用 `projectId != null` 作判据（不是 embedded）
  2. 隐藏字段后记得在提交时补回必填值（否则后端 422）
  3. 单测直接渲染弹窗（MilestoneModalForm.test.tsx 是可抄的模板），
     列表接线测试放 MilestoneListView.test.tsx
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **隐藏「所属项目」的判据用 `projectId != null`**（不是 `embedded`） | issue #618 的语义就是「`MilestoneListView` 传了 `projectId` ⇒ 项目详情页签视角」；`MilestoneListView` 里注释写的「判据是显式 `embedded`」管的是**布局**（不套白卡 · #336）⇒ 两件事分开：`embedded` = 布局，`projectId` = 哪个项目。且菜单页永远不传 `projectId`、详情页签永远传 ⇒ 两者在本仓实际等价，但 `projectId` 语义更直接（弹窗要知道的是「当前是哪个项目」） | 用 `embedded` 判 ⇒ 以后别处想复用「锁定项目」但不要 embedded 布局时就得再加 prop |
| **不渲染（而不是 disabled）** | issue 明确「不渲染下拉框」+「不加只读提示文字」 | 渲染成 disabled ⇒ 仍然占一行、跟需求不符 |
| **提交时在 `onFinish` 里补 `project_id`**（`lockProject && fixedProjectId != null` 才补） | 字段不渲染 ⇒ 表单值里没有它 ⇒ 后端 Create / 整对象 PUT 都必填 `project_id`。⚠️ **只在 `lockProject` 时补**：菜单页模式用户在下拉里选的 `project_id` 不许被 `record.project_id` 覆盖 | 无条件补 ⇒ 菜单页编辑时改了所属项目会被静默改回旧值 |
| **编辑用 `record?.project_id ?? projectId`**（记录自身优先） | 记录自身的 `project_id` 是事实；`projectId` 只是兜底（防止极端情况 record 里没带） | 只用 `projectId` ⇒ 跨项目场景（若有）会改错项目 |
| **字段顺序靠「先渲染的在左」**（两列 `colProps={{ span: 12 }}` 栅格） | 弹窗本来就是 `grid` + 两列 ⇒ 把 `ProFormText name="name"` 挪到 `ProFormSelect name="project_id"` 前面即可，不动 `width={920}` / `colProps` | 改列数 ⇒ 会踩 `modal-form-layout.static.cjs` 的既有断言 |
| **单测新建 `MilestoneModalForm.test.tsx`**（不在列表测试里硬塞） | 弹窗自己的行为（顺序 / 隐藏 / 提交载荷）直接渲染弹窗最稳；`MilestoneListView.test.tsx` 只钉「列表把 projectId 真的传下去了」这条接线 | 全塞列表测试 ⇒ 要过整张表 + 分页 + 权限，慢且脆 |

## 怎么验

```bash
cd frontend

# ① 单测（弹窗 + 列表）
npx vitest run src/components/pm/milestone/MilestoneModalForm.test.tsx   # 5 passed
npx vitest run src/components/pm/milestone/MilestoneListView.test.tsx    # 19 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/modal-form-layout.static.cjs                   # 79 项
npm run e2e:static                                                        # 41 个脚本全绿

# ④ 浏览器 e2e（需 build；playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/pm-milestone.spec.ts e2e/pm-project.spec.ts   # 40 passed
```

实测（2026-12-28 本机）：

- ① `MilestoneModalForm.test.tsx` 5 passed（连跑 3 次全绿）；`MilestoneListView.test.tsx` 19 passed
- ② `lint`（Biome + tsc）无 error（10 条既有告警）
- ③ `modal-form-layout.static.cjs` 79 项 · `e2e:static` 41 个脚本全绿
- ④ `pm-milestone.spec.ts` + `pm-project.spec.ts` **40 passed**
- ⚠️ 整仓单测并行跑时偶发既有 flaky（`ProjectTransitionModal` / AI 风险建议那条，与本单无关，单跑即绿）

## 坑与提醒

1. ⚠️ **工作区的 `frontend/node_modules` 是指向主 checkout 的 junction** ⇒ utoopack 解析不过 ⇒ 本地要跑 e2e：**在主 checkout 里 build + 跑 playwright**（把 2 个改动源文件拷过去跑完再 `git checkout --` 还原），或等 CI 跑。同 #578 / #609 记的坑。
2. ⚠️ **`userEvent.type` 在弹窗里会炸**：antd 的 `Form` id 是 nanoid 拼的（首字符是数字）⇒ 不是合法 CSS 选择器 ⇒ 在单测里写输入框值要用原生 setter + `input` 事件（见 `MilestoneModalForm.test.tsx` 的 `setInputValue`）。
3. ⚠️ **antd v6 的下拉 / 日期面板要用 pointer 事件打开**：DOM 层的 `.click()` 打不开下拉 ⇒ 单测里派发 `pointerdown` + `mousedown` + `click`；日期面板有多个时取**最后一个可见的**（`visiblePickerToday()`）。
4. ⚠️ **`ProFormSelect` 是字典 / 远程候选回来才渲染 `.ant-select`** ⇒ 断言前先 `vi.waitFor` 等 `.ant-select` 出现（`formItem('状态')?.querySelector('.ant-select')`）。
5. ⛔ 不要动里程碑列表的列 / 展开子表 / 筛选 / 详情抽屉（issue #618 的「不做」栏）。
6. ⚠️ **本 PR 的 CI e2e 曾红一次**（`user-management.spec.ts` 的 `page.waitForLoadState('networkidle')` 30s 超时）—— 与本单**无关**（里程碑弹窗没碰那个页面），同一 PR 的另一条 e2e run 是绿的 ⇒ 重跑即绿（`gh run rerun <runId> --failed`）。**下次看到 e2e 红先看是哪条用例**，别直接当自己的锅。
7. ⚠️ **别并行跑两个 vitest 实例**（比如一边在主 checkout 跑全量、一边在工作区跑单文件）⇒ 抢 CPU ⇒ 既有 flaky（`PermissionModal`）随机红。工作区跑完再跑主 checkout 的基线。

## 关联

- issue #618（本次）· #336（`embedded` 不套白卡）· #312（四弹窗布局守卫）
