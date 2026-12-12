import React, { useState } from 'react';
import {
  Lock,
  Phone,
  KeyRound,
  User,
  Eye,
  EyeOff,
  Loader2,
  Server,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { checkServerHealth, getDefaultApiBaseUrl } from '../services/api';

interface AuthPanelProps {
  title?: string;
  subtitle?: string;
  onSuccess?: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  title = '登录查看附近停车场',
  subtitle = '登录后即可读取附近共享停车场并点星号加入收藏；您自己维护的停车场也会在启动时自动上传到服务器。未登录时本机所有功能均可正常使用。',
  onSuccess,
}) => {
  const { login, register, apiBaseUrl, updateApiBaseUrl } = useAppContext();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverInput, setServerInput] = useState(apiBaseUrl);
  const [testingHealth, setTestingHealth] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanedPhone = phone.replace(/[\s-]/g, '').trim();
    if (!/^1[3-9]\d{9}$/.test(cleanedPhone)) {
      setErrorMsg('请输入有效的 11 位中国大陆手机号');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('密码长度至少 6 位');
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setErrorMsg('两次输入的密码不一致');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(cleanedPhone, password);
      } else {
        await register(cleanedPhone, password, nickname.trim() || undefined);
      }
      onSuccess?.();
    } catch (err: any) {
      setErrorMsg(err?.message || (mode === 'login' ? '登录失败' : '注册失败'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestServer = async () => {
    setTestingHealth(true);
    setHealthStatus(null);
    try {
      const target = serverInput.trim();
      const res = await checkServerHealth(target || undefined);
      if (res.ok) {
        setHealthStatus({ ok: true, text: '后端与 PostgreSQL 连接正常' });
      } else {
        setHealthStatus({ ok: false, text: '后端返回异常状态' });
      }
    } catch (err: any) {
      setHealthStatus({ ok: false, text: err?.message || '无法连接服务器' });
    } finally {
      setTestingHealth(false);
    }
  };

  const defaultHint = getDefaultApiBaseUrl() || '默认同源代理 (/api)';

  return (
    <div className="px-4 pt-5 pb-8 space-y-4">
      <section className="surface-card rounded-3xl p-5 space-y-5">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center">
            <Lock size={22} />
          </div>
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{subtitle}</p>
        </div>

        {/* Mode Switch Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-white/6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`py-2 rounded-xl text-xs font-semibold transition ${
              mode === 'login'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            手机号登录
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErrorMsg(null);
            }}
            className={`py-2 rounded-xl text-xs font-semibold transition ${
              mode === 'register'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            注册新账号
          </button>
        </div>

        {/* Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              手机号
            </label>
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] focus-within:border-sky-500">
              <Phone size={15} className="text-slate-400 shrink-0" />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={11}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="请输入 11 位手机号"
                autoComplete="tel"
                className="flex-1 bg-transparent text-sm outline-none tabular-nums placeholder:text-slate-400"
              />
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                昵称（选填）
              </label>
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] focus-within:border-sky-500">
                <User size={15} className="text-slate-400 shrink-0" />
                <input
                  type="text"
                  maxLength={32}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="用于在共享停车场中展示（默认脱敏手机号）"
                  className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              密码
            </label>
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] focus-within:border-sky-500">
              <KeyRound size={15} className="text-slate-400 shrink-0" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入至少 6 位密码"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                确认密码
              </label>
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] focus-within:border-sky-500">
                <KeyRound size={15} className="text-slate-400 shrink-0" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="请再次输入密码"
                  autoComplete="new-password"
                  className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-2xl bg-sky-500 text-white text-sm font-semibold shadow-md shadow-sky-500/25 flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-60"
          >
            {submitting && <Loader2 size={16} className="animate-spin" />}
            <span>{mode === 'login' ? '登录并同步停车场' : '注册并登录'}</span>
          </button>
        </form>
      </section>

      {/* Collapsible Backend Server Config (especially handy for Mobile App) */}
      <section className="surface-card rounded-3xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowServerConfig((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400"
        >
          <span className="flex items-center gap-1.5">
            <Server size={14} /> 后端服务地址配置（手机端连接局域网时设置）
          </span>
          {showServerConfig ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showServerConfig && (
          <div className="px-4 pb-4 pt-1 space-y-2.5 border-t border-[var(--border-hairline)]">
            <p className="text-[11px] text-slate-400">
              当前默认：{defaultHint}。留空即使用默认地址，手机 App 可填写电脑局域网地址如{' '}
              <code className="text-sky-600 dark:text-sky-400">http://10.0.0.5:3001</code>
            </p>
            <input
              type="url"
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
              placeholder="例如：http://10.0.0.5:3001（留空使用默认）"
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-white/6 border border-[var(--border-hairline)] text-xs outline-none focus:border-sky-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => updateApiBaseUrl(serverInput)}
                className="py-2 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 text-xs font-semibold active:scale-[0.98] transition"
              >
                保存地址
              </button>
              <button
                type="button"
                disabled={testingHealth}
                onClick={() => void handleTestServer()}
                className="py-2 rounded-xl bg-slate-100 dark:bg-white/8 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 active:scale-[0.98] transition disabled:opacity-50"
              >
                {testingHealth && <Loader2 size={13} className="animate-spin" />}
                <span>测试连接</span>
              </button>
            </div>
            {healthStatus && (
              <div
                className={`flex items-center gap-1.5 text-xs ${
                  healthStatus.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {healthStatus.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                <span>{healthStatus.text}</span>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, authLoading } = useAppContext();

  if (authLoading) {
    return (
      <div className="px-4 py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 size={24} className="animate-spin text-sky-500" />
        <span className="text-xs">正在验证登录状态...</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthPanel />;
  }

  return <>{children}</>;
};
