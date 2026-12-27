'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/app/globals.css';
import '@/components/workspace/workspace.css';
import '@/components/workspace/qy-unified.css';

export default function RootLayout({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { retry: false, staleTime: 1000 },
  } }));
  return <html lang="zh-CN" className="ops-document">
    <head><title>清扬 DataOps · 数据加工厂</title></head>
    <body><QueryClientProvider client={client}>{children}</QueryClientProvider></body>
  </html>;
}
