# 【设计】五个弹窗的「候选就绪门」（issue #691）

> **这是设计，不是实现** —— issue #691 的规模定「中」，按流程先出短设计再动手。
> 实现留给下一棒（步骤见「怎么落地」一节）。
>
> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标（复述 issue）

任务 / 里程碑 / 风险 / 项目 / 会议这五个弹窗：**候选数据（字典 + 负责人 + 父任务 + 所属项目 / 里程碑）全部加载完成之前，只显示载入态，不渲染表单** ⇒ 打开弹窗时不再出现「先显示 id / 线上码、几秒后才变成中文」的两段式显示。

## 状态

**设计已出，实现未开始**（issue #691 仍 `in-progress`）。

## ⭐ 根因（已在代码里核对过）

| 弹窗 | 现在的「就绪门」 | 漏在门外的候选（先显示线上码 / id 的那些） |
| ---- | ---------------- | -------------------------------------------- |
| **任务** | ✅ 有一半：`formReady = !optionsLoading && !reporterMissing`（`TaskModalForm.tsx:514-515`）⇒ 门开时渲染 `<Spin tip="正在加载项目与里程碑…" />`（`:866`）且「确定」`disabled={!formReady}`（`:538`） | **状态 / 类型 / 优先级**（`request={toProSelectRequest(...)}` ⇒ 先显示 `in_progress`）· **负责人**（先显示 id）· **父任务** |
| **里程碑** | ❌ 没有 | 状态 · 所属项目（id） |
| **风险** | ❌ 没有 | 分类 / 状态 · 负责人（id）· 所属项目（id） |
| **项目** | ❌ 没有 | 状态 / 优先级 / 可见性 · 负责人（id） |
| **会议** | ❌ 没有 | 状态 |

⇒ antd `Select` 在「有值、但还没有匹配的 option」时**默认就把原始值显示出来** ⇒ 候选到达后换成中文 ⇒ 就是主人看到的那一幕。

## 设计

### ① 共用的「候选就绪」聚合 hook（新增）

`frontend/src/components/pm/useFormCandidatesReady.ts`：

```ts
export type CandidateSpec =
  | { kind: 'dict'; dictType: string }
  | { kind: 'users' }
  | { kind: 'projects' }
  | { kind: 'milestones'; projectId?: number }
  | { kind: 'tasks'; projectId?: number };

/** 输出：ready（全部首屏候选都回来了 —— 成功或失败都算「回来了」） */
export function useFormCandidatesReady(specs: CandidateSpec[]): {
  ready: boolean;
};
```

**关键点 1：`ready` 的语义是「都**回来了**」，不是「都**成功**」** ⇒ 候选失败 ⇒ `ready` 仍为 true ⇒ 表单照常渲染（值可能显示为线上码 / id）⇒ **不会永远转圈**。

**关键点 2：失败兜底沿用 `useDictOptions` 的口径**（warn + 空选项、不抛异常）⇒ 不许因为候选失败就白屏或卡死；**「确定」按钮不许因为加载失败被禁用**。

### ② ⭐ 不许双请求：候选首屏请求要**共享缓存**

- **字典**：已有**模块级缓存**（`useDictOptions` / `toProSelectRequest` 共用 `fetchDictOptions`，见 `useDictOptions.ts`）⇒ 预加载字典**不会**多发请求 ⇒ 弹窗里可以继续用 `request={toProSelectRequest(type)}`（它命中同一个缓存）。
- **远程候选**（负责人 / 项目 / 里程碑 / 父任务）：**没有**这层缓存 ⇒ ⚠️「预加载 + `request`」= **双请求** ⇒ 必须解决。

⇒ **方案：新增一个「首屏候选缓存」**（与字典缓存同款，**模块级、无 TTL**）：

```ts
// frontend/src/components/pm/candidateFirstPage.ts
const cache = new Map<string, Promise<Option[]>>();
/** 首屏（无关键词）走缓存；有关键词 ⇒ 直接打网络（远程搜索照旧） */
export function fetchFirstPage<T>(
  key: string,                       // 例如 'users' / 'milestones:7'
  fetcher: (params: { keyWords?: string }) => Promise<T[]>,
): Promise<T[]>;
```

⇒ 弹窗里的 `request={...}` **改成也走 `fetchFirstPage`** ⇒ 预加载与 Select 挂载时**共用同一个 Promise** ⇒ **同一类候选只发一次首屏请求**（远程搜索仍打网络）。

⚠️ **缓存 key 必须带上会变的东西**：
- 里程碑候选依赖**所选项目** ⇒ key = `milestones:<projectId>`
- 父任务候选依赖**所选项目** ⇒ key = `tasks:<projectId>`
- 负责人 / 项目本身不带参数 ⇒ key = `users` / `projects`

⚠️ **缓存的 TTL**：字典缓存是**无 TTL**（约定：字典极少变化）⇒ 远程候选（用户列表）**无 TTL 会显示过期数据**（新建的用户短时间内看不到）⇒ **建议给远程候选一个短 TTL（如 30s）** ⇒ 待拍板（见「待拍板」）。

