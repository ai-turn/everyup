import { Suspense } from 'react';
import { createBrowserRouter, createRoutesFromElements, Route, Navigate, Outlet, RouterProvider, useLocation, useRouteError } from 'react-router-dom';
import { MainLayout } from './components/layout';
import { NetworkStatusBanner } from './components/feedback/NetworkStatusBanner';
import { useAuth } from './contexts/AuthContext';
import { env } from './config/env';
import { lazyWithRetry as lazy } from './utils/lazyWithRetry';

const OverviewPage          = lazy(() => import('./pages/overview/OverviewPage').then(m => ({ default: m.OverviewPage })));
const ServerContainerPage = lazy(() => import('./pages/servers/ServerContainerPage').then(m => ({ default: m.ServerContainerPage })));
const AlertsPage            = lazy(() => import('./pages/alerts/AlertsPage').then(m => ({ default: m.AlertsPage })));
const SettingsPage          = lazy(() => import('./pages/settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const MaintenancePage       = lazy(() => import('./features/maintenance/MaintenancePage').then(m => ({ default: m.MaintenancePage })));
const StatusPagesPage       = lazy(() => import('./pages/settings/StatusPagesPage').then(m => ({ default: m.StatusPagesPage })));
const StatusPageEditorPage  = lazy(() => import('./pages/settings/StatusPageEditorPage').then(m => ({ default: m.StatusPageEditorPage })));
const NotFoundPage          = lazy(() => import('./pages/NotFoundPage').then(m => ({ default: m.NotFoundPage })));
const LoginPage             = lazy(() => import('./pages/auth/LoginPage').then(m => ({ default: m.LoginPage })));
const AccountLinkPage       = lazy(() => import('./pages/auth/AccountLinkPage').then(m => ({ default: m.AccountLinkPage })));
const ForcedPasswordPage    = lazy(() => import('./pages/auth/AccountLinkPage').then(m => ({ default: m.ForcedPasswordPage })));
const UsersPage             = lazy(() => import('./pages/settings/UsersPage').then(m => ({ default: m.UsersPage })));
const ApiTokensPage         = lazy(() => import('./pages/settings/ApiTokensPage').then(m => ({ default: m.ApiTokensPage })));
const AuditLogPage          = lazy(() => import('./pages/settings/AuditLogPage').then(m => ({ default: m.AuditLogPage })));
const ChannelFormPage       = lazy(() => import('./pages/alerts/ChannelFormPage').then(m => ({ default: m.ChannelFormPage })));
const LogsPage              = lazy(() => import('./pages/capabilities/LogsPage').then(m => ({ default: m.LogsPage })));
const MorePage              = lazy(() => import('./pages/capabilities/MorePage').then(m => ({ default: m.MorePage })));
const ServersPage           = lazy(() => import('./pages/servers/ServersPage').then(m => ({ default: m.ServersPage })));
const ServerDetailPage      = lazy(() => import('./pages/servers/ServerDetailPage').then(m => ({ default: m.ServerDetailPage })));
const LegacyTargetRedirect  = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyTargetRedirect })));
const LegacyServerAppRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyServerAppRedirect })));
const ServerAppPage = lazy(() => import('./pages/servers/ServerAppPage').then(m => ({ default: m.ServerAppPage })));
const ServerMonitorPage = lazy(() => import('./pages/servers/ServerMonitorPage').then(m => ({ default: m.ServerMonitorPage })));
const LegacyServerTabRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyServerTabRedirect })));
const LegacyServerMonitorRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyServerMonitorRedirect })));
const LegacyEnvironmentRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyEnvironmentRedirect })));
const LegacyContainerRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyContainerRedirect })));
const LegacyEnvironmentsRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyEnvironmentsRedirect })));
const IncidentAckPage = lazy(() => import('./pages/incidents/IncidentAckPage').then(m => ({ default: m.IncidentAckPage })));
const LegacyGroupRedirect = lazy(() => import('./pages/servers/LegacyTargetRedirect').then(m => ({ default: m.LegacyGroupRedirect })));

function PageLoader() {
  return (
    <div className="flex-1 p-4 sm:p-6 md:p-8 space-y-heading animate-pulse">
      <div className="h-8 bg-border rounded-lg w-48" />
      <div className="h-4 bg-surface-hover rounded w-72" />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-6">
        {[1, 2, 3].map(i => (
          <div key={i} className="h-40 bg-surface-hover rounded-xl" />
        ))}
      </div>
    </div>
  );
}

function ProtectedRoute() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();
  // 임시 비밀번호로 들어왔으면 바꾸기 전까지 이 화면뿐이다(서버도 다른 요청을 막는다).
  if (user?.must_change_password) return <ForcedPasswordPage />;
  // 데모 모드에서는 인증 없이 통과
  if (env.isDemoMode) return <Outlet />;
  return isAuthenticated
    ? <Outlet />
    // 쿼리까지 기억한다: 알림의 확인하기 링크(`/incidents/12?ack=1`)는 로그인 뒤 같은 주소로 돌아와 확인된다.
    // 라우터의 location이라 basename이 빠진 경로다(예전의 window.location은 basename을 두 번 붙일 수 있었다).
    : <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
}

/** 앱의 바깥 틀: 네트워크 배너와 지연 로딩 경계. 경로가 바뀌면 Outlet만 바뀐다. */
function Root() {
  return (
    <>
      <NetworkStatusBanner />
      <div className="bg-bg text-text transition-colors duration-200">
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </div>
    </>
  );
}

