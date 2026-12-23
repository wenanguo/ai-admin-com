# AI 拆任务：一句话 ⇒ 可编辑任务草稿 ⇒ 采纳后用现有端点建任务（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #522 · PR #536
- **一句话**：在任务详情抽屉里加一个「AI 拆任务」按钮 ⇒ 输入一句话 + 当前项目上下文 ⇒ 调 `/ai-api/chat/structured`（`schema: 'tasks'`）⇒ 结果展示为**可编辑、可勾选**的草稿行 ⇒ 只把**勾选的**行用**现有** `createTask` 落库（⛔ 不加任何后端接口）。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `22db114`；PR #536 · issue #522 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `db3e82f` | `frontend/src/components/pm/task/AiTaskSplitModal.tsx`：弹窗 + 纯函数（映射 / 匹配 / 组装 / 解析 / 上下文） |
| `db3e82f` | `frontend/src/components/pm/task/TaskDetailDrawer.tsx`：入口按钮（权限门控） |
| `db3e82f` | 单测 `AiTaskSplitModal.test.tsx`（15 条）+ `TaskDetailDrawer.test.tsx`（2 条权限用例）+ 既有测试的 mock 补齐 |
| `5379825` | 去 React Doctor 警告（Set 查找 / 单次 reduce / allSettled 并发创建）+ 测试点击改非 force 等稳定 |
| `db6f95a` | 交接笔记（含 #522 验收口径与坑） |

**下一步（具体到文件与命令）**：

```
① 后续能力单（#523–#526）沿用同一套：ai/src/schemas/<能力>.mjs 登记 ⇒ 前端一个弹窗 + 纯函数 + 单测
② 若要让「采纳后列表自动刷新」：TaskDetailDrawer 接 onCreated ⇒ 由具体视图决定是否重取列表（本单未接）
```

---

## 一、交互与数据流

```
任务详情抽屉（只读）
  └─ 有 `module_pm_project:pm_task:create` 权限且 record.project_id 有值
      ⇒ 显示按钮「AI 拆任务」（data-testid="task-ai-split-button"）
      ⇒ 打开 AiTaskSplitModal（open=false 时组件 return null ⇒ 不挂载任何 hook）
      输入一句话 ⇒ 点「拆解」
        ⇒ 并行：
           ① fetch('/ai-api/chat/structured', { message: 输入 + 上下文, schema: 'tasks' })
           ② listUsers({ page_no: 1, page_size: 100 })（失败吞掉 ⇒ 负责人留空）
        ⇒ parseAiTasks(payload.data)：校验 tasks[]（缺字段/类型不对/空标题 ⇒ 抛错）
        ⇒ 每行映射字典线上码 → EditableTaskRow[]（默认全勾选）
      用户在行内改标题 / 说明 / 类型 / 优先级 / 估时，或取消勾选
      点「采纳并创建（N 条）」
        ⇒ buildSelectedPayloads：只取 selected 的行 ⇒ Promise.allSettled(payloads.map(createTask))
        ⇒ 成功 ⇒ message.success('已创建 N 条任务') + onCreated?.(created) + onClose()
        ⇒ 部分失败 ⇒ 提示「已创建 X 条，…创建失败：…」（按 fulfilled 条数如实统计）
```

## 二、字段映射（⭐ 本单最容易做错的地方）

| 模型给的 | 落库的 | 规则 |
| -------- | ------ | ---- |
| `type: 'feature' / 'bug' / …` | `type_code` | ⛔ 不直接用英文名 ⇒ `mapTypeCode` 按候选表（feature → bug → ops → research → spike）在**真实字典选项**里找 ⇒ 找不到退到 `feature` ⇒ 字典为空也退 `feature`。类型下拉展示的是**字典标签**（功能 / 缺陷），提交的是字典线上码 |
| `priority: 'low' / 'medium' / 'high'` | `priority_code` | `mapPriorityCode`：low→P3 · medium→P2 · high→P1（各带备选链，字典缺档依次取；字典为空时兜底 P1/P2/P3） |
| `assignee_hint: '张三'` | `assignee_id` | **只做名字匹配**（精确 name / username ⇒ 再模糊包含）⇒ 匹配到真实用户才填 id ⇒ **匹配不到 `null`**。⛔ 绝不把 hint 当 id；用户列表拉不到也 `null` |
| `estimate_hours` | `estimate_hours` | 数值直传；`null` 允许 |
| `labels: ['后端']` | `labels` | 过滤空白后 `JSON.stringify`；空数组 ⇒ `null` |
| `dependencies: ['前置任务']` | **不提交** | 后端没有任务依赖字段/端点（#499 B14–B17 在后端仓）⇒ 界面只显示为提示 Tag「依赖（仅提示）：…」⇒ 不造接口 |

