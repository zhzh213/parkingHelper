import React, { useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CarFront,
  Compass,
  MapPin,
  History,
  Settings as SettingsIcon,
  ChevronLeft,
  UserCircle2,
  LogIn,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { ToastHost } from './ToastHost';

const NAV_ITEMS = [
  { path: '/', label: '停车', icon: CarFront },
  { path: '/nearby', label: '附近', icon: Compass },
  { path: '/districts', label: '商圈', icon: MapPin },
  { path: '/history', label: '记录', icon: History },
  { path: '/settings', label: '设置', icon: SettingsIcon },
] as const;

export const Layout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { session, isAuthenticated, user } = useAppContext();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const isDistrictDetail =
    location.pathname.startsWith('/districts/') && location.pathname !== '/districts';
  const isAuthPage = location.pathname === '/auth';
  const isSubPage = isDistrictDetail || isAuthPage;

  const pageTitle = isAuthPage
    ? '账号登录'
    : isDistrictDetail
    ? location.pathname === '/districts/new'
      ? '新增商圈'
      : '编辑商圈'
    : location.pathname === '/nearby'
    ? '附近停车场'
    : location.pathname === '/districts'
    ? '我的商圈'
    : location.pathname === '/history'
    ? '停车记录'
    : location.pathname === '/settings'
    ? '设置'
    : '停车助手';

  return (
    <div className="min-h-dvh flex flex-col max-w-md mx-auto bg-[var(--bg-canvas)] text-[var(--text-primary)] relative">
      <ToastHost />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 safe-top bg-[var(--bg-canvas)]/85 backdrop-blur-xl border-b border-[var(--border-hairline)]">
        <div className="h-12 px-4 flex items-center justify-between">
          {isSubPage ? (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="flex items-center gap-0.5 -ml-2 px-2 py-1.5 rounded-xl text-sky-600 dark:text-sky-400 active:opacity-70 transition"
            >
              <ChevronLeft size={22} />
              <span className="text-sm font-medium">返回</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 flex items-center justify-center text-white shadow-sm shadow-sky-500/25">
                <CarFront size={16} />
              </div>
              <h1 className="text-lg font-bold tracking-tight">{pageTitle}</h1>
            </div>
          )}

          {isSubPage && (
            <h1 className="text-base font-semibold tracking-tight absolute left-1/2 -translate-x-1/2">
              {pageTitle}
            </h1>
          )}

          {!isSubPage && session ? (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-xs font-medium"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-subtle-pulse" />
              <span>{session.checkoutTime ? '待出场' : '计费中'}</span>
            </button>
          ) : !isSubPage ? (
            isAuthenticated && user ? (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-medium max-w-[130px]"
              >
                <UserCircle2 size={14} className="shrink-0" />
                <span className="truncate">{user.nickname || user.maskedPhone}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/auth')}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/8 text-slate-600 dark:text-slate-300 text-xs font-medium active:scale-95 transition"
              >
                <LogIn size={13} />
                <span>登录</span>
              </button>
            )
          ) : (
            <div className="w-12" />
          )}
        </div>
      </header>

      {/* Scrollable Main Content */}
      <main className={`flex-1 overflow-y-auto ${isSubPage ? 'pb-8' : 'pb-24'}`}>
        <Outlet />
      </main>

      {/* Bottom Tab Bar (hidden on detail/auth subpages) */}
      {!isSubPage && (
        <nav className="fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto bg-[var(--bg-surface)]/92 backdrop-blur-xl border-t border-[var(--border-hairline)] safe-bottom">
          <div className="grid grid-cols-5 h-14 px-1.5">
            {NAV_ITEMS.map(({ path, label, icon: Icon }) => {
              const active =
                path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
              return (
                <button
                  key={path}
                  type="button"
                  onClick={() => navigate(path)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    active
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
                  }`}
                >
                  <div className="relative">
                    <Icon size={20} strokeWidth={active ? 2.3 : 1.8} />
                    {path === '/' && session && !active && (
                      <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </div>
                  <span className={`text-[11px] ${active ? 'font-semibold' : 'font-medium'}`}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
