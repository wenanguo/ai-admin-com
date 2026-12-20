/**
 * PM 模块的后端路由前缀 —— **前端唯一的出处**。
 *
 * 为什么前缀是重复的两段(不要「顺手简化」回去):
 * 后端 `app/core/discover.py` 扫描 `app/plugin/module_xxx/<各层子目录>/controller.py`,
 * 先按**插件目录名**给容器路由加一段前缀(`module_pm_project` → `/pm_project`),
 * 再把 controller.py 里自己声明的 router(`prefix="/pm_project"`)挂进容器 ——
 * 最终路径是两段拼接:`/pm_project` + `/pm_project`。
 * 里程碑与任务在同一个插件目录 `module_pm_project` 下,所以是
 * `/pm_project/pm_milestone`、`/pm_project/pm_task`;
 * 风险在 `module_pm_risk` 下,所以是 `/pm_risk/pm_risk`。
 *
 * 下面四个常量与已部署后端的路径逐字对应
 * (对照 `https://www.pmdict.cn/api/v1/openapi.json` 的 paths 段),
 * 改之前先对着 openapi.json 核一遍。
 *
 * service 层与 e2e 用例都从这里拼 URL。
 * 这个 bug 的成因正是「两边各写一份字面量」:e2e 拦截的和代码请求的
 * 是同一个错 URL,于是测试全绿而线上全 404。前缀写错时,现在只可能错在
 * 这一处 —— service 层与 e2e 会一起跟着错,不会各错各的。
 */

/** 项目管理:`/pm_project/pm_project` */
export const PM_PROJECT_PREFIX = '/pm_project/pm_project';

/** 里程碑:`/pm_project/pm_milestone` */
export const PM_MILESTONE_PREFIX = '/pm_project/pm_milestone';

/** 任务:`/pm_project/pm_task` */
export const PM_TASK_PREFIX = '/pm_project/pm_task';

/** 风险:`/pm_risk/pm_risk` */
export const PM_RISK_PREFIX = '/pm_risk/pm_risk';

/**
 * 评论:`/pm_comment/pm_comment`（issue #470）
 *
 * ⚠️ 评论在**自己的插件目录** `module_pm_comment` 下（不是 `module_pm_project`）
 * ⇒ 容器前缀是 `/pm_comment` ⇒ 加上 controller 自己的 `/pm_comment` ⇒ 两段。
 */
export const PM_COMMENT_PREFIX = '/pm_comment/pm_comment';

/**
 * 会议记录:`/pm_meeting/pm_meeting`（issue #471）
 *
 * ⚠️ 会议记录在**自己的插件目录** `module_pm_meeting` 下（不是 `module_pm_project`）
 * ⇒ 容器前缀是 `/pm_meeting` ⇒ 加上 controller 自己的 `/pm_meeting` ⇒ 两段。
 */
export const PM_MEETING_PREFIX = '/pm_meeting/pm_meeting';

/**
 * 通知中心:`/pm_project/pm/notify`（issue #435）
 *
 * ⚠️ 注意**第三段是 `pm` 而不是 `pm_notify`**：
 * 后端 controller 自己的 prefix 是 `/pm/notify`（不是 `/pm_notify`）
 * ⇒ 加上容器前缀 `/pm_project` 就是三段。
 * 端点:`GET /feed`（聚合动态）· `POST /read-all`（v1 只回时间戳）。
 */
export const PM_NOTIFY_PREFIX = '/pm_project/pm/notify';

/**
 * 个人统计:`/pm_project/pm/me`（issue #435）
 *
 * ⚠️ 同上：后端 controller 的 prefix 是 `/pm/me` ⇒ 端点是 `GET /stats`。
 */
export const PM_ME_PREFIX = '/pm_project/pm/me';
