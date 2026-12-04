import React, { useState } from 'react';
import { X, Share2, Copy, Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { copyToClipboard } from '../utils';
import { useAppContext } from '../context/AppContext';

interface QrModalProps {
  open: boolean;
  title: string;
  qrCode: string;
  paymentAccount?: string;
  note?: string;
  onClose: () => void;
}

export const QrModal: React.FC<QrModalProps> = ({
  open,
  title,
  qrCode,
  paymentAccount,
  note,
  onClose,
}) => {
  const { showToast } = useAppContext();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleCopyAccount = async () => {
    if (!paymentAccount) return;
    const ok = await copyToClipboard(paymentAccount);
    if (ok) {
      setCopied(true);
      showToast(`已复制「${paymentAccount}」`, 'success');
      setTimeout(() => setCopied(false), 1800);
    } else {
      showToast('复制失败', 'error');
    }
  };

  const handleSaveOrShare = async () => {
    if (!qrCode || saving) return;
    setSaving(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const base64Data = qrCode.includes(',') ? qrCode.split(',')[1] : qrCode;
        const filename = `parking_qr_${Date.now()}.jpg`;
        const saved = await Filesystem.writeFile({
          path: filename,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title: `${title} 缴费二维码`,
          files: [saved.uri],
        });
      } else {
        const a = document.createElement('a');
        a.href = qrCode;
        a.download = `${title || 'parking'}_qrcode.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast('已下载二维码图片', 'success');
      }
    } catch (err: any) {
      if (err?.message && !String(err.message).toLowerCase().includes('cancel')) {
        showToast('分享或保存失败', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-modal-in w-full max-w-sm surface-card rounded-3xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">缴费二维码预览</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-500 dark:text-slate-300"
          >
            <X size={18} />
          </button>
        </div>

        {/* High-contrast white frame for reliable scanning */}
        <div className="bg-white rounded-2xl p-4 flex items-center justify-center aspect-square shadow-inner border border-slate-100">
          <img
            src={qrCode}
            alt="缴费二维码"
            className="w-full h-full object-contain rounded-lg"
          />
        </div>

        {note && (
          <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-white/5 rounded-xl px-3 py-2">
            {note}
          </p>
        )}

        <div className="flex gap-2.5">
          {paymentAccount && (
            <button
              type="button"
              onClick={handleCopyAccount}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl text-sm font-medium bg-slate-100 dark:bg-white/8 text-slate-700 dark:text-slate-200 active:scale-[0.98] transition"
            >
              {copied ? <Check size={16} className="text-emerald-500" /> : <Copy size={16} />}
              <span className="truncate">复制公众号</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveOrShare}
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-2xl text-sm font-semibold bg-sky-500 text-white active:scale-[0.98] transition disabled:opacity-60"
          >
            <Share2 size={16} />
            <span>{Capacitor.isNativePlatform() ? '分享 / 保存' : '下载图片'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
