import {
  CloseOutlined,
  LinkOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { Settings as LayoutSettings } from '@ant-design/pro-components';
import { SettingDrawer } from '@ant-design/pro-components';
import type { RequestConfig, RunTimeLayoutConfig } from '@umijs/max';
import { getIntl, history, Link } from '@umijs/max';
import { App, Button } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import React from 'react';

import { fetchCurrentUser } from '@/auth/session';
import {
  AppMessageBridge,
  AvatarDropdown,
  ErrorBoundary,
  LangDropdown,
  OfflineBanner,
  VersionDropdown,
} from '@/components';
import { NotifyBell } from '@/components/notify/NotifyBell';
import type { BackendMenu } from '@/menu/adapter';
import {
  buildHomeMenuItem,
  buildMenuItems,
  collectPaths,
  collectPermissions,
  collectRedirects,
  collectRouteIcons,
  HOME_MENU_PATH,
} from '@/menu/adapter';
import type { UserOut } from '@/services/api/system/types';
import { API_BASE_URL } from '@/services/http';
import defaultSettings from '../config/defaultSettings';
import routes from '../config/routes';
import { errorConfig } from './requestErrorConfig';

// Initialize dayjs plugins globally
dayjs.extend(relativeTime);

const isDev = process.env.NODE_ENV === 'development';
const loginPath = '/user/login';
/**
 * 不需要登录态的**前端路由**(不是接口路径)。
 * 免鉴权的接口清单在 `@/services/http` 的 `AUTH_FREE_API_PATHS`。
 */
const authFreePaths = [loginPath, '/user/register', '/user/register-result'];

/** 与后端用户信息绑定的初始状态片段 */
export interface UserState {
  currentUser?: UserOut;
  menus?: BackendMenu[];
  permissions?: string[];
}

/**
 * @see https://umijs.org/docs/api/runtime-config#getinitialstate
 */
export async function getInitialState(): Promise<
  UserState & {
    settings?: Partial<LayoutSettings>;
    fetchUserInfo?: () => Promise<UserState | undefined>;
    settingDrawerOpen?: boolean;
  }
> {
  const loadUserInfo = async (): Promise<UserState | undefined> => {
    try {
      // fetchCurrentUser() 在没有 data 时就抛异常,info 一定非空
      const info = await fetchCurrentUser();
      return {
        currentUser: info,
        menus: info.menus ?? [],
        permissions: collectPermissions(info.menus ?? [], info.roles ?? []),
      };
    } catch (_error) {
      const { pathname, search, hash } = history.location;
      // 已经在登录页就别再套一层 redirect —— 否则会越套越深
      // (/user/login?redirect=%2Fuser%2Flogin%3Fredirect%3D…)
      history.replace(
        pathname === loginPath
          ? loginPath
          : `${loginPath}?redirect=${encodeURIComponent(pathname + search + hash)}`,
      );
    }
    return undefined;
  };

  const { location } = history;

  const base = {
    fetchUserInfo: loadUserInfo,
    settings: defaultSettings as Partial<LayoutSettings>,
    settingDrawerOpen: false,
  };

  if (authFreePaths.includes(location.pathname)) {
    return base;
  }

  const userState = await loadUserInfo();
  return { ...base, ...userState };
}

/**
 * 顶栏里的「设置」按钮（界面布局 / 主题）。
 *
 * ⚠️ 为什么不用 ProLayout 自带的浮动齿轮：
 * 那个把手是 `SettingDrawer` 内部渲染的 `position: fixed` 元素，
 * **贴视口右边缘** ⇒ 在窄屏上会盖住别的浮层 ⇒ 用户开不了设置。
 * 而且那个抽屉 `closable: false`，**唯一的关闭入口就是那个把手**
 * ⇒ 所以这个按钮必须是**切换**，不能只“开”。
 */
function SettingToggleButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    /*
      ⚠️ 用**原生 `title`** 而不是 antd 的 `Tooltip`：
      `Tooltip` 会在按钮上方浮一个覆盖层，鼠标一移上去它就挡住按钮自己
      ⇒ 第一次点击被它吃掉（e2e 里表现为 click 超时）。
      原生 `title` 不产生覆盖层，行为正常。
    */
    <Button
      type="text"
      aria-label={open ? '关闭设置' : '界面布局与主题'}
      title={open ? '关闭设置' : '界面布局与主题'}
      data-testid="app-setting-toggle"
      icon={open ? <CloseOutlined /> : <SettingOutlined />}
      onClick={onToggle}
    />
  );
}

