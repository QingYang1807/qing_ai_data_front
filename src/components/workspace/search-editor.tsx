import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, ChevronRight, Ellipsis, Share2, LockKeyhole, Zap } from 'lucide-react';
import { ApiError } from './api';
import { commitPreview, iamWrite } from './iam-api';
import { Modal, Problem } from './iam-dialogs';
import { ProviderIcon } from './iam-icons';
import { formatTime } from './iam-model';
import { GrantMatrix, GrantSummary, useServiceGrants } from './search-grants';
import { CompanyDialog } from './search-company';
import { Credentials, Logs, Options, OutcomeDetail, Probe, Quota, RouteDialog, useRoute } from './search-dialogs';
import {
  canSubmit,
  format,
  groups,
  hasChanges,
  health,
  isCurrent,
  outcomes,
  ref,
  remaining,
  serviceDraft,
  sources,
  toggle,
  validateDraft,
  type Config,
  type Directory,
  type Draft,
  type Group,
  type Permission,
  type Receipt,
  type ServiceRow,
} from './search-model';

type Panel =
  | 'company'
  | 'options'
  | 'credentials'
  | 'more'
  | 'quota'
  | 'probe'
  | 'route'
  | 'save'
  | 'audit'
  | 'usage'
  | 'result'
  | 'clear'
  | 'archive'
  | 'status';
type Props = {
  username: string;
  workspace: string;
  path: string;
  data: Directory;
  permission: Permission;
  row: ServiceRow;
  group: Group;
  initial?: 'options' | 'add';
  focus: (row: ServiceRow) => void;
  openGroup: () => void;
  saved: (message: string, id?: string) => Promise<void>;
  reset: () => void;
  refresh: () => void;
};