/** 화면을 그리다 난 오류는 라우터의 기본 오류 화면 대신 main.tsx의 ErrorBoundary로 올려 보낸다(BrowserRouter 때와 같다). */
function RethrowRouteError(): never {
  throw useRouteError();
}

// 데이터 라우터다. 입력이 남은 폼이 뒤로 가기(popstate)까지 막는 useBlocker는 데이터 라우터에서만 된다(useLeaveGuard).
const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<Root />} errorElement={<RethrowRouteError />}>
    {/* 데모 모드에서는 /login 접근 시 홈으로 리다이렉트 */}
    <Route path="/login" element={env.isDemoMode ? <Navigate to="/" replace /> : <LoginPage />} />
    {/* 초대·비밀번호 재설정 링크. 로그인 전에 여는 공개 화면이다. */}
    <Route path="/invite/:token" element={<AccountLinkPage kind="invite" />} />
    <Route path="/reset/:token" element={<AccountLinkPage kind="reset" />} />
    <Route element={<ProtectedRoute />}>
      <Route element={<MainLayout />}>
        <Route index element={<OverviewPage />} />
        {/* Docker 환경은 서버다(ADR 0012). 옛 주소는 서버로 간다. */}
        <Route path="/environments" element={<LegacyEnvironmentsRedirect />} />
        {/* `/servers/new`는 서버 추가 패널이 열린 목록이다. 같은 ServersPage가 남아 목록의 상태가 이어진다. */}
        <Route path="/servers" element={<ServersPage />}>
          <Route path="new" element={null} />
        </Route>
        <Route path="/settings/api-tokens" element={<ApiTokensPage />} />
        <Route path="/servers/:serverId" element={<ServerDetailPage />} />
        <Route path="/servers/:serverId/:capability" element={<ServerDetailPage />} />
        {/* 인프라 리소스는 서버마다 하나라 대상 주소가 없다(옛 /servers/:s/infrastructure/:id). 쿼리를 두고 탭으로 보낸다. */}
        <Route path="/servers/:serverId/:capability/:targetId" element={<LegacyServerTabRedirect />} />
        {/* 앱과 업타임 모니터 하나의 페이지(대상 상세, 2026-11-21). 서버 탭 안의 옛 대상 주소는 쿼리를 옮겨 이리로 보낸다. */}
        <Route path="/servers/:serverId/apps/:appId" element={<ServerAppPage />} />
        <Route path="/servers/:serverId/monitors/:monitorId" element={<ServerMonitorPage />} />
        <Route path="/servers/:serverId/containers/:key" element={<ServerContainerPage />} />
        <Route path="/servers/:serverId/uptime/:monitorId" element={<LegacyServerMonitorRedirect />} />
        {(['logs', 'api', 'metrics'] as const).map((kind) => <Route key={kind} path={`/servers/:serverId/${kind}/:appId`} element={<LegacyServerAppRedirect kind={kind} />} />)}
        <Route path="/agents" element={<LegacyEnvironmentsRedirect />} />
        {/* 옛 기능별 메뉴의 주소(설계 6.2). 목록은 서버 목록으로, 대상은 그 대상의 서버 화면으로 보낸다. */}
        {['/services', '/uptime', '/infrastructure', '/api', '/metrics'].map((path) => <Route key={path} path={path} element={<Navigate to="/servers" replace />} />)}
        <Route path="/uptime/:id" element={<LegacyTargetRedirect kind="uptime" />} />
        <Route path="/logs/:id" element={<LegacyTargetRedirect kind="logs" />} />
        <Route path="/api/:id" element={<LegacyTargetRedirect kind="api" />} />
        <Route path="/metrics/:id" element={<LegacyTargetRedirect kind="metrics" />} />
        <Route path="/infrastructure/:id" element={<LegacyTargetRedirect kind="infrastructure" />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/more" element={<MorePage />} />
        {/* 그룹은 없어졌다(ADR 0013). 옛 그룹 주소는 서버 목록으로 간다. */}
        <Route path="/projects/*" element={<LegacyGroupRedirect />} />
        <Route path="/agents/:agentId" element={<LegacyEnvironmentRedirect />} />
        <Route path="/agents/:agentId/:tab" element={<LegacyEnvironmentRedirect />} />
        <Route path="/services/:agentId/:key" element={<LegacyContainerRedirect />} />
        {/* 알림 메시지의 확인하기 링크. 로그인이 필요하다. */}
        <Route path="/incidents/:id" element={<IncidentAckPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/alerts/channels/new" element={<ChannelFormPage />} />
        <Route path="/alerts/channels/:id/edit" element={<ChannelFormPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/maintenance" element={<MaintenancePage />} />
        {/* `/settings/users/new`는 초대 패널이 열린 사용자 목록이다(서버 추가와 같다). */}
        <Route path="/settings/users" element={<UsersPage />}>
          <Route path="new" element={null} />
        </Route>
        <Route path="/settings/api-tokens" element={<ApiTokensPage />} />
        <Route path="/settings/audit" element={<AuditLogPage />} />
        <Route path="/settings/status-pages" element={<StatusPagesPage />} />
        <Route path="/settings/status-pages/:id" element={<StatusPageEditorPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  </Route>,
), { basename: import.meta.env.BASE_URL });

function App() {
  return <RouterProvider router={router} />;
}

export default App;