// ProLayout 支持的api https://procomponents.ant.design/components/layout
export const layout: RunTimeLayoutConfig = ({
  initialState,
  setInitialState,
}) => {
  return {
    /**
     * 左侧菜单栏更窄一点。
     *
     * ⚠️ umi 的插件把 `siderWidth={256}` **写死**在 `<ProLayout>` 上，
     *    但 `{...runtimeConfig}` 在它**后面**展开 ⇒ 这里能覆盖掉。
     */
    siderWidth: 200,
    /**
     * 菜单**默认是收缩的**。
     *
     * ⚠️ 这个状态**不持久化** ⇒ 刷新页面又回到收缩（就是「默认收缩」的意思）。
     *    想记住用户的选择的话得自己存 localStorage 再用 `collapsed` 受控
     *    （⚠️ 但 `collapsed` 被 ProLayout 的类型 `Omit` 掉了，只能绕）。
     */
    defaultCollapsed: true,
    /**
     * 关掉 antd `Sider` 自带的**响应式折叠**。
     *
     * ## 为什么必须关
     *
     * `Sider` 带 `breakpoint` 时会在**挂载时立刻**跑一次响应式处理：
     * 视口宽于断点 ⇒ `mql.matches === false` ⇒ 强制 `collapsed = false`
     * ⇒ **`defaultCollapsed` 当场被推翻**（菜单自己弹开）。
     *
     * 实测（1600px 视口）：t≈2.1s 时菜单是收缩的（64px），
     * t≈2.6s 就自己展开成 200px 了。
     *
     * ## 关掉之后窄屏怎么办
     *
     * - 手机（<576px）：ProLayout 自己会换成**抽屉**（`isMobile`）⇒ 不受影响；
     * - 平板（576–992px）：菜单保持**默认收缩**（64px）
     *   ⇒ 内容区反而更宽（比自动折叠更宽松）。
     */
    breakpoint: false,
    menuItemRender: (item, dom) => {
      if (item.path) {
        return (
          <Link to={item.path} prefetch>
            {dom}
          </Link>
        );
      }
      return dom;
    },
    /**
     * 菜单由后端下发:后端决定「显示哪些」,前端路由表决定「能点开什么」。
     *
     * ⚠️ **「前端注册过哪些路径」取自 `config/routes.ts`（路由表本身）**,
     *    **不是**从 ProLayout 给的 menuData 里反推(见下面那段注释 · issue #441)。
     *    menuData 只用来取**图标**(那里面是 ReactNode;路由表里只是图标名字)。
     */
    menuDataRender: (menuData) => {
      /*
       * ⚠️ **「前端注册过哪些路径」取自本仓自己的路由表**（`config/routes.ts`），
       *    **不是**从 ProLayout 给的 `menuData` 里反推。
       *
       * ## 为什么（issue #441 把 pro-components 抬到 3.1.15-9 带出来的）
       *
       * 新版 pro-components 的 `transformRoute` 会把**带 redirect 的路由**
       * 从传给 `menuDataRender` 的 `menuData` 里剔掉
       * ⇒ 本仓那几条「插件源码路径」（`/module_pm_project/pm_project` 等，
       * 在路由表里就是 redirect 条目）**不在 menuData 里了**
       * ⇒ 从 menuData 反推 ⇒ 它们被判成「前端没注册」
       * ⇒ **侧边栏里整块 PM 菜单消失**（既有 e2e `pm-menu.spec.ts` 抓到了）。
       *
       * ⇒ 「前端注册过」这件事的**真相来源是路由表** ⇒ 与 pro-components 的
       *    menuData 形状**解耦**（新版旧版都对）。
       *
       * ⚠️ **图标仍然取 menuData**：那里面是 ReactNode，
       *    而 `config/routes.ts` 里只是图标**名字**（`'project'` 这种字符串）。
       */
      const knownPaths = collectPaths(
        routes as unknown as Parameters<typeof collectPaths>[0],
      );
      const routeIcons = collectRouteIcons(menuData);
      const redirects = collectRedirects(
        routes as unknown as Parameters<typeof collectRedirects>[0],
      );
      const items = buildMenuItems(
        initialState?.menus ?? [],
        knownPaths,
        routeIcons,
        redirects,
      );
      /*
       * 前端自有的「首页」放在**最上面**。
       *
       * ⚠️ 后端 `platform_menu` 里那个叫「首页」的行是 `client='app'`
       *    （移动端 APP 的首页）⇒ Web 端的下发菜单里**没有**首页
       *    ⇒ 这条得前端自己加。
       *
       * ⚠️ 后端**将来**若补了一条 `client='pc'` 的首页，
       *    就会出现两个「首页」⇒ 所以先查一下后端菜单里有没有。
       */
      const hasHome = items.some((item) => item.path === HOME_MENU_PATH);
      return hasHome ? items : [buildHomeMenuItem(routeIcons), ...items];
    },
    actionsRender: () => {
      // `locale: false` opts out of the language switcher. ProLayout's own
      // `locale` prop is a locale string, so narrow to the boolean toggle here.
      const localeEnabled =
        (initialState?.settings as { locale?: boolean })?.locale !== false;
      return [
        <VersionDropdown key="version" />,
        localeEnabled && <LangDropdown key="lang" />,
        /*
          通知铃铛（issue #435）—— **顶栏**的新元素。

          ⚠️ 与「公告通知」(`system/notice`) 是**两个东西**：那个是后台发的公告，
            这个是「与我有关的动态」（任务分配 / 状态变更 / 风险 / 里程碑）。
          ⚠️ 未登录时**不取数**（`enabled`）：那个端点要鉴权，
            未登录时取必然 401 ⇒ 白白打扰一次请求层。
        */
        <NotifyBell
          key="notify"
          enabled={Boolean(initialState?.currentUser)}
        />,
        /*
          设置（界面布局 / 主题）。

          ⚠️ 为什么不用 ProLayout 自带的那个浮动齿轮：
          它是 `SettingDrawer` 内部渲染的一个 `position: fixed` 的把手，
          **贴视口右边缘**（实测 48×48，x=1872、y=240）⇒ 窄屏上会盖住别的浮层，
          用户就再也开不了「布局与主题」了。

          ⇒ 隐藏那个浮动把手（见 `global.less`），改成顶栏里的这个按钮。
          抽屉本身 `closable: false`，**唯一的关闭入口就是那个把手**
          ⇒ 所以这个按钮必须是**切换**（开着就关、关着就开），不能只开。
        */
        <SettingToggleButton
          key="setting"
          open={initialState?.settingDrawerOpen === true}
          onToggle={() => {
            setInitialState((s) => ({
              ...s,
              settingDrawerOpen: !s?.settingDrawerOpen,
            }));
          }}
        />,
      ].filter(Boolean);
    },
    avatarProps: {
      // UserOut.avatar 是 string | null,ProLayout 的 src 只接受 string | undefined
      src: initialState?.currentUser?.avatar ?? undefined,
      title:
        initialState?.currentUser?.name ??
        initialState?.currentUser?.username ??
        getIntl().formatMessage({
          id: 'app.settings.defaultUserName',
          defaultMessage: '用户',
        }),
      render: (_, avatarChildren) => (
        <AvatarDropdown>{avatarChildren}</AvatarDropdown>
      ),
    },
    // waterMarkProps: {
    //   content: initialState?.currentUser?.name,
    // },
    /*
      ⚠️ 页脚**不在这里**渲染。

      内容区是 `display: flex` 的**一列**（里面只有主内容那一格）
      ⇒ `footerRender` 渲染出来的东西会变成内容区的另一个 flex 子项，
      被挤到主内容下面去（而不是跟在内容后面）。
      ⇒ 页脚改由 `childrenRender` 渲染在**主内容那一格里面**
      —— 跟着内容一起滚，位置和以前一样。
    */
    footerRender: () => null,
    onPageChange: () => {
      const { location } = history;
      // 如果没有登录，重定向到 login
      if (!initialState?.currentUser && location.pathname !== loginPath) {
        history.replace(
          `${loginPath}?redirect=${encodeURIComponent(location.pathname + location.search + location.hash)}`,
        );
      }
    },
    bgLayoutImgList: [
      {
        src: 'https://mdn.alipayobjects.com/yuyan_qk0oxh/afts/img/D2LWSqNny4sAAAAAAAAAAAAAFl94AQBr',
        left: 85,
        bottom: 100,
        height: '303px',
      },
      {
        src: 'https://mdn.alipayobjects.com/yuyan_qk0oxh/afts/img/C2TWRpJpiC0AAAAAAAAAAAAAFl94AQBr',
        bottom: -68,
        right: -45,
        height: '303px',
      },
      {
        src: 'https://mdn.alipayobjects.com/yuyan_qk0oxh/afts/img/F6vSTbj8KpYAAAAAAAAAAAAAFl94AQBr',
        bottom: 0,
        left: 0,
        width: '331px',
      },
    ],
    links: isDev
      ? [
          <a
            key="swagger"
            href="https://www.pmdict.cn/api/v1/docs"
            target="_blank"
            rel="noreferrer"
          >
            <LinkOutlined />
            <span>接口文档</span>
          </a>,
        ]
      : [],
    // Replace ProLayout's default ErrorBoundary with our offline-aware version,
    // so chunk load errors show friendly messages instead of "Something went wrong."
    ErrorBoundary,
    menuHeaderRender: undefined,
    // 自定义 403 页面
    // unAccessible: <div>unAccessible</div>,
    // 增加一个 loading 的状态
    childrenRender: (children) => {
      // if (initialState?.loading) return <PageLoading />;
      return (
        <>
          {/*
            **主内容格**：内容区（`.ant-pro-layout-content`）里唯一的那一格。

            ⚠️ 内容区是 `display: flex` 的一列、`overflow: hidden` ⇒
            **滚动交给这一格**（否则页面会滚 ⇒ 两条滚动条）。
            ⚠️ 内边距也在这一格 ⇒ 否则主内容会贴着视口边缘。
          */}
          <div
            data-testid="app-content"
            style={{
              width: '100%',
              height: '100%',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              padding: '16px 18px',
            }}
          >
            {children}
            {/*
              ⚠️ **这里没有页脚**（issue #331）。

              以前这里渲染的是 **ant-design-pro 模板遗留**的页脚
              （`AiAdmin © 2026` / `ver 6.0.3` / commit / `Umi` / `Utoo` / `GitHub`）
              ⇒ 人 2026-12-11 说不要 ⇒ 连组件文件一起删了。

              ⚠️ **为什么不用 ProLayout 的 `footerRender`**：它渲染出来的东西是
              **内容区的另一个 flex 子项** ⇒ 在「内容区 = 纵向 flex 列」的结构里，
              它会被挤到内容下面去 ⇒ 那块 74px 的**页面级**空白又回来了。

              ⚠️ **删掉页脚不会多出一条滚动条**：`useContentHeight` 的 `spaceBelow`
              是通用的（「减掉视图容器下面的一切」）⇒ 页脚没了就少减 74px
              ⇒ 视图容器正好占满内容区 ⇒ 内容区仍然只有一条滚动条（表格体那条）。
            */}
          </div>
          <SettingDrawer
            disableUrlParams
            enableDarkTheme
            collapse={initialState?.settingDrawerOpen}
            onCollapseChange={(open) => {
              setInitialState((s) => ({
                ...s,
                settingDrawerOpen: open,
              }));
            }}
            settings={initialState?.settings}
            onSettingChange={(settings) => {
              setInitialState((s) => ({
                ...s,
                settings,
              }));
            }}
          />
        </>
      );
    },
    ...initialState?.settings,
  };
};

/**
 * @name request 配置，可以配置错误处理
 * 它基于 axios 提供了一套统一的网络请求和错误处理方案。
 * @doc https://umijs.org/docs/max/request#配置
 */
export const request: RequestConfig = {
  baseURL: API_BASE_URL,
  ...errorConfig,
};

export function rootContainer(container: React.ReactNode) {
  return (
    // <App> 让页面上的提示(message / notification)走 App.useApp() 的实例:
    // 静态 message API 不消费 ConfigProvider 的上下文,提示不吃主题。
    // AppMessageBridge 把这个实例发布到模块级,请求层(errorHandler)才能用上。
    <App>
      <AppMessageBridge />
      <OfflineBanner />
      <ErrorBoundary>{container}</ErrorBoundary>
    </App>
  );
}