### ③ 五个弹窗的接法（每个都一模一样）

```tsx
const { ready } = useFormCandidatesReady([
  { kind: 'dict', dictType: 'module_pm_task_status' },
  { kind: 'dict', dictType: 'module_pm_task_type' },
  { kind: 'dict', dictType: 'module_pm_priority' },
  { kind: 'users' },
  { kind: 'projects' },
]);

return (
  <ModalForm ...>
    {ready ? (
      <> …字段… </>
    ) : (
      <Spin tip="正在加载候选项…" />   // ⛔ 不渲染任何字段
    )}
  </ModalForm>
);
```

- **任务弹窗**：把现有的 `formReady` **扩成聚合门**（现在是 `!optionsLoading && !reporterMissing` ⇒ 加上 `&& candidatesReady`）。
- **里程碑 / 风险 / 项目 / 会议**：各自接同一个 hook（它们**现在完全没有门**）。
- ⚠️ **载入态期间弹窗仍可关闭**（右上角关闭 / ESC 都有效）⇒ 门只是「不渲染字段」，**不是** `disabled` 整个弹窗。
- ⚠️ **「确定」按钮**：现在任务弹窗是 `disabled={!formReady}` ⇒ 新口径下**只在「还没回来」时禁用**；**候选失败 ⇒ 不禁用**（仍可提交）。

### ④ 不许引入的副作用（逐条对照）

| 副作用 | 怎么保证 |
| ------ | -------- |
| **双请求** | 预加载与 Select 的 `request` 共用 `fetchFirstPage` 的同一个 Promise（字典共用 `fetchDictOptions`）⇒ 同一类候选**一次**首屏请求 |
| **请求次数比改造前多** | 改造前每个候选一次首屏请求 ⇒ 改造后**同样一次**（缓存命中） |
| **详情页锁定的「所属项目」回归** | 锁定场景（#659 / #621）下那个 Select **根本不渲染** ⇒ 它的候选**不必预加载**（`{ kind: 'projects' }` 只在**不锁定**时才列进 specs） |
| **新增 / 编辑两种模式** | 门与模式无关 ⇒ 两种模式都适用（编辑态才有「已保存的值」⇒ 才有闪烁问题） |
| **字段 / 栅格 / 校验 / 提交载荷** | 本单**只管「什么时候渲染表单」** ⇒ 其它一律不动 |

## 怎么落地（下一棒的执行顺序）

1. 新增 `candidateFirstPage.ts`（首屏缓存）+ `useFormCandidatesReady.ts`（聚合门）—— **先写这两个的纯单测**。
2. 改**任务弹窗**（它已有一半的门 ⇒ 改动最小 ⇒ 先拿它验证整条链路）。
3. 改**会议弹窗**（只有一个字典候选 ⇒ 最简单 ⇒ 顺带验证「失败不转圈」）。
4. 改**里程碑 / 风险 / 项目**三个弹窗。
5. **静态守卫**（新增 `scripts/e2e/modal-candidates-ready.static.cjs`）：钉住
   - 五个弹窗**都**引入了共用的就绪 hook；
   - 五个弹窗**都**有「载入态分支」（`Spin` / 载入态文案）；
   - ⛔ 五个弹窗**没有**自己各写一套候选预加载（不许第二份口径）。
6. **e2e**：打开弹窗 ⇒ 先出现载入态 ⇒ 候选到齐后字段显示中文（**不是**线上码 / id）。

## 怎么验（实现之后）

```bash
cd frontend
npx vitest run src/components/pm/task/TaskModalForm.test.tsx     # 候选到齐前是载入态
npx vitest run src/components/pm/useFormCandidatesReady.test.ts   # 新 hook 的纯单测
npm run lint
cd .. && npm run e2e:static                                        # 新守卫
```

## 待拍板（两个点，建议找需求侧确认）

1. **远程候选缓存的 TTL**：无 TTL（与字典同款）还是短 TTL（如 30s）？⇒ 无 TTL 的风险是「新建的用户短时间内看不到」；短 TTL 的代价是多一点点复杂度。
2. **「载入态」的文案**：五个弹窗**统一一句**（如「正在加载候选项…」）还是各写各的？⇒ 建议统一（一句常量）。

## 坑与提醒

- ⚠️ **antd `Select` 在「有值、无匹配 option」时会把原始值显示出来** ⇒ 这就是闪烁的机制 ⇒ 门必须**在字段渲染之前**关着（不是「字段渲染了但先空着」）。
- ⚠️ **`useDictOptions` 的字典缓存无 TTL**（`useDictOptions.ts` 的注释写明「字典极少变化，缓存与模块同生命周期」）⇒ 字典侧**不会**双请求。
- ⚠️ **远程候选没有缓存** ⇒ 这是「不许双请求」这条真正要解决的地方（不是字典）。
- ⚠️ 本仓文件是 **CRLF 行尾** ⇒ 用脚本改文件时字符串要带 `\r\n`（否则静默不生效）。
