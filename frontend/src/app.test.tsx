import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

const mockReplace = vi.fn();
const mockHistory = {
  location: {
    pathname: '/welcome',
    search: '',
    hash: '',
  },
  replace: mockReplace,
};

const mockFetchCurrentUser = vi.fn();

// 桥组件是 D2 的接线点:它必须渲染在 <App> 里面,请求层(errorHandler)才拿得到
// 吃 ConfigProvider 主题的 message 实例。用 spy + 标记节点把它钉死 ——
// 从 rootContainer 里删掉 <AppMessageBridge /> 时这条断言必须立刻红。
const { appMessageBridgeRender } = vi.hoisted(() => ({
  appMessageBridgeRender: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  history: mockHistory,
  Link: ({ children }: any) => children,
  getIntl: vi.fn(() => ({
    formatMessage: vi.fn(
      ({ defaultMessage }: { defaultMessage: string }) => defaultMessage,
    ),
  })),
  // 顶栏的通知铃铛会取数（issue #435）⇒ 这里补上 request
  // （不打桩的话 ESM 命名导入会直接报错，整个测试文件都加载不了）
  request: vi.fn(async () => ({
    code: 0,
    msg: 'ok',
    data: null,
    status_code: 200,
    success: true,
  })),
}));

vi.mock('@/auth/session', () => ({
  fetchCurrentUser: (...args: unknown[]) => mockFetchCurrentUser(...args),
  // ⚠️ 共享请求层在 401 时会调它（`src/requestErrorConfig.ts`）⇒ 这里要补上，
  //    否则 ESM 命名导入会直接报错（整个测试文件都加载不了）。
  refreshSession: vi.fn(async () => 'access-1'),
}));

vi.mock('@/components', () => ({
  AppMessageBridge: () => {
    appMessageBridgeRender();
    return <div data-testid="app-message-bridge" />;
  },
  AvatarDropdown: () => null,
  ErrorBoundary: ({ children }: any) => children,
  LangDropdown: () => null,
  OfflineBanner: () => null,
  VersionDropdown: () => null,
}));

vi.mock('@ant-design/pro-components', () => ({
  SettingDrawer: () => null,
}));

vi.mock('@ant-design/icons', () => ({
  LinkOutlined: () => null,
  // 顶栏的「设置」按钮（布局与主题）。
  SettingOutlined: () => null,
  CloseOutlined: () => null,
  // 顶栏的通知铃铛（issue #435）。
  BellOutlined: () => null,
}));

vi.mock('./requestErrorConfig', () => ({
  errorConfig: {},
}));

vi.mock('../config/defaultSettings', () => ({
  default: { navTheme: 'light' },
}));

const backendUser = {
  id: 1,
  username: 'admin',
  name: '管理员',
  is_superuser: true,
  menus: [
    {
      id: 10,
      name: 'system',
      type: 1,
      route_path: '/system',
      route_name: 'system',
      title: '系统管理',
      status: '0',
      order: 1,
      children: [
        {
          id: 11,
          name: 'user',
          type: 2,
          route_path: 'user',
          route_name: 'user',
          title: '用户管理',
          status: '0',
          order: 1,
          permission: 'module_system:user:query',
        },
      ],
    },
  ],
};

