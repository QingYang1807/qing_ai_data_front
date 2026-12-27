'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, jsonRequest, type Workspace } from './api';
import { canOpenView, dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, ErrorNotice } from './shared';
import './model-settings.css';

type ModelProfile = {
  source: 'system' | 'workspace';
  model: string;
  base_url: string;
  key_set: boolean;
  available: boolean;
  local: boolean;
};
type Catalog = { models: string[]; latency_ms: number };
type Probe = { model: string; latency_ms: number };
type Operation = 'test' | 'save' | 'restore';

export function ModelSettings({ workspace }: { workspace: Workspace }) {
  const path = '/workspaces/' + workspace.id + '/model-settings';
  const query = useQuery({
    queryKey: [workspace.id, 'model-settings'],
    queryFn: ({ signal }) => api<ModelProfile>(path, { signal }),
    refetchOnWindowFocus: false,
  });

  return (
    <div className="model-settings">
      <header>
        <div>
          <h1>系统设置</h1>
          <p>管理「{workspace.name}」的模型与连接。更改将应用于此工作区的所有成员。</p>
        </div>
        {canOpenView(workspace, 'search-admin') && (
          <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view:'search-admin' })}>
            搜索服务 <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        )}
        {canOpenView(workspace, 'factory') && (
          <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'factory' })}>
            返回工作台 <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        )}
      </header>
      {query.isPending && <Busy label="读取模型配置…" />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && <Connection key={workspace.id} workspace={workspace} path={path} current={query.data} />}
    </div>
  );
}

