'use client';

import { useEffect, useState } from 'react';
import { snapshotAge } from './iam-model';

export function SnapshotAge({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return <time dateTime={at > 0 ? new Date(at).toISOString() : undefined}>{snapshotAge(at, now)}</time>;
}