describe('app getInitialState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHistory.location = {
      pathname: '/welcome',
      search: '',
      hash: '',
    };
  });

  it('fetches the current user when not on the login page', async () => {
    const { getInitialState } = await import('./app');
    mockFetchCurrentUser.mockResolvedValue(backendUser);

    const state = await getInitialState();

    expect(mockFetchCurrentUser).toHaveBeenCalled();
    expect(state.currentUser).toEqual(backendUser);
    expect(state.menus).toEqual(backendUser.menus);
    expect(state.permissions).toEqual(['module_system:user:query']);
    expect(state.settingDrawerOpen).toBe(false);
    expect(state.fetchUserInfo).toBeDefined();
  });

  it('redirects to login when fetching the current user fails', async () => {
    const { getInitialState } = await import('./app');
    mockFetchCurrentUser.mockRejectedValue(new Error('401 Unauthorized'));

    const state = await getInitialState();

    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining('/user/login?redirect='),
    );
    expect(state.currentUser).toBeUndefined();
  });

  it('does not fetch the current user on the login page', async () => {
    const { getInitialState } = await import('./app');
    mockHistory.location = {
      pathname: '/user/login',
      search: '',
      hash: '',
    };

    const state = await getInitialState();

    expect(mockFetchCurrentUser).not.toHaveBeenCalled();
    expect(state.currentUser).toBeUndefined();
    expect(state.fetchUserInfo).toBeDefined();
  });

  it('does not fetch the current user on the register pages', async () => {
    const { getInitialState } = await import('./app');

    mockHistory.location = {
      pathname: '/user/register',
      search: '',
      hash: '',
    };
    await getInitialState();

    mockHistory.location = {
      pathname: '/user/register-result',
      search: '',
      hash: '',
    };
    await getInitialState();

    expect(mockFetchCurrentUser).not.toHaveBeenCalled();
  });

  it('encodes the redirect path correctly', async () => {
    const { getInitialState } = await import('./app');
    mockHistory.location = {
      pathname: '/admin/users',
      search: '?page=2',
      hash: '#section',
    };
    mockFetchCurrentUser.mockRejectedValue(new Error('401'));

    await getInitialState();

    expect(mockReplace).toHaveBeenCalledWith(
      `/user/login?redirect=${encodeURIComponent('/admin/users?page=2#section')}`,
    );
  });

  it('does not nest the redirect parameter when already on the login page', async () => {
    const { getInitialState } = await import('./app');
    mockHistory.location = {
      pathname: '/user/login',
      search: '?redirect=%2Fsystem%2Fuser',
      hash: '',
    };
    mockFetchCurrentUser.mockRejectedValue(new Error('401'));

    // 登录页自己也会调 fetchUserInfo(登录成功后拉当前用户),
    // 这时已经在登录页了,再套一层 redirect 就成了
    // /user/login?redirect=%2Fuser%2Flogin%3Fredirect%3D…
    const state = await getInitialState();
    await state.fetchUserInfo?.();

    expect(mockReplace).toHaveBeenCalledWith('/user/login');
  });

  it('includes the default settings in the initial state', async () => {
    const { getInitialState } = await import('./app');
    mockFetchCurrentUser.mockResolvedValue(backendUser);

    const state = await getInitialState();

    expect(state.settings).toEqual({ navTheme: 'light' });
  });

  it('fetchUserInfo returns the user state patch', async () => {
    const { getInitialState } = await import('./app');
    mockFetchCurrentUser.mockResolvedValue(backendUser);

    const state = await getInitialState();
    const userState = await state.fetchUserInfo?.();

    expect(userState).toEqual({
      currentUser: backendUser,
      menus: backendUser.menus,
      permissions: ['module_system:user:query'],
    });
  });
});

describe('app layout menuDataRender', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders backend menus and drops the ones without a frontend route', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { layout } = await import('./app');

    const config = layout({
      initialState: {
        menus: [
          {
            id: 10,
            name: 'system',
            type: 1,
            route_path: '/system',
            route_name: 'system',
            title: '系统管理',
            icon: 'ri:settings-2-line',
            status: '0',
            order: 1,
            children: [
              {
                id: 11,
                name: 'user',
                type: 2,
                route_path: 'user',
                route_name: 'user',
                title: '用户管理',
                icon: 'ri:user-line',
                status: '0',
                order: 1,
              },
              {
                id: 12,
                name: 'unknown',
                type: 2,
                route_path: 'unknown',
                route_name: 'unknown',
                title: '未注册页面',
                status: '0',
                order: 2,
              },
            ],
          },
        ],
      },
      setInitialState: vi.fn(),
    } as any);

    const items = config.menuDataRender?.([
      { path: '/system', icon: 'SettingOutlined' },
      { path: '/system/user', icon: 'UserOutlined' },
    ] as any);

    expect(items).toEqual([
      /*
       * ⚠️ **前端自有的「首页」排在最前面**。
       *
       * 后端 `platform_menu` 里那个叫「首页」的行是 `client='app'`
       * （移动端 APP 的首页）⇒ Web 端下发的菜单里**没有**首页
       * ⇒ 这条由前端自己加。
       */
      {
        path: '/app/home',
        name: '首页',
        // 图标取前端路由表的(这里没给 /app/home ⇒ 没有图标)
        icon: undefined,
        locale: false,
      },
      {
        path: '/system',
        name: '系统管理',
        // 图标取前端路由表的,不是后端的 ri:xxx
        icon: 'SettingOutlined',
        locale: false,
        children: [
          {
            path: '/system/user',
            name: '用户管理',
            icon: 'UserOutlined',
            locale: false,
          },
        ],
      },
    ]);
    expect(warn).toHaveBeenCalledWith('[menu] 前端缺少路由: /system/unknown');
    warn.mockRestore();
  });

  it('renders no menu items when the backend menus are missing', async () => {
    const { layout } = await import('./app');

    const config = layout({
      initialState: {},
      setInitialState: vi.fn(),
    } as any);

    // ⚠️ 仍然有前端自有的「首页」(它不依赖后端菜单)
    expect(config.menuDataRender?.([])).toEqual([
      { path: '/app/home', name: '首页', icon: undefined, locale: false },
    ]);
  });

  it('keeps a ReactElement icon coming from the frontend routes', async () => {
    const { layout } = await import('./app');
    const icon = <span className="menu-icon" />;

    const config = layout({
      initialState: {
        menus: [
          {
            id: 11,
            name: 'user',
            type: 2,
            route_path: '/system/user',
            route_name: 'user',
            title: '用户管理',
            status: '0',
            order: 1,
          },
        ],
      },
      setInitialState: vi.fn(),
    } as any);

    const items = config.menuDataRender?.([
      { path: '/system/user', icon },
    ] as any);

    // ⚠️ `items[0]` 是前端自有的「首页」⇒ 后端那项在 `items[1]`
    expect(items?.[1].icon).toBe(icon);
  });

  /**
   * ⛔ **「前端注册过」不再从 ProLayout 的 menuData 反推**（issue #441）。
   *
   * 新版 `@ant-design/pro-components`（≥ 3.1.15-9）的 `transformRoute`
   * 会把**带 redirect 的路由**从 menuData 里剔掉
   * ⇒ 本仓那几条「插件源码路径」（`/module_pm_project/pm_project` 等，
   * 在 `config/routes.ts` 里就是 redirect 条目）**不在 menuData 里**
   * ⇒ 反推 ⇒ 被判成「前端没注册」⇒ **整块 PM 菜单从侧边栏消失**。
   *
   * ⇒ 真相来源是**路由表** ⇒ 与 pro-components 的 menuData 形状解耦。
   */
  it('keeps a backend menu whose path is a redirect route, even if menuData lacks it', async () => {
    const { layout } = await import('./app');

    const config = layout({
      initialState: {
        menus: [
          {
            id: 339,
            name: '项目管理',
            type: 1,
            route_path: '/module_pm_project/pm_project',
            title: '项目管理',
            status: '0',
            order: 1,
            children: [
              {
                id: 340,
                name: '项目清单',
                type: 2,
                route_path: '/module_pm_project/pm_project',
                title: '项目清单',
                status: '0',
                order: 1,
              },
            ],
          },
        ],
      },
      setInitialState: vi.fn(),
    } as any);

    /*
     * ⚠️ 传进去的 menuData **故意不含**那条插件源码路径
     *    （新版 pro-components 就是这么给的）⇒ 菜单仍然要在。
     */
    const items = config.menuDataRender?.([{ path: '/app/home' }] as any);

    const pm = items?.find((item) => item.name === '项目管理');
    expect(pm, 'PM 目录不见了 ⇒ 又从 menuData 反推了').toBeTruthy();
    // 子菜单链到重定向的**最终地址**
    expect(pm?.children?.[0].path).toBe('/pm/project');
  });
});