function Connection({ workspace, path, current }: { workspace: Workspace; path: string; current: ModelProfile }) {
  const client = useQueryClient();
  const key = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ base?: string; model?: string }>({});
  const [entered, setEntered] = useState(false);
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [expanded, setExpanded] = useState(!current.key_set);
  const base = draft.base ?? current.base_url;
  const sameAddress = base.trim().replace(/\/+$/, '') === current.base_url.replace(/\/+$/, '');
  const reuse = sameAddress && current.key_set;
  const model = draft.model ?? (sameAddress ? current.model : '');
  const changed = entered || !sameAddress || model !== current.model;
  const custom = current.source === 'workspace';

  // Never put a key in React state, query identifiers, mutation variables or browser storage.
  function connection() {
    return { base_url: base.trim(), api_key: entered ? key.current?.value.trim() : undefined };
  }

  const catalog = useQuery({
    // A new edit detaches the previous request, including late results for an earlier key.
    queryKey: [workspace.id, 'model-catalog', revision, current.base_url],
    queryFn: ({ signal }) => api<Catalog>(path + '/models', { ...jsonRequest('POST', connection()), signal }),
    enabled: reuse && !entered,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const action = useMutation({
    gcTime: 0,
    mutationFn: (operation: Operation): Promise<ModelProfile | Probe> => {
      if (operation === 'restore') return api<ModelProfile>(path, { method: 'DELETE' });
      const body = { ...connection(), model };
      if (operation === 'test') return api<Probe>(path + '/test', jsonRequest('POST', body));
      return api<ModelProfile & Probe>(path, jsonRequest('PUT', body));
    },
    onSuccess: (result) => {
      if (!('source' in result)) return;
      reset(result);
      client.setQueryData([workspace.id, 'model-settings'], result);
      void client.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey.some(
            (part) =>
              typeof part === 'string' &&
              [
                'agent-model',
                'agent-status',
                'factory-caps',
                'operators',
                'job-operators',
                'workflow-source-operators',
              ].includes(part),
          ),
      });
    },
  });

  const submitted = action.isPending && action.variables !== 'test';
  useUnsavedWarning(changed, submitted);
  function reset(profile: ModelProfile) {
    if (key.current) key.current.value = '';
    setEntered(false);
    setDraft({});
    setConfirm(false);
    setExpanded(!profile.key_set);
    setRevision((value) => value + 1);
  }
  function edit() {
    action.reset();
    setConfirm(false);
  }
  const testing = action.isPending && action.variables === 'test';
  const saving = action.isPending && action.variables === 'save';
  const loading = catalog.isFetching;
  const models = catalog.data?.models ?? [];
  const missing = !!model && !models.includes(model);
  const options = (missing ? [model, ...models] : models).map((id) => ({
    id,
    label: id,
    detail: sameAddress && id === current.model && current.available ? '当前生效' : undefined,
    disabled: missing && id === model,
  }));
  const canLoad = !!base.trim() && (reuse || entered);
  const canTest = canLoad && !!model && !loading && (!missing || (sameAddress && model === current.model));

  return (
    <div className="model-layout">
      <form
        className="model-connection"
        data-unsaved={changed}
        data-submitted={submitted}
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (action.isPending || loading || confirm) return;
          const button = (event.nativeEvent as SubmitEvent).submitter;
          const operation = button?.getAttribute('value');
          if (operation === 'save' && changed && canTest) return action.mutate('save');
          if (operation === 'test' && canTest) return action.mutate('test');
          if (canLoad) void catalog.refetch();
        }}
      >
        <div className="model-title">
          <span className="model-icon"><Bot size={20} aria-hidden="true" /></span>
          <h2>模型设置</h2>
          {changed && <span className="model-pending" role="status">未保存</span>}
        </div>
        <fieldset disabled={action.isPending || confirm}>
          <button
            type="button"
            className="model-disclosure"
            aria-expanded={expanded}
            aria-controls="model-credentials"
            onClick={() => setExpanded(!expanded)}
          >
            <Server size={17} aria-hidden="true" />
            <strong>服务连接</strong>
            <span>{sameAddress ? current.base_url || '待配置' : '地址已修改'}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id="model-credentials" hidden={!expanded}>
            <label htmlFor="model-base">接口地址 <span>Base URL</span></label>
            <div className="model-field">
              <Link2 size={16} aria-hidden="true" />
              <input
                id="model-base"
                type="url"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={512}
                placeholder="https://api.example.com/v1"
                value={base}
                aria-describedby="model-base-tip"
                onInvalid={() => setExpanded(true)}
                onChange={(event) => {
                  edit();
                  if (key.current) key.current.value = '';
                  setEntered(false);
                  setRevision((value) => value + 1);
                  setDraft({ base: event.target.value });
                }}
              />
            </div>
            <p id="model-base-tip">
              填写兼容 OpenAI 的接口根地址，通常以 <code>/v1</code> 结尾。
              {current.local ? <>本机 Ollama 可填 <code>http://localhost:11434/api</code>。</> : '仅支持公网 HTTPS。'}
            </p>
            <label htmlFor="model-secret">接口密钥 <span>API Key</span></label>
            <div className="model-field">
              <KeyRound size={16} aria-hidden="true" />
              <input
                id="model-secret"
                ref={key}
                type="password"
                required={!reuse}
                maxLength={4096}
                autoComplete="new-password"
                aria-describedby="model-secret-tip"
                placeholder={reuse ? '留空沿用已有密钥' : '输入该服务的密钥'}
                onInvalid={() => setExpanded(true)}
                onChange={(event) => {
                  edit();
                  setEntered(!!event.target.value.trim());
                  setRevision((value) => value + 1);
                  setDraft({ base });
                }}
              />
            </div>
            <p id="model-secret-tip">
              {!sameAddress ? '地址已变更，需提供新密钥。' : '已保存的密钥不会回显。更换地址会清空新输入的密钥。'}
              {current.local && <>本机 Ollama 无需认证时可填 <code>ollama</code>。</>}
            </p>
          </div>
          <div className="model-picker">
            <FieldSelect
              label="默认模型"
              value={model || null}
              options={options}
              searchable
              disabled={action.isPending || confirm || loading || !models.length}
              placeholder={loading ? '正在加载模型…' : models.length ? '请选择模型' : '暂无可选模型'}
              onChange={(id) => {
                edit();
                setDraft({ ...draft, model: id });
              }}
            />
            <button
              className="ops-button"
              type="submit"
              value="load"
              disabled={loading || !canLoad}
              aria-label={catalog.data ? '刷新模型列表' : '加载模型列表'}
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              {loading ? '加载中' : catalog.data ? '刷新' : '加载列表'}
            </button>
          </div>
          <div className="model-hint" role="status">
            {loading ? '正在向服务获取模型列表…'
              : !canLoad ? '请先填写服务地址和密钥，再加载列表。'
              : catalog.error ? (models.length ? '刷新失败，暂时保留上次加载的列表。' : '无法加载模型列表。')
              : !catalog.data ? '连接信息已更改，请加载列表后选择模型。'
              : !models.length ? '服务未返回模型。请确认当前密钥有模型访问权限。'
              : <>已加载 {models.length} 个模型 · {catalog.data.latency_ms.toLocaleString()} ms，展开列表可搜索。</>}
          </div>
          <ErrorNotice error={catalog.error} />
          {missing && catalog.data && !loading && (
            <p className="model-warning">列表中没有「{model}」。已保留原选择，请确认模型权限或选择其他模型。</p>
          )}
          <p className="model-note">
            <ShieldCheck size={16} aria-hidden="true" />
            请选择支持对话和 JSON 输出的模型。测试和保存各发送一次简短请求，不含业务数据。验证通过后才会保存。
          </p>
          <div className="ops-actions">
            {changed && (
              <button
                className="ops-link"
                type="button"
                onClick={() => {
                  if (entered && !window.confirm('放弃本次修改并清空新输入的密钥？')) return;
                  edit();
                  reset(current);
                }}
              >
                放弃修改
              </button>
            )}
            <button className="ops-button" type="submit" value="test" disabled={!canTest}>
              {testing ? <Loader2 size={16} className="animate-spin" /> : <Activity size={16} />}
              {testing ? '正在测试…' : '测试连接'}
            </button>
            <button className="ops-button ops-primary" type="submit" value="save" disabled={!changed || !canTest}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {saving ? '验证并保存中…' : '保存并启用'}
            </button>
          </div>
        </fieldset>
        {action.variables !== 'restore' && <ErrorNotice error={action.error} />}
        {action.isSuccess && (
          <p className="model-success" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>
              {action.variables === 'restore'
                ? '已恢复系统默认配置。'
                : action.variables === 'save'
                  ? '已保存并启用，新请求将使用 '
                  : '连接测试通过，未更改配置。'}
              {'latency_ms' in action.data &&
                action.data.model + ' · ' + action.data.latency_ms.toLocaleString() + ' ms'}
            </span>
          </p>
        )}
      </form>
      <aside aria-label="当前配置">
        <div className="model-active">
          <div className="model-title">
            <h2>{current.available ? '当前生效' : '当前配置'}</h2>
            <span>{custom ? '工作区自定义' : '系统默认'}</span>
          </div>
          <strong dir="auto">{current.available ? current.model : '尚未配置模型'}</strong>
          <p>{current.base_url}</p>
          {custom && !current.key_set && <p role="alert">已保存的密钥不可用。请重新填写密钥或恢复系统默认配置。</p>}
          {changed && <p>保存成功前，当前配置保持不变。</p>}
        </div>
        <section>
          <h3>生效范围</h3>
          <p>保存后，新的 AI 对话请求、应用委托、文本摘要和分类将使用所选模型。相关内容会发送给该服务商。</p>
          <p>本地训练集拟题仍使用原有配置。</p>
        </section>
        {custom && (
          <section>
            {!confirm ? (
              <button
                type="button"
                className="ops-link"
                disabled={action.isPending}
                onClick={() => {
                  action.reset();
                  setConfirm(true);
                }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                恢复系统默认
              </button>
            ) : (
              <>
                <h3>恢复系统默认设置？</h3>
                <p>将清除当前工作区的自定义连接和密钥，放弃未保存的修改。</p>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="ops-button ops-danger"
                    disabled={action.isPending}
                    onClick={() => action.mutate('restore')}
                  >
                    {action.isPending ? '正在恢复…' : '确认恢复'}
                  </button>
                  <button className="ops-button" type="button" disabled={action.isPending} onClick={edit}>
                    取消
                  </button>
                </div>
                <ErrorNotice error={action.error} />
              </>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}

function useUnsavedWarning(changed: boolean, submitted: boolean) {
  useEffect(() => {
    if (!changed && !submitted) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function navigate(event: MouseEvent) {
      if (!(event.target instanceof Element) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest('a[href]');
      if (link instanceof HTMLAnchorElement) {
        if (link.target === '_blank' || link.pathname !== location.pathname || link.search === location.search) return;
      } else if (!event.target.closest('.ops-logout')) return;
      if (window.confirm(submitted
        ? '请求已提交，离开后仍可能生效。确定离开？'
        : '模型设置尚未保存。放弃修改并离开？')) return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', navigate, true);
    };
  }, [changed, submitted]);
}
