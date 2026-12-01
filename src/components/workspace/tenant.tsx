'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, UserPlus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { api, formatDate, jsonRequest, type MenuKey, type Page, post, type Tenant, type TenantMember, type TenantRole, tenantRoleNames } from './api';
import { consoleViews, menuNames } from './navigation';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

const menuOptions = ['agent', ...consoleViews] as const;

type TenantAudit = { id: string; actor: string; action: string; target: string; created_at: string };
const actions: Record<string, string> = {
  'tenant.created': '创建租户', 'tenant.menus_updated': '修改租户菜单',
  'tenant.member_added': '添加成员', 'tenant.member_updated': '更新成员权限', 'tenant.member_removed': '移除成员',
  'tenant.user_created': '创建账号', 'workspace.created': '创建工作区',
};

export function TenantSettings({ tenant, username }: { tenant: Tenant; username: string }) {
  const [offset, setOffset] = useState(0);
  const path = '/tenants/' + encodeURIComponent(tenant.id);
  const audit = useQuery({ queryKey: ['tenant-audit', tenant.id, offset], queryFn: () => api<Page<TenantAudit>>(path + '/audit?offset=' + offset) });

  return <div className="ops-stack">
    <header className="ops-page-head ops-tenant-head">
      <h1>租户管理</h1><p>{tenant.name} · {tenantRoleNames[tenant.role]}</p>
    </header>
    <TenantMenus tenant={tenant} path={path} />
    <TenantMembers tenant={tenant} path={path} username={username} />
    <Panel title="租户审计" action={<button type="button" className="ops-button" onClick={() => void audit.refetch()}>刷新</button>}>
      {audit.isPending && <Busy />}
      <ErrorNotice error={audit.error} retry={() => void audit.refetch()} />
      {audit.data?.items.length === 0 && <Empty title="暂无租户操作记录" />}
      {!!audit.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>操作</th><th>执行者</th><th>对象</th><th>时间</th></tr></thead>
        <tbody>{audit.data.items.map(item => <tr key={item.id}>
          <td>{actions[item.action] ?? item.action}</td><td>{item.actor}</td>
          <td>{item.target}</td><td>{formatDate(item.created_at)}</td>
        </tr>)}</tbody>
      </table></div>}
      {audit.data && <Pager offset={offset} next={audit.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

function TenantMenus({ tenant, path }: { tenant: Tenant; path: string }) {
  const [draft, setDraft] = useState<MenuKey[]>();
  const client = useQueryClient();
  const menus = draft ?? tenant.enabled_menus;
  const dirty = menuOptions.some(key => menus.includes(key) !== tenant.enabled_menus.includes(key));
  const save = useMutation({
    mutationFn: (enabled: MenuKey[]) => api<Tenant>(path + '/menus', jsonRequest('PUT', { menus: enabled })),
    onSuccess: async item => {
      client.setQueryData<{ items: Tenant[] }>(['tenants'], data => data && ({ items: data.items.map(entry => entry.id === item.id ? item : entry) }));
      await refreshTenant(client, tenant.id);
      setDraft(undefined);
    },
  });

  return <Panel title="租户菜单">
    <form className="ops-form" onSubmit={event => { event.preventDefault(); save.mutate(menus); }}>
      <p className="ops-muted">关闭的菜单将在此租户的全部工作区停用。租户管理员仍可访问本页。</p>
      <MenuChecks label="开放的菜单" menus={menus} onChange={value => { save.reset(); setDraft(value); }} disabled={save.isPending} />
      <ErrorNotice error={save.error} />
      <div className="ops-actions">
        <button type="submit" className="ops-button ops-primary" disabled={!dirty || save.isPending}>{save.isPending ? '正在保存' : '保存租户菜单'}</button>
        {dirty && <button type="button" className="ops-button" disabled={save.isPending} onClick={() => { save.reset(); setDraft(undefined); }}>取消更改</button>}
        {save.isSuccess && !dirty && <span className="ops-muted" role="status">租户菜单已保存</span>}
      </div>
    </form>
  </Panel>;
}

type Editing = { kind: 'create' | 'add' } | { kind: 'edit'; member: TenantMember };
type MemberChange = TenantMember & { password?: string };

function TenantMembers({ tenant, path, username }: { tenant: Tenant; path: string; username: string }) {
  const [editing, setEditing] = useState<Editing>();
  const [removing, setRemoving] = useState<string>();
  const client = useQueryClient();
  const members = useQuery({ queryKey: ['tenant-members', tenant.id], queryFn: () => api<{ items: TenantMember[] }>(path + '/members') });
  const save = useMutation({
    gcTime: 0,
    mutationFn: (input: MemberChange) => input.password ? api<void>(path + '/users', post(input)) :
      api<void>(path + '/members/' + encodeURIComponent(input.username), jsonRequest('PUT', { role: input.role, menus: input.menus })),
    onSuccess: async () => { await refreshTenant(client, tenant.id); setEditing(undefined); save.reset(); },
  });
  const remove = useMutation({
    mutationFn: (name: string) => api<void>(path + '/members/' + encodeURIComponent(name), { method: 'DELETE' }),
    onSuccess: async () => { await refreshTenant(client, tenant.id); setRemoving(undefined); },
  });
  const busy = save.isPending || remove.isPending;

  function edit(value: Editing) {
    setRemoving(undefined);
    remove.reset();
    save.reset();
    setEditing(value);
  }

  return <Panel title="租户成员" action={<div className="ops-actions">
    <button className="ops-button" type="button" disabled={busy} onClick={() => edit({ kind: 'add' })}><UserPlus size={15} aria-hidden="true" />添加已有账号</button>
    <button className="ops-button ops-primary" type="button" disabled={busy} onClick={() => edit({ kind: 'create' })}><Plus size={15} aria-hidden="true" />创建账号</button>
  </div>}>
    {editing && <MemberEditor key={editing.kind === 'edit' ? editing.member.username : editing.kind} editing={editing} tenant={tenant}
      saving={save.isPending} error={save.error} onSave={value => save.mutate(value)} onClose={() => { save.reset(); setEditing(undefined); }} />}
    {members.isPending && <Busy />}
    <ErrorNotice error={members.error} retry={() => void members.refetch()} />
    <ErrorNotice error={remove.error} />
    {members.data?.items.length === 0 && <Empty title="暂无租户成员" />}
    {!!members.data?.items.length && <ul className="ops-tenant-members">
      {members.data.items.map(member => <li key={member.username}>
        <div className="ops-member-info">
          <strong>{member.username}</strong>
          <span>{tenantRoleNames[member.role]}{member.username === username && ' · 当前账号'}</span>
          <p>{member.menus === null ? '跟随租户菜单' : member.menus.length ? member.menus.map(key => menuNames[key]).join('、') : '无菜单权限'}</p>
        </div>
        {member.username !== username && <div className="ops-actions">
          {removing === member.username ? <>
            <span className="ops-muted">从租户移除此账号？</span>
            <button type="button" className="ops-button ops-danger" autoFocus disabled={busy} onClick={() => remove.mutate(member.username)}>确认移除</button>
            <button type="button" className="ops-button" disabled={busy} onClick={() => { setRemoving(undefined); remove.reset(); }}>取消</button>
          </> : <>
            <button type="button" className="ops-button" disabled={busy} onClick={() => edit({ kind: 'edit', member })}>修改权限</button>
            <button type="button" className="ops-button ops-danger" disabled={busy}
              onClick={() => { setEditing(undefined); remove.reset(); setRemoving(member.username); }}>移除</button>
          </>}
        </div>}
      </li>)}
    </ul>}
  </Panel>;
}

function MemberEditor({ editing, tenant, saving, error, onSave, onClose }: {
  editing: Editing; tenant: Tenant; saving: boolean; error: Error | null;
  onSave: (input: MemberChange) => void; onClose: () => void;
}) {
  const member = editing.kind === 'edit' ? editing.member : undefined;
  const [custom, setCustom] = useState(member?.menus != null);
  const [menus, setMenus] = useState<MenuKey[]>(member?.menus ?? tenant.enabled_menus);
  const [confirming, setConfirming] = useState<MemberChange>();
  const title = editing.kind === 'create' ? '创建账号' : editing.kind === 'add' ? '添加已有账号' : '修改权限';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      username: member?.username ?? String(form.get('username')).trim().toLowerCase(),
      role: form.get('role') as TenantRole,
      menus: custom ? menus : null,
      ...(editing.kind === 'create' && { password: String(form.get('password')) }),
    };
    if (member) return onSave(input);
    setConfirming(input);
  }

  return <div className="ops-member-editor">
    <h3>{title}{member && ' · ' + member.username}</h3>
    <form className="ops-form" onSubmit={submit} hidden={!!confirming}>
      <div className="ops-form-grid">
        {!member && <label>账号<input name="username" required minLength={3} maxLength={64}
          pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,63}" autoFocus autoComplete="off" disabled={saving} />
          {editing.kind === 'create' && <small>3–64 位字母、数字、点、下划线或连字符，以字母或数字开头。</small>}
        </label>}
        <label>租户角色<select name="role" defaultValue={member?.role ?? 'viewer'} autoFocus={!!member} disabled={saving}>
          {Object.entries(tenantRoleNames).map(([key, text]) => <option value={key} key={key}>{text}</option>)}
        </select></label>
        {editing.kind === 'create' && <label>初始密码<input type="password" name="password" minLength={12} maxLength={256}
          required autoComplete="new-password" disabled={saving} /><small>至少 12 个字符。</small></label>}
        <label>用户菜单<select value={custom ? 'custom' : 'inherit'} onChange={event => setCustom(event.target.value === 'custom')} disabled={saving}>
          <option value="inherit">跟随租户菜单</option><option value="custom">指定菜单</option>
        </select></label>
      </div>
      {custom && <MenuChecks label="为该账号开放的菜单" menus={menus} available={tenant.enabled_menus} onChange={setMenus} disabled={saving} />}
      {member && <ErrorNotice error={error} />}
      <div className="ops-actions">
        <button type="submit" className="ops-button ops-primary" disabled={saving}>{member ? '保存权限' : '核对并继续'}</button>
        <button type="button" className="ops-button" disabled={saving} onClick={onClose}>取消</button>
      </div>
    </form>
    {confirming && <div className="ops-form">
      <p className="ops-muted">{title} <strong>{confirming.username}</strong>，租户角色为 {tenantRoleNames[confirming.role]}。</p>
      <p className="ops-muted">{confirming.menus === null ? '菜单跟随租户设置。' :
        confirming.menus.length ? '开放菜单为 ' + confirming.menus.map(key => menuNames[key]).join('、') + '。' : '无菜单权限。'}</p>
      <ErrorNotice error={error} />
      <div className="ops-actions">
        <button type="button" className="ops-button ops-primary" autoFocus disabled={saving} onClick={() => onSave(confirming)}>
          {saving ? '正在提交' : editing.kind === 'create' ? '确认创建' : '确认添加'}
        </button>
        <button type="button" className="ops-button" disabled={saving} onClick={() => setConfirming(undefined)}>返回修改</button>
        <button type="button" className="ops-button" disabled={saving} onClick={onClose}>取消</button>
      </div>
    </div>}
  </div>;
}

function MenuChecks({ label, menus, onChange, disabled, available }: {
  label: string; menus: MenuKey[]; onChange: (menus: MenuKey[]) => void; disabled: boolean; available?: MenuKey[];
}) {
  return <fieldset className="ops-fieldset" disabled={disabled}>
    <legend>{label}</legend>
    {available && <p className="ops-muted">已关闭的租户菜单当前不会对该账号生效。</p>}
    <div className="ops-menu-options">
      {menuOptions.map(key => <label className="ops-checkbox" key={key}>
        <input type="checkbox" checked={menus.includes(key)} disabled={available && !available.includes(key)}
          onChange={event => onChange(event.target.checked ? [...menus, key] : menus.filter(item => item !== key))} />
        <span>{menuNames[key]}{available && !available.includes(key) && <small> · 租户已关闭</small>}</span>
      </label>)}
    </div>
  </fieldset>;
}

function refreshTenant(client: ReturnType<typeof useQueryClient>, tenant: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ['tenants'] }),
    client.invalidateQueries({ queryKey: ['workspaces'] }),
    client.invalidateQueries({ queryKey: ['tenant-members', tenant] }),
    client.invalidateQueries({ queryKey: ['tenant-audit', tenant] }),
  ]);
}