**后端 NOT NULL 三列**（`createTask` 必须带齐，否则 500/校验失败）：

- `reporter_id` = 当前登录用户 `currentUser.id`；拿不到 ⇒ 「采纳并创建」禁用（提示先登录）
- `sort_order: 0`
- `created_via_code: 'manual'`（本单没有 AI 创建枚举值 ⇒ 与手工新建一致）

`status_code` 默认 `'todo'`（按字典里存在的线上码校正，缺失退 `'todo'`）。
`project_id` / `parent_id` 来自抽屉里的任务快照（`record.project_id` · `record.id`）。

## 三、失败路径（统一口径：**失败就零落库**）

| 情况 | 表现 |
| ---- | ---- |
| 输入为空 | 前端直接提示「请先输入一句话」⇒ 不发请求 |
| 服务不可用 / 非 2xx / `ok:false` | 显示 `AI 拆任务失败：<error>` ⇒ 无草稿行、创建按钮不可点 |
| 返回的不是 JSON（如生产 SPA fallback 的 HTML） | 显示「AI 服务未就绪或返回的不是 JSON」 |
| schema 不合规（`tasks` 缺失 / 标题空 / 估时非数字 / `labels` 非数组 / `dependencies` 非数组） | 显示「返回格式不合规：…」 |
| 用户列表拉不到 | 不阻断 ⇒ 负责人全部留空（`assignee_id: null`） |
| 拿不到当前登录用户 | 不阻断拆解 ⇒ 但「采纳并创建」禁用（不能缺 `reporter_id`） |
| 一条都不勾选 / 全是空标题 | 「采纳并创建」禁用 / 提示 ⇒ 不调 `createTask` |
| 批量创建部分失败 | 提示「已创建 X 条，…创建失败：…」（不静默吞错；已建的不回滚 —— 后端无批量事务端点） |

## 四、决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| 入口权限用 `module_pm_project:pm_task:create`（不是 `…:detail`） | 拆出来的任务要走 create 端点 ⇒ 没 create 权限 ⇒ 按钮**不渲染**（不是 disabled、不是点了报错）。与 `CommentEntry` / `CrudTable`「缺一不渲染」一致 | 只有 detail 没有 create 的角色看不到入口（符合预期） |
| 弹窗组件 **在 `open=false` 时 `return null`**，而不是一直挂载 Modal 用 `open` 控制 | 关闭态不挂载 `useModel` / 字典 hook ⇒ 既有只读抽屉测试（「输入框数为 0」）**不需要加任何 mock** 就原样通过 | 每次打开重建弹窗状态（草稿不保留 ⇒ 关闭即丢弃，符合预期） |
| ⛔ 不加任何后端端点，落库只用现有 `createTask` | issue 明确边界；后端仓在后端仓改 | 没有批量事务；没有 dependencies 字段 ⇒ 只能提示 |
| `type/priority` 必须映射到字典线上码 | 后端按字典校验；模型吐的是英文词 | 字典配置变了 ⇒ 映射候选链会兜底到字典第一个选项（不会提交非法码） |
| `assignee_hint` 仅名字匹配 | 模型会给姓名，不是用户 id；直接填会 500/挂错人 | 同名/模糊匹配可能匹配错人 ⇒ 匹配逻辑精确名优先，模糊仅作兜底；界面显示匹配到谁 |
| `dependencies` 只展示不提交 | 后端无字段/端点 | 用户需手工建依赖（与 #499 后端清单一致） |
| 测试用 `data-testid` 查 DOM；点击用「先 `expect.element().toBeEnabled()` 再非 force `userEvent.click`」 | 本仓既有测试用 `force: true` 是为了避开 actionability 等待，但本轮实测：`force` 跳过稳定性检查 ⇒ antd Modal 入场动画期间按坐标点击**偶发点空**（表现为错误提示节点不存在 / 勾选框没变）⇒ 非 force 点击会等元素稳定后再点，更可靠 | 若某处非 force 真被遮挡再局部 `force`；testid 改名要同步测试 |

