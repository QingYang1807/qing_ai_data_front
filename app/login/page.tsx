'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Database, GitBranch, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FormEvent } from 'react';
import { api, post } from '@/components/workspace/api';
import { researchSearch } from '@/components/workspace/navigation';
import { Brand, ErrorNotice } from '@/components/workspace/shared';

export default function Login() {
  const router = useRouter();
  const client = useQueryClient();
  const login = useMutation({
    mutationFn: (body: { username: string; password: string }) => api<{ username: string }>('/login', post(body)),
    onSuccess: (account) => {
      client.clear();
      client.setQueryData(['session'], account);
      router.replace('/dashboard' + researchSearch(new URLSearchParams(window.location.search)));
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    login.mutate({ username: String(form.get('username')), password: String(form.get('password')) });
  }

  return <main className="ops-login">
    <div className="ops-login-top"><Brand /></div>
    <div className="ops-login-layout">
      <div className="ops-login-intro">
        <h1>数据加工厂</h1>
        <p>把文档、表格、图片或录音交给 DataOps Agent，跟进任务并取回结果。</p>
        <ul>
          <li><Database size={19} aria-hidden="true" />文档提取、语音转写和表格清洗</li>
          <li><GitBranch size={19} aria-hidden="true" />制作训练集与评测集，追溯每个版本</li>
          <li><ShieldCheck size={19} aria-hidden="true" />为应用和 Agent 授权访问数据</li>
        </ul>
      </div>
      <section className="ops-login-card" aria-labelledby="login-title">
        <h2 id="login-title">登录工作台</h2>
        <p>使用管理员提供的账号登录。</p>
        <form className="ops-form" onSubmit={submit}>
          <label>账号<input name="username" autoComplete="username" required maxLength={64} /></label>
          <label>密码<input name="password" autoComplete="current-password" type="password" required maxLength={256} /></label>
          <ErrorNotice error={login.error} />
          <button type="submit" className="ops-button ops-primary" disabled={login.isPending}>
            {login.isPending ? '正在验证' : '登录'}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </form>
      </section>
    </div>
  </main>;
}
