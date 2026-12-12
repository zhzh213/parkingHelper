import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AuthPanel } from '../components/AuthGate';
import { useAppContext } from '../context/AppContext';
import { CheckCircle2, LogOut, Compass } from 'lucide-react';

export const Auth: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isAuthenticated, logout } = useAppContext();
  const redirect = searchParams.get('redirect') || '/nearby';

  if (isAuthenticated && user) {
    return (
      <div className="px-4 pt-6 pb-8">
        <section className="surface-card rounded-3xl p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 size={24} />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">已登录</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {user.nickname}（{user.maskedPhone}）
            </p>
          </div>
          <div className="space-y-2 pt-2">
            <button
              type="button"
              onClick={() => navigate('/nearby', { replace: true })}
              className="w-full py-3 rounded-2xl bg-sky-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Compass size={16} />
              <span>查看附近停车场</span>
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="w-full py-2.5 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <LogOut size={15} />
              <span>退出登录</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <AuthPanel
      title="登录查看附近停车场"
      subtitle="登录后即可读取附近共享停车场并一键星标收藏，同时您自己维护的停车场会自动同步上传到服务器。未登录时本机所有功能均可正常使用。"
      onSuccess={() => {
        navigate(redirect, { replace: true });
      }}
    />
  );
};