## 五、静态守卫 / 契约

- 浏览器只走相对路径 `/ai-api/chat/structured` ⇒ `scripts/e2e/ai-no-direct-backend.static.cjs` 正向 + 负向断言照样通过（本单未新增直连字面量）。
- `schema` 只传 id `'tasks'`（⛔ 不内联 schema）⇒ `scripts/e2e/ai-structured-schema.static.cjs` 的「schema 唯一出处」不受影响。
- 既有只读抽屉守卫 `scripts/e2e/task-detail-drawer.static.cjs` 通过（AI 入口是按钮，不是输入控件）。
- 真模型实跑：`node scripts/e2e/ai-structured-service.cjs`（在已有 `ai/node_modules` 的主 checkout 跑）⇒ 真模型按 `tasks` schema 返回并通过校验 ⇒ 422 拦截不合规输出 ⇒ 验收通过。

## 六、怎么验

```bash
cd frontend
npx vitest run src/components/pm/task/AiTaskSplitModal.test.tsx
npx vitest run src/components/pm/task/TaskDetailDrawer.test.tsx src/components/pm/task/TaskBoard.test.tsx
npm run lint
cd .. && npm run e2e:static
```

## 七、坑与提醒

- ⚠️ **既有测试的 `vi.mock('@/services/api/pm/task', …)` 是「白名单」式**：只写了自己用到的导出 ⇒ 新组件 import 了 `createTask` ⇒ 抽屉/看板等测试文件里要补上 `createTask: vi.fn()`，否则点开弹窗会报「does not provide an export named」。
- ⚠️ **antd 的 `Checkbox` / `Select` 在 414 宽视口下弹窗会缩到 `calc(100vw - 32px)`** ⇒ 行内控件可能很窄。测试里先等目标节点出现/可用，再用**非 force** `userEvent.click`（Playwright 会等元素稳定 ⇒ 不会在 Modal 入场动画期间点空）；不要照抄既有测试的 `force: true` 点击，本轮实测它偶发不触发。
- ⚠️ 本文件单跑 ~6–8s（连跑 7 次全绿）；整目录并行时既有 `useContentHeight.test.tsx` 的「滚动祖先变小」会偶发红（与本单无关）。
- ⚠️ **`useDictOptions` 的模块级缓存没有 TTL** ⇒ 测试 `beforeEach` 要调 `clearDictOptionsCache()`（已在 `AiTaskSplitModal.test.tsx` 里做）。
- ⚠️ **`testTimeout` 为 15s**；整仓并行跑时单文件可能变慢 ⇒ 本文件单独跑 ~6s、三个文件一起跑 ~6-17s ⇒ 等待预算用仓库惯例 `{ timeout: 10_000 }`，不要加长 testTimeout。
- ⚠️ 在**新 worktree** 里跑 `npm run tsc` 前要先 `npx max setup` 生成 `.umi` 类型，否则会报一堆 `@umijs/max has no exported member`（不是代码错）。

## 八、范围外的发现

- 📌 目前采纳后**不会自动刷新列表**（`onCreated` 未接线）⇒ 新建任务要手工刷新才出现在任务列表。是否接线留给后续需要的人（要改各视图的取数状态，属额外范围）。
- 📌 后端仓仍没有任务依赖端点（#499 B14–B17）⇒ `dependencies` 只能提示；一旦后端有了，把 `buildSelectedPayloads` 里加一个字段即可。
