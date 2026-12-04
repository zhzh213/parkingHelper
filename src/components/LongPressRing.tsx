import React, { useEffect, useRef, useState } from 'react';

interface LongPressRingProps {
  onComplete: () => void;
  duration?: number; // ms
  disabled?: boolean;
  tone?: 'primary' | 'emerald' | 'amber' | 'red';
  size?: number;
  children: React.ReactNode;
}

const TONE_STYLES = {
  primary: {
    ring: '#0ea5e9',
    bg: 'from-sky-500 to-blue-600 dark:from-sky-400 dark:to-blue-600',
    shadow: 'shadow-sky-500/25 dark:shadow-sky-500/20',
    track: 'stroke-sky-500/15 dark:stroke-sky-400/15',
  },
  emerald: {
    ring: '#10b981',
    bg: 'from-emerald-500 to-teal-600 dark:from-emerald-400 dark:to-teal-600',
    shadow: 'shadow-emerald-500/25 dark:shadow-emerald-500/20',
    track: 'stroke-emerald-500/15 dark:stroke-emerald-400/15',
  },
  amber: {
    ring: '#f59e0b',
    bg: 'from-amber-500 to-orange-500 dark:from-amber-400 dark:to-orange-500',
    shadow: 'shadow-amber-500/25 dark:shadow-amber-500/20',
    track: 'stroke-amber-500/15 dark:stroke-amber-400/15',
  },
  red: {
    ring: '#ef4444',
    bg: 'from-rose-500 to-red-600 dark:from-rose-500 dark:to-red-600',
    shadow: 'shadow-rose-500/30 dark:shadow-rose-500/25',
    track: 'stroke-rose-500/15 dark:stroke-rose-400/15',
  },
} as const;

export const LongPressRing: React.FC<LongPressRingProps> = ({
  onComplete,
  duration = 700,
  disabled = false,
  tone = 'primary',
  size = 188,
  children,
}) => {
  const [pressing, setPressing] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1

  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const activePointerId = useRef<number | null>(null);
  const completedRef = useRef(false);

  const stop = (reset = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activePointerId.current = null;
    startPointRef.current = null;
    setPressing(false);
    if (reset) setProgress(0);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || completedRef.current || activePointerId.current !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointerId.current = e.pointerId;
    startPointRef.current = { x: e.clientX, y: e.clientY };
    startTimeRef.current = performance.now();
    setPressing(true);
    setProgress(0);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(15);
    }

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startTimeRef.current) / duration);
      setProgress(ratio);
      if (ratio < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        completedRef.current = true;
        stop(false);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([30, 35, 45]);
        }
        onComplete();
        setTimeout(() => {
          completedRef.current = false;
          setProgress(0);
        }, 380);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerId.current !== e.pointerId || !startPointRef.current) return;
    const dx = e.clientX - startPointRef.current.x;
    const dy = e.clientY - startPointRef.current.y;
    if (Math.hypot(dx, dy) > 26) {
      stop(true);
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    stop(true);
  };

  const strokeWidth = 6;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const style = TONE_STYLES[tone];

  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size }}
    >
      {/* Outer SVG progress ring */}
      <svg
        width={size}
        height={size}
        className="absolute inset-0 -rotate-90 pointer-events-none"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className={style.track}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={style.ring}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            opacity: progress > 0.01 ? 1 : 0,
            transition: pressing ? 'none' : 'opacity 180ms ease',
          }}
        />
      </svg>

      {/* Pressable inner disc */}
      <button
        type="button"
        disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          width: size - 24,
          height: size - 24,
          touchAction: 'none',
        }}
        className={`relative rounded-full bg-gradient-to-br ${style.bg} text-white shadow-xl ${style.shadow} flex flex-col items-center justify-center transition-transform duration-150 select-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          pressing ? 'scale-[0.94]' : 'scale-100 active:scale-[0.96]'
        }`}
      >
        <div className="pointer-events-none flex flex-col items-center justify-center px-3 text-center">
          {children}
        </div>
      </button>
    </div>
  );
};
