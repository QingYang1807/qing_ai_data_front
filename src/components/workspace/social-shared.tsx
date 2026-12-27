import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import { Check, ImageOff, X } from 'lucide-react';
import type { Evidence } from './social-model';

export function Dialog({
  title,
  children,
  close,
  action,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  action: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'sm-dialog' + (wide ? ' wide' : '')}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sm-box">
        <header>
          <h2>{title}</h2>
          <button type="button" data-qy-action={action} aria-label="关闭" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Icon({ id, name }: { id: string; name?: string }) {
  const symbol = {
    weibo: (
      <svg viewBox="0 0 32 32">
        <path fill="#e61520" d="M3 18Q4 13 11 9Q18 5 16 11Q23 8 23 13Q31 16 26 22Q22 27 14 27Q1 27 3 18" />
        <ellipse cx="14" cy="20" rx="9" ry="5.7" fill="white" transform="rotate(-10 14 20)" />
        <ellipse cx="14" cy="20" rx="5" ry="4.3" />
        <circle fill="white" cx="12.6" cy="21" r="1.5" />
        <circle fill="white" cx="15.6" cy="19" r=".8" />
        <path
          stroke="#ff8700"
          strokeLinecap="round"
          strokeWidth="2.5"
          fill="none"
          d="M21 5Q31 4 30 12M21 9Q26 8 26 12"
        />
      </svg>
    ),
    wechat: (
      <svg viewBox="0 0 32 32">
        <g fill="currentColor" stroke="white">
          <path d="M6 20C-4 15 1 3 11 3C25 3 25 20 11 20L5 23Z" />
          <path d="M23 27C9 28 8 11 22 11C31 11 36 21 28 25L29 29Z" />
        </g>
        <g fill="white">
          {[
            [7, 10],
            [15, 10],
            [19, 17],
            [25, 17],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="1.2" />
          ))}
        </g>
      </svg>
    ),
    zhihu: '知',
    xiaohongshu: '小红书',
    douyin: (
      <svg viewBox="0 0 32 32">
        <path fill="white" d="M16 5H20Q21 10 26 10V14Q23 14 20 12V20A7 7 0 1 1 13 13V17A3 3 0 1 0 16 20Z" />
      </svg>
    ),
    bilibili: (
      <svg viewBox="0 0 32 32" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <rect x="3" y="8" width="26" height="20" rx="5" />
        <path d="M13 8L10 4M20 8L23 4M8 17L11 16M21 16L24 17M13 22Q16 24 19 22" />
      </svg>
    ),
  };
  return (
    <span className="sm-icon" data-source={id} aria-hidden="true">
      {Object.prototype.hasOwnProperty.call(symbol, id) ? symbol[id as keyof typeof symbol] : name?.slice(0, 1)}
    </span>
  );
}

export function Tick({ checked }: { checked: boolean }) {
  return (
    <span className={'sm-tick' + (checked ? ' checked' : '')}>
      {checked && <Check size={16} strokeWidth={3} />}
    </span>
  );
}

export function Marked({
  text,
  evidence,
  highlight,
  jump,
}: {
  text?: string;
  evidence?: Evidence[];
  highlight?: boolean;
  jump?: (start: number) => void;
}) {
  if (!text || !evidence?.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  const lines = (value: string, at: number) =>
    value.split('\n').map((line, i) => (
      <span key={at + '-' + i} className={i ? 'sm-newline' : undefined}>
        {line}
      </span>
    ));
  const chars = text;
  let offset = 0;
  for (const range of [...evidence].sort((a, b) => a.start - b.start)) {
    if (
      range.start < offset ||
      range.end <= range.start ||
      range.end > chars.length ||
      chars.slice(range.start, range.end) !== range.text
    )
      continue;
    parts.push(lines(chars.slice(offset, range.start), offset));
    parts.push(
      jump ? (
        <button
          key={range.start}
          className="sm-mark"
          type="button"
          data-qy-action="S-mark.jump"
          data-qy-anchor={highlight && !offset ? 'S-mark' : undefined}
          onClick={() => jump(range.offset ?? range.start)}
        >
          {range.text}
        </button>
      ) : (
        <mark key={range.start} data-offset={range.start}>
          {range.text}
        </mark>
      ),
    );
    offset = range.end;
  }
  parts.push(lines(chars.slice(offset), offset));
  return <>{parts}</>;
}

export function Photo({
  url,
  alt,
  open,
  action,
}: {
  url: string;
  alt: string;
  open?: () => void;
  action: string;
}) {
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  return (
    <button
      type="button"
      data-qy-action={action}
      className="sm-photo"
      aria-label={failed ? '媒体加载失败，重试' : alt}
      onClick={() => {
        if (failed) {
          setFailed(false);
          setAttempt(attempt + 1);
        } else open?.();
      }}
    >
      {failed ? (
        <>
          <ImageOff size={16} />
          重试
        </>
      ) : (
        <Image
          unoptimized
          width={620}
          height={178}
          key={attempt}
          alt={alt}
          src={url}
          onError={() => setFailed(true)}
          referrerPolicy="no-referrer"
        />
      )}
    </button>
  );
}