describe('app rootContainer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('wraps the tree in antd App and keeps the content renderable', async () => {
    // <App> 让提示走 App.useApp() 的实例(不吃主题的静态 message 就被换掉了),
    // 代价是 DOM 多一层 .ant-app —— 内容必须照常渲染出来。
    const { rootContainer } = await import('./app');

    const { container } = await render(
      rootContainer(<div data-testid="app-content">内容</div>),
    );

    expect(container.querySelector('.ant-app')).toBeTruthy();
    expect(container.querySelector('[data-testid="app-content"]')).toBeTruthy();
  });

  it('renders the AppMessageBridge inside the antd App wrapper', async () => {
    // D2 的验收点:桥组件必须渲染在 <App>(.ant-app)里面。
    // 少了它,提示会退回静态 message API(不吃主题),而 e2e 只比对文案,
    // 看不出差别 —— 所以这条断言是唯一能挡住「D2 被悄悄回退」的网。
    const { rootContainer } = await import('./app');

    const { container } = await render(
      rootContainer(<div data-testid="app-content">内容</div>),
    );

    expect(appMessageBridgeRender).toHaveBeenCalled();
    // 标记节点必须落在 .ant-app 里面:渲染了但挂在 App 外面,同样接不上主题
    expect(
      container.querySelector('.ant-app [data-testid="app-message-bridge"]'),
    ).toBeTruthy();
  });

  it('takes the request base URL from the single source in services/http', async () => {
    // baseURL 只能有一个定义处:src/services/http.ts 的 API_BASE_URL。
    // 这里断言 app.tsx 用的是它,而不是自己又抄了一份 '/api/v1'。
    const { request } = await import('./app');
    const { API_BASE_URL } = await import('@/services/http');

    expect(request.baseURL).toBe(API_BASE_URL);
  });
});

/**
 * **顶栏的动作区**（issue #435）。
 *
 * 钉的是「通知铃铛**真的挂在顶栏**」——
 * 本仓顶栏此前**没有**铃铛（那是本单新加的元素）⇒ 有人把它删了这条要红。
 */
describe('app layout actionsRender', () => {
  it('顶栏有通知铃铛', async () => {
    const { layout } = await import('./app');

    const config = layout({
      initialState: { currentUser: backendUser },
      setInitialState: vi.fn(),
    } as any);

    // ⚠️ `actionsRender` 在 ProLayout 的类型里是个联合类型（含 `false`）
    //   ⇒ 这里窄化成本仓自己的那个「无参函数」
    const actions = (config.actionsRender as unknown as () => React.ReactNode)();

    const { container } = await render(<div>{actions as any}</div>);

    expect(container.querySelector('[data-testid="notify-bell"]')).toBeTruthy();
  });
});