export function ServiceEditor({
  username,
  workspace,
  path,
  data,
  permission,
  row,
  group,
  initial,
  focus,
  openGroup,
  saved,
  reset,
  refresh,
}: Props) {
  const { instance, product } = row;
  const [panel, open] = useState<Panel | undefined>(initial ? 'options' : undefined);
  const [local, write] = useState<Draft>();
  const [reason, explain] = useState('');
  const [ack, agree] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState<unknown>();
  const idem = useRef<string | undefined>(undefined);
  const draft = local ?? serviceDraft(product, instance);
  const config = draft.config;
  const families = [...new Set(group.rows.map((r) => r.product.family))];
  const siblings = families
    .map((f) => (f === product.family ? row : group.rows.find((r) => r.product.family === f)))
    .filter((r): r is ServiceRow => !!r);
  const grants = useServiceGrants(
    workspace,
    username,
    instance ? siblings.filter((r) => !!r.instance) : [],
    permission,
  );
  const policyDirty = !!grants.changes.length;
  const configDirty = instance ? !!local && hasChanges(draft, instance) : !!local || initial === 'add';
  const dirty = configDirty || policyDirty;
  const conflict = !!instance && draft.version !== instance.version;
  const mixed = configDirty && grants.changes.some((c) => 'key' in c && c.resource.instance !== instance?.id);
  const problem = mixed
    ? '配置只能与当前实例的授权一并提交。请撤回其他实例的草稿修改，分开提交。'
    : validateDraft(product, draft);
  const canRoute = permission('search.route.configure');
  const canStatus = permission('search.credentials.status');
  const canCreate = permission('search.provider.create');
  const canWrite = permission(instance?.configured ? 'search.credentials.rotate' : 'search.credentials.create');
  const canSave =
    ((instance && !configDirty) || canSubmit(draft, permission, instance)) &&
    (!policyDirty || (!!grants.preview?.can_commit && permission('iam.grants.commit') && !grants.pending)) &&
    (instance ? dirty : canCreate) &&
    !conflict &&
    !problem;
  const route = useRoute(path, product, instance, config.platforms[0] ?? 'internet', '', permission);
  const chain = route.data?.items.filter((i) => i.eligible);
  const quota = instance?.quota;
  const ratio = remaining(quota);
  const last = instance?.last_test;
  const tested = last && instance && isCurrent(instance);
  const technicalSuccess = tested && ['success', 'empty'].includes(last.status);
  const label = instance ? (health[instance.health] ?? instance.health) : '未配置';
  const credentialStatus = !product.fields.length
    ? '无需凭据'
    : !canStatus
      ? '无权查看'
      : draft.clear
        ? '待清除'
        : draft.credentials || draft.bind
          ? '待保存的新凭据'
          : !instance?.configured
            ? '未配置'
            : instance.credential_ref
              ? '•••••••••••• ' + instance.credential_ref.slice(-4)
              : '已配置';
  useEffect(() => {
    const notify = (value: boolean) =>
      window.dispatchEvent(new CustomEvent('dataops-workspace-dirty', { detail: value }));
    notify(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      notify(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
  function close() {
    open(undefined);
    fail(undefined);
  }
  function apply(d: Draft) {
    idem.current = undefined;
    write(d);
    close();
  }
  function update(changes: Partial<Config>) {
    apply({ ...draft, config: { ...config, ...changes } });
  }
  function cancel() {
    if (dirty && !window.confirm('确认丢弃配置、临时凭据和授权草稿？已提交的测试与余量校准不受影响。')) return;
    reset();
  }
  function requestSave() {
    idem.current = undefined;
    agree(false);
    explain('');
    open('save');
  }
  async function save() {
    if (!canSave || busy || (policyDirty && (!reason.trim() || !ack || !grants.preview))) return;
    lock(true);
    fail(undefined);
    const preview = grants.preview;
    const idempotency = idem.current ?? crypto.randomUUID();
    idem.current = idempotency;
    try {
      if (preview && Date.parse(preview.expires) <= Date.now()) {
        grants.retry();
        throw new Error('授权预览已过期，已重新计算，请再次核对。');
      }
      if (policyDirty && !configDirty && preview) {
        const receipt = await commitPreview(grants.path, preview, reason.trim(), idempotency);
        await saved(
          '授权已提交 · 策略版本 ' + receipt.published.policy + ' · 追踪号 ' + receipt.trace_id,
          instance?.id,
        );
      } else {
        const authorization =
          policyDirty && preview
            ? {
                preview_id: preview.preview_id,
                base: preview.base,
                draft_digest: preview.draft_digest,
                reason: reason.trim(),
                acknowledged_members: preview.members_affected,
              }
            : undefined;
        const receipt = await iamWrite<Receipt>(path, { ...draft, authorization }, idempotency);
        await saved(
          (draft.archive ? '实例已归档' : '配置已保存') +
            ' · 版本 ' +
            receipt.version +
            ' · 追踪号 ' +
            receipt.trace_id,
          draft.archive ? undefined : receipt.id,
        );
      }
      window.dispatchEvent(new Event('dataops-permissions-changed'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        write((prev) => (prev ? { ...prev, credentials: undefined, bind: undefined } : prev));
        agree(false);
        idem.current = undefined;
        refresh();
        grants.retry();
      }
      fail(e);
    } finally {
      lock(false);
    }
  }
  const shared = { path, data, permission, close };
  const form = { ...shared, draft, product, apply };
  const toggleFallback = (ids: string[], on: boolean) =>
    update({ fallback: ids.reduce((items, id) => toggle(items, id, on), config.fallback) });
  function capability(item: ServiceRow) {
    if (ref(item) !== ref(row)) {
      focus(item);
      return;
    }
    if (!item.instance) {
      open('options');
      return;
    }
    apply({ ...draft, enabled: !draft.enabled });
  }
  return (
    <section className="iam-card ss-detail" data-qy-anchor="A-detail" data-qy-action="A-detail.read">
      <header className="ss-detail-top">
        <button
          data-qy-action="A-table.expand"
          className="ss-provider"
          onClick={openGroup}
          title={draft.alias + ' · ' + product.name + ' · 查看全部产品与实例'}
        >
          <ProviderIcon name={product.provider} size={42} />
          <strong>{instance?.alias ?? product.name}</strong>
        </button>
        <span
          className={label === '已连接' ? 'ss-connected' : 'ss-muted'}
          title={'已保存版本 ' + draft.version + ' · ' + draft.alias}
        >
          <i className={'ss-dot' + (instance?.health === 'available' ? ' ss-live' : '')} />
          {label}
        </span>
        <button
          data-qy-anchor="A-other"
          data-qy-action="A-other.open"
          aria-label="更多操作"
          onClick={() => open('more')}
        >
          <Ellipsis size={24} />
        </button>
      </header>
      <section className="ss-secret">
        <div className="ss-pair">
          <strong>
            {product.fields.length === 1 ? product.fields[0].label : product.fields.length ? '配对凭据' : '访问凭据'}
          </strong>
          {!!product.fields.length && canWrite && (
            <button
              data-qy-anchor="A-replace"
              data-qy-action={instance?.configured ? 'A-replace.rotate' : 'A-key.create'}
              className="ss-link"
              onClick={() => open('credentials')}
            >
              {instance?.configured ? '更换密钥' : '配置密钥'}
            </button>
          )}
        </div>
        <button
          data-qy-anchor="A-key"
          data-qy-action="A-key.status"
          className="ss-key-status"
          onClick={() => open('status')}
          disabled={!canStatus}
        >
          <LockKeyhole size={18} />
          {credentialStatus}
        </button>
      </section>
      <div className="ss-abilities" data-qy-anchor="A-abilities">
        {siblings.map((item) => {
          const current = ref(row) === ref(item);
          const on = current ? draft.enabled : !!item.instance?.enabled;
          const family = item.product.family;
          return (
            <button
              key={family}
              role="checkbox"
              aria-checked={on}
              title={item.product.name + ' · ' + (current ? '更改启用状态，保存后生效' : '切换至此产品独立编辑')}
              disabled={
                current &&
                (!permission('search.product.configure') ||
                  (!instance && !canCreate) ||
                  (!!instance &&
                    !permission('search.provider.toggle', on ? 'search.provider.disable' : 'search.provider.enable')))
              }
              data-qy-action={'A-abilities.' + family}
              onClick={() => capability(item)}
            >
              <span className={'ss-tick' + (on ? ' allow' : '')}>{on && <Check size={16} />}</span>
              {groups[family]} {family === 'search' ? 'Search' : family === 'fetch' ? 'Fetch' : ''}
            </button>
          );
        })}
      </div>
      <div className="ss-probe ss-pair">
        {permission('search.provider.test') && (
          <button
            className="iam-outline"
            disabled={!instance}
            data-qy-anchor="A-test"
            data-qy-action="A-test.probe"
            onClick={() => open(product.family === 'company' ? 'company' : 'probe')}
          >
            <Zap size={20} />
            测试连接
          </button>
        )}
        {last && permission('search.provider.probe_report') ? (
          <button
            data-qy-action="A-test.details"
            className={technicalSuccess ? 'ss-connected' : 'ss-muted'}
            onClick={() => open('result')}
          >
            {technicalSuccess && <CheckCircle2 color="white" fill="#09961d" size={20} />}
            {tested ? (outcomes[last.status] ?? last.status) : '旧版记录'} · {last.duration_ms} ms
          </button>
        ) : (
          <span>{instance ? '已保存版本 ' + instance.version : '请先保存实例'}</span>
        )}
      </div>
      {permission('search.quota.read') && (
        <button
          className="ss-balance"
          data-qy-anchor="A-balance"
          data-qy-action="A-balance.source"
          onClick={() => open('quota')}
          disabled={!instance}
        >
          <span className="ss-pair">
            <span>资源包余量</span>
            <span className="ss-muted">{sources[quota?.source ?? 'unknown'] ?? '暂不可查'}</span>
          </span>
          <strong>
            {quota?.remaining == null
              ? '—'
              : format(quota.remaining) + (quota.total ? ' / ' + format(quota.total) : '') + ' ' + quota.unit}
          </strong>
          {ratio !== null ? <progress value={Math.min(100, ratio)} max={100} /> : <span className="ss-unknown" />}
        </button>
      )}
      <section className="ss-route">
        <div className="ss-pair">
          <h3>
            <Share2 size={22} style={{ transform: 'rotate(-28deg)' }} />
            自动切换策略
          </h3>
          <button
            data-qy-anchor="A-auto"
            data-qy-action="A-auto.toggle"
            className="ss-switch"
            role="switch"
            aria-label="自动切换策略"
            aria-checked={config.auto}
            disabled={!canRoute}
            onClick={() => update({ auto: !config.auto })}
          />
        </div>
        <div className="ss-fields">
          <label>
            优先级
            <input
              type="number"
              min="1"
              max="100"
              data-qy-anchor="A-order"
              data-qy-action="A-order.priority"
              value={config.priority || ''}
              onChange={(e) => update({ priority: Number(e.target.value) })}
              disabled={!canRoute}
            />
          </label>
          <label>
            超时
            <span>
              <input
                type="number"
                min="1"
                max="30"
                data-qy-anchor="A-timeout"
                data-qy-action="A-timeout.seconds"
                value={config.timeout || ''}
                onChange={(e) => update({ timeout: Number(e.target.value) })}
                disabled={!canRoute}
              />
              <i>秒</i>
            </span>
          </label>
        </div>
        <div className="ss-fallbacks">
          {[['timeout', 'throttled'], ['quota']].map((ids, i) => {
            const on = ids.every((id) => config.fallback.includes(id));
            const partial = !on && ids.some((id) => config.fallback.includes(id));
            return (
              <button
                key={i}
                data-qy-anchor={i ? 'A-empty' : 'A-limits'}
                data-qy-action={i ? 'A-empty.quota' : 'A-limits.timeout A-limits.throttled'}
                role="checkbox"
                aria-checked={partial ? 'mixed' : on}
                disabled={!canRoute || !config.auto}
                onClick={() => toggleFallback(ids, !on)}
              >
                <span className={'ss-tick' + (on || partial ? ' allow' : '')}>
                  {on ? <Check size={16} /> : partial ? '−' : ''}
                </span>
                {i ? '余量耗尽时切换' : '超时或限流时切换'}
              </button>
            );
          })}
        </div>
        {permission('search.route.preview') && (
          <button
            className="ss-chain"
            data-qy-anchor="A-chain"
            data-qy-action="A-chain.preview"
            disabled={!instance}
            title="按已保存配置查看路由和被排除的原因"
            onClick={() => open('route')}
          >
            {!instance
              ? '保存实例后可预览路由'
              : route.error
                ? '路由暂不可用，点击查看'
                : route.isFetching
                  ? '计算中…'
                  : chain?.length
                    ? chain.map((i, n) => (
                        <span key={i.id}>
                          {n > 0 && <ArrowRight size={16} />}
                          {i.alias}
                        </span>
                      ))
                    : '暂无可用线路，点击查看原因'}
          </button>
        )}
      </section>
      <GrantMatrix grants={grants} />
      {conflict && (
        <div className="iam-alert">
          服务器已更新至版本 {instance?.version}，草稿基于版本 {draft.version}。请先核对差异，再重新载入。
          <button onClick={cancel}>重新加载</button>
        </div>
      )}
      {problem && <div className="iam-alert">{problem}</div>}
      {dirty && (
        <small className="ss-dirty">
          未保存 · {draft.alias} · {product.name}
          {draft.clear
            ? ' · 将清除凭据并停用'
            : draft.archive
              ? ' · 将归档'
              : draft.credentials || draft.bind
                ? ' · 凭据将更新并停用'
                : ''}
        </small>
      )}
      <footer className="ss-commit">
        {permission('search.draft.reset') && (
          <button className="iam-outline" data-qy-anchor="A-cancel" data-qy-action="A-cancel.discard" onClick={cancel}>
            取消
          </button>
        )}
        <button
          className="iam-primary"
          data-qy-anchor="A-commit"
          data-qy-action={
            !instance
              ? 'A-add.create'
              : policyDirty
                ? configDirty
                  ? 'A-commit.mixed'
                  : 'A-commit.policy'
                : 'A-commit.save'
          }
          disabled={!canSave}
          onClick={requestSave}
        >
          {instance ? '保存配置' : '创建实例'}
        </button>
      </footer>
      {panel === 'options' && <Options {...form} close={() => (initial === 'add' && !local ? reset() : close())} />}
      {panel === 'credentials' && <Credentials {...form} />}
      {panel === 'more' && (
        <Modal title={draft.alias + ' · 更多操作'} close={close}>
          <p>
            {product.name} · {config.variant} · {instance ? '已保存版本 ' + instance.version : '待创建'}
          </p>
          <p>{product.note}</p>
          <button className="iam-history-row" onClick={() => open('options')}>
            实例别名、版本、平台与参数 <ChevronRight size={18} />
          </button>
          <button
            className="iam-history-row"
            onClick={() => {
              close();
              openGroup();
            }}
          >
            展开服务商产品与实例 <ChevronRight size={18} />
          </button>
          {instance && product.family === 'company' &&
             (permission('search.product.discover') || permission('search.provider.test') || permission(product.permission)) && (
            <button className="iam-history-row" onClick={() => open('company')}>
              {product.discovery ? '工具目录与企业查询' : '企业查询'} <ChevronRight size={18} />
            </button>
          )}
          {instance && permission('iam.audit.read') && (
            <button className="iam-history-row" data-qy-action="A-other.audit" onClick={() => open('audit')}>
              查看本实例审计 <ChevronRight size={18} />
            </button>
          )}
          {instance?.configured && permission('search.credentials.clear', 'search.provider.disable') && (
            <button className="iam-history-row" data-qy-action="A-other.clear" onClick={() => open('clear')}>
              清除凭据并停用 <ChevronRight size={18} />
            </button>
          )}
          {instance && permission('search.provider.archive', 'search.provider.disable') && (
            <button className="iam-history-row" data-qy-action="A-other.archive" onClick={() => open('archive')}>
              归档实例 <ChevronRight size={18} />
            </button>
          )}
        </Modal>
      )}
      {(panel === 'clear' || panel === 'archive') && (
        <Modal title={panel === 'clear' ? '清除凭据并停用' : '归档实例'} close={close}>
          <p>
            保存后将停用「{draft.alias}」，相关自动切换链可能失去这条线路。
            {panel === 'clear' ? '清除后无法通过页面找回原凭据。' : '归档后保留历史日志。'}
          </p>
          <footer className="iam-footer">
            <button className="iam-outline" onClick={close}>
              取消
            </button>
            <button
              className="iam-primary"
              onClick={() =>
                apply({
                  ...draft,
                  clear: panel === 'clear',
                  archive: panel === 'archive',
                  enabled: false,
                  credentials: undefined,
                  bind: undefined,
                })
              }
            >
              确认加入草稿
            </button>
          </footer>
        </Modal>
      )}
      {panel === 'status' && (
        <Modal title="凭据状态" close={close}>
          <p>{credentialStatus}。此处的短编号只标识凭据版本。保存后无法查看或复制密钥。</p>
          <p>
            {product.name} · {draft.alias} · 版本 {draft.version}
          </p>
          {instance && <p>上次更新时间 {formatTime(instance.updated_at)}</p>}
        </Modal>
      )}
      {panel === 'company' && instance && (
        <CompanyDialog path={path} close={close} permission={permission} instance={instance} product={product} refresh={refresh} />
      )}
      {panel === 'probe' && instance && <Probe {...shared} instance={instance} refresh={refresh} />}
      {panel === 'result' && last && (
        <Modal title="上次测试" close={close}>
          {!tested && <p>该结果来自旧配置，当前版本需重新测试。</p>}
          <OutcomeDetail item={last} />
        </Modal>
      )}
      {panel === 'route' && instance && <RouteDialog {...shared} product={product} instance={instance} />}
      {panel === 'quota' && instance && (
        <Quota
          {...shared}
          instance={instance}
          product={product}
          usage={() => open('usage')}
          alerts={() => open('options')}
          reload={(text) => {
            close();
            if (dirty) refresh();
            else void saved(text, instance.id);
          }}
        />
      )}
      {(panel === 'audit' || panel === 'usage') && instance && (
        <Logs {...shared} instance={instance.id} kind={panel === 'audit' ? 'audit' : 'business'} />
      )}
      {panel === 'save' && (
        <Modal title={instance ? '确认保存' : '确认创建实例'} close={close} busy={busy}>
          <h3>
            {draft.alias} · {product.name}
          </h3>
          {(configDirty || !instance) && (
            <>
              <p>
                版本 {draft.version} · {config.variant} · {draft.enabled ? '启用' : '停用'} · 优先级 {config.priority} ·
                超时 {config.timeout} 秒
              </p>
              <p>
                {draft.clear
                  ? '清除已保存的凭据并停用'
                  : draft.archive
                    ? '归档此实例'
                    : draft.credentials
                      ? '写入新凭据并停用'
                      : draft.bind
                        ? '关联选择的凭据并停用'
                        : '不更改凭据'}
                。保存不会发起付费测试。
              </p>
            </>
          )}
          {policyDirty && (
            <>
              <GrantSummary grants={grants} />
              <label className="iam-field">
                授权理由
                <textarea
                  maxLength={500}
                  value={reason}
                  onChange={(e) => {
                    explain(e.target.value);
                    idem.current = undefined;
                  }}
                />
              </label>
              <label className="iam-checkline">
                <input type="checkbox" checked={ack} onChange={(e) => agree(e.target.checked)} />
                我已核对变更和影响范围。修改共享角色会影响其全部成员。
              </label>
            </>
          )}
          <Problem error={error} />
          {error instanceof ApiError && error.status === 409 && (
            <p className="iam-warning">已保留非敏感输入并清除临时凭据。请关闭此窗口，重载最新配置并重新核对。</p>
          )}
          <footer className="iam-footer">
            <button className="iam-outline" disabled={busy} onClick={close}>
              返回
            </button>
            <button
              className="iam-primary"
              disabled={!canSave || busy || (policyDirty && (!ack || !reason.trim()))}
              onClick={() => void save()}
            >
              {busy ? '正在提交…' : '确认保存'}
            </button>
          </footer>
        </Modal>
      )}
    </section>
  );
}
