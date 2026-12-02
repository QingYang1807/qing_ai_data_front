'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, apiRoot, formatDate, post, sizeLabel, type Dataset, type Page, type Workspace } from './api';
import { FieldSelect } from './select';
import { RowCredentials } from './row-credentials';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Product = {
  id: string;
  workspace_id: string;
  dataset_name: string;
  title: string;
  description: string;
  current_version_id: string;
};
type Grant = {
  id: string;
  mode: 'fixed' | 'latest';
  version_id: string | null;
  status: 'pending' | 'approved' | 'revoked';
  product_title?: string;
  username: string;
  created_at: string;
};
type FileInfo = { name: string; size_bytes: number; sha256: string; media_type: string };
type Delivery = FileInfo & { version_id: string; files: (FileInfo & { member_id: string })[] };
type Update = {
  version_id: string;
  kind: 'published' | 'approved' | 'rolled_back' | 'reconciled';
  cursor: number;
  created_at: string;
};
const grantLabels = { pending: '待审批', approved: '已批准', revoked: '已撤销' };
const eventLabels = {
  published: '发布新版本',
  approved: '订阅获批',
  rolled_back: '回滚当前版本',
  reconciled: '核对当前版本',
};
const modeLabel = (grant: Grant) =>
  grant.mode === 'fixed' ? '固定版本 ' + grant.version_id?.slice(0, 8) : '跟随最新版';

function useProductPage<T>(path: string, offset: number, enabled = true, poll = false) {
  return useQuery({
    queryKey: ['products', path, offset],
    queryFn: () => api<Page<T>>(path + '?offset=' + offset),
    enabled,
    refetchInterval: poll ? 12000 : false,
  });
}

export function Products({ workspace }: { workspace: Workspace }) {
  return (
    <ProductWorkspace
      key={[workspace.id, workspace.role, ...workspace.menus].join('.')}
      workspace={workspace}
    />
  );
}

function ProductWorkspace({ workspace }: { workspace: Workspace }) {
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id;
  const canRead = workspace.menus.includes('assets') && workspace.menus.includes('datasets');
  const canManage = canRead && workspace.menus.includes('jobs');
  const [offset, setOffset] = useState(0);
  const [subOffset, setSubOffset] = useState(0);
  const [selected, setSelected] = useState<Product>();
  const [showForm, setShowForm] = useState(false);
  const [delivery, setDelivery] = useState('');
  const list = useProductPage<Product>(base + '/products', offset, true, true);
  const mine = useProductPage<Grant>(base + '/subscriptions', subOffset, canRead, true);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['products'] });
  };

  return (
    <div className="ops-stack">
      <Panel
        title="租户数据产品"
        action={
          canManage &&
          workspace.role !== 'viewer' && (
            <button
              className="ops-button"
              type="button"
              aria-expanded={showForm}
              onClick={() => setShowForm(!showForm)}
            >
              {showForm ? '收起上架表单' : '上架数据集'}
            </button>
          )
        }
      >
        {showForm && (
          <PublishProduct
            base={base}
            done={(product) => {
              setShowForm(false);
              setSelected(product);
              refresh();
            }}
          />
        )}
        {list.isLoading && <Busy label="正在读取产品目录" />}
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
        {!list.error &&
          list.data &&
          (list.data.items.length ? (
            <>
              <div className="ops-table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>产品</th>
                      <th>当前版本</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.items.map((product) => (
                      <tr key={product.id} className={selected?.id === product.id ? 'ops-active-row' : ''}>
                        <td>
                          <strong>{product.title}</strong>
                          <small className="ops-row-note">
                            {product.dataset_name}
                            {product.workspace_id === workspace.id ? ' · 本工作区' : ''}
                          </small>
                        </td>
                        <td>
                          <code>{product.current_version_id.slice(0, 8)}</code>
                        </td>
                        <td>
                          <button
                            className="ops-link"
                            type="button"
                            aria-label={'查看 ' + product.title}
                            onClick={() => setSelected(product)}
                          >
                            查看
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager offset={offset} next={list.data.next_offset} setOffset={setOffset} />
            </>
          ) : (
            <Empty title="租户内还没有数据产品">上架已发布的数据集后，租户成员可在这里发现并申请使用。</Empty>
          ))}
      </Panel>
      {selected && (
        <ProductDetail
          key={selected.id}
          base={base}
          product={selected}
          canRead={canRead}
          canApprove={workspace.role === 'admin' && canManage && selected.workspace_id === workspace.id}
          refresh={refresh}
        />
      )}
      {canRead && (
        <Panel
          title="我的订阅"
          action={
            <button type="button" className="ops-link" onClick={() => void mine.refetch()}>
              刷新订阅
            </button>
          }
        >
          {mine.isLoading && <Busy label="正在读取订阅" />}
          <ErrorNotice error={mine.error} retry={() => void mine.refetch()} />
          {mine.data &&
            !mine.error &&
            (mine.data.items.length ? (
              <>
                <div className="ops-table-wrap">
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>订阅</th>
                        <th>状态</th>
                        <th>交付</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mine.data.items.map((grant) => (
                        <tr key={grant.id}>
                          <td>
                            {grant.product_title}
                            <small className="ops-row-note">{modeLabel(grant)}</small>
                          </td>
                          <td>{grantLabels[grant.status]}</td>
                          <td>
                            {grant.status === 'approved' ? (
                              <button
                                type="button"
                                className="ops-link"
                                onClick={() => setDelivery(grant.id)}
                              >
                                查看交付
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager offset={subOffset} next={mine.data.next_offset} setOffset={setSubOffset} />
              </>
            ) : (
              <Empty title="还没有订阅">打开一个数据产品，选择需要的版本并提交申请。</Empty>
            ))}
        </Panel>
      )}
      {canRead && mine.data?.items.some((grant) => grant.id === delivery && grant.status === 'approved') && (
        <ProductDelivery key={delivery} workspaceBase={base} subscriptionId={delivery} />
      )}
    </div>
  );
}

function PublishProduct({ base, done }: { base: string; done: (product: Product) => void }) {
  const [offset, setOffset] = useState(0);
  const [dataset, setDataset] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const datasets = useProductPage<Dataset>(base + '/datasets', offset);
  const publish = useMutation({
    mutationFn: () =>
      api<Product>(
        base + '/products',
        post({ dataset_name: dataset, title: title.trim(), description: description.trim() })
      ),
    onSuccess: done,
  });
  return (
    <>
      <form
        className="ops-form"
        onSubmit={(event) => {
          event.preventDefault();
          publish.mutate();
        }}
      >
        {datasets.isLoading && <Busy label="正在读取已发布的数据集" />}
        <ErrorNotice error={datasets.error} retry={() => void datasets.refetch()} />
        {datasets.data && !datasets.data.items.length ? (
          <Empty title="当前工作区没有已发布的数据集" />
        ) : (
          <>
            <FieldSelect
              label="已发布数据集"
              searchable
              required
              value={dataset || null}
              onChange={setDataset}
              placeholder="选择数据集"
              options={(datasets.data?.items ?? []).map((item) => ({ id: item.name, label: item.name }))}
            />
            <label>
              产品名称
              <input
                required
                maxLength={128}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              产品说明（选填）
              <textarea
                rows={2}
                maxLength={1000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <div className="ops-actions">
              <button
                type="submit"
                className="ops-button ops-primary"
                disabled={!dataset || !title.trim() || publish.isPending}
              >
                确认上架
              </button>
            </div>
          </>
        )}
        <ErrorNotice error={publish.error} />
      </form>
      {datasets.data && (
        <Pager
          offset={offset}
          next={datasets.data.next_offset}
          setOffset={(value) => {
            setOffset(value);
            setDataset('');
          }}
        />
      )}
    </>
  );
}

function ProductDetail({
  base,
  product,
  canRead,
  canApprove,
  refresh,
}: {
  base: string;
  product: Product;
  canRead: boolean;
  canApprove: boolean;
  refresh: () => void;
}) {
  const path = base + '/products/' + product.id;
  const [mode, setMode] = useState('latest');
  const [version, setVersion] = useState('');
  const [offset, setOffset] = useState(0);
  const versions = useProductPage<{ version_id: string; created_at: string }>(
    path + '/versions',
    offset,
    canRead && mode === 'fixed'
  );
  const request = useMutation({
    mutationFn: () =>
      api<Grant>(path + '/subscriptions', post(mode === 'fixed' ? { mode, version_id: version } : { mode })),
    onSuccess: refresh,
  });
  return (
    <Panel title={product.title}>
      {product.description && <p className="ops-muted">{product.description}</p>}
      {canRead ? (
        <form
          className="ops-form"
          onSubmit={(event) => {
            event.preventDefault();
            request.mutate();
          }}
        >
          <FieldSelect
            label="订阅方式"
            value={mode}
            onChange={(value) => {
              setMode(value);
              request.reset();
            }}
            options={[
              { id: 'latest', label: '跟随最新版' },
              { id: 'fixed', label: '固定版本' },
            ]}
          />
          {mode === 'fixed' && (
            <>
              <FieldSelect
                label="发布版本"
                required
                searchable
                value={version || null}
                onChange={(value) => {
                  setVersion(value);
                  request.reset();
                }}
                placeholder="选择固定版本"
                loading={versions.isFetching}
                options={(versions.data?.items ?? []).map((item) => ({
                  id: item.version_id,
                  label: item.version_id.slice(0, 8),
                  detail: formatDate(item.created_at),
                }))}
              />
              <ErrorNotice error={versions.error} retry={() => void versions.refetch()} />
            </>
          )}
          <div className="ops-actions">
            <button
              className="ops-button ops-primary"
              type="submit"
              disabled={request.isPending || (mode === 'fixed' && !version)}
            >
              申请订阅
            </button>
            {request.data && (
              <span className="ops-muted" role="status">
                申请已记录，可在「我的订阅」查看审批状态。
              </span>
            )}
          </div>
          <ErrorNotice error={request.error} />
        </form>
      ) : (
        <p className="ops-muted">申请订阅需要数据资产访问权限。</p>
      )}
      {canRead && mode === 'fixed' && versions.data && (
        <Pager
          offset={offset}
          next={versions.data.next_offset}
          setOffset={(value) => {
            setOffset(value);
            setVersion('');
          }}
        />
      )}
      {canApprove && <ApprovalList path={path} base={base} refresh={refresh} />}
    </Panel>
  );
}

function ApprovalList({ path, base, refresh }: { path: string; base: string; refresh: () => void }) {
  const [offset, setOffset] = useState(0);
  const [confirm, setConfirm] = useState('');
  const grants = useProductPage<Grant>(path + '/subscriptions', offset, true, true);
  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'approve' | 'revoke' }) =>
      api<Grant>(base + '/subscriptions/' + input.id + '/' + input.action, post()),
    onSuccess: () => {
      setConfirm('');
      refresh();
    },
  });
  return (
    <div>
      <div className="ops-panel-head">
        <h3 className="ops-subtitle">订阅审批</h3>
        <button type="button" className="ops-link" onClick={() => void grants.refetch()}>
          刷新申请
        </button>
      </div>
      {grants.isLoading && <Busy />}
      <ErrorNotice error={grants.error} retry={() => void grants.refetch()} />
      {grants.data &&
        !grants.error &&
        (grants.data.items.length ? (
          <>
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>申请人</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {grants.data.items.map((grant) => (
                    <tr key={grant.id}>
                      <td>
                        {grant.username}
                        <small className="ops-row-note">{modeLabel(grant)}</small>
                      </td>
                      <td>{grantLabels[grant.status]}</td>
                      <td>
                        <div className="ops-actions">
                          {grant.status === 'pending' && (
                            <button
                              className="ops-link"
                              disabled={decide.isPending}
                              type="button"
                              onClick={() => decide.mutate({ id: grant.id, action: 'approve' })}
                            >
                              批准
                            </button>
                          )}
                          {grant.status !== 'revoked' &&
                            (confirm === grant.id ? (
                              <>
                                <button
                                  className="ops-link"
                                  disabled={decide.isPending}
                                  type="button"
                                  onClick={() => decide.mutate({ id: grant.id, action: 'revoke' })}
                                >
                                  确认撤销
                                </button>
                                <button className="ops-link" type="button" onClick={() => setConfirm('')}>
                                  取消
                                </button>
                              </>
                            ) : (
                              <button className="ops-link" type="button" onClick={() => setConfirm(grant.id)}>
                                撤销
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager offset={offset} next={grants.data.next_offset} setOffset={setOffset} />
          </>
        ) : (
          <Empty title="暂时没有订阅申请" />
        ))}
      <ErrorNotice error={decide.error} />
    </div>
  );
}

function ProductDelivery({ workspaceBase, subscriptionId }: { workspaceBase: string; subscriptionId: string }) {
  const base = workspaceBase + '/subscriptions/' + subscriptionId;
  const [after, setAfter] = useState(0);
  const data = useQuery({
    queryKey: ['products', base, 'delivery'],
    queryFn: () => api<Delivery>(base + '/delivery'),
    refetchInterval: 12000,
  });
  const feed = useQuery({
    queryKey: ['products', base, 'feed', after],
    queryFn: () => api<{ items: Update[]; next_cursor: number }>(base + '/feed?after=' + after + '&limit=10'),
    refetchInterval: 12000,
  });
  const item = data.data;
  const url = apiRoot + base + '/delivery/content/' + item?.version_id;
  return (
    <Panel title="订阅交付">
      {data.isLoading && <Busy />}
      <ErrorNotice error={data.error} retry={() => void data.refetch()} />
      {item && !data.error && (
        <>
          <div className="ops-detail-meta">
            <span>
              版本 <code>{item.version_id.slice(0, 8)}</code>
            </span>
            <span>{sizeLabel(item.size_bytes)}</span>
          </div>
          <a className="ops-button ops-primary" href={url} download={item.name}>
            {item.files.length ? '下载数据集清单' : '下载数据文件'}
          </a>
          {item.files.length > 0 && (
            <>
              <h3 className="ops-subtitle">数据文件</h3>
              <div className="ops-table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>文件</th>
                      <th>大小</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.files.map((file) => (
                      <tr key={file.member_id}>
                        <td>{file.name}</td>
                        <td>{sizeLabel(file.size_bytes)}</td>
                        <td>
                          <a className="ops-link" href={url + '/' + file.member_id} download={file.name}>
                            下载
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <RowCredentials base={workspaceBase} subscriptionId={subscriptionId} />
          <LocalRelay path={base + '/local-relay'} />
          <h3 className="ops-subtitle">版本更新</h3>
          {feed.isLoading && <Busy />}
          <ErrorNotice error={feed.error} retry={() => void feed.refetch()} />
          {feed.data &&
            !feed.error &&
            (feed.data.items.length ? (
              <div className="ops-table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>变更</th>
                      <th>版本</th>
                      <th>时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feed.data.items.map((event) => (
                      <tr key={event.cursor}>
                        <td>{eventLabels[event.kind]}</td>
                        <td>
                          <code>{event.version_id.slice(0, 8)}</code>
                        </td>
                        <td>{formatDate(event.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="本页暂无后续更新" />
            ))}
          <div className="ops-actions">
            {after > 0 && (
              <button className="ops-link" type="button" onClick={() => setAfter(0)}>
                返回首批更新
              </button>
            )}
            {feed.data?.items.length === 10 && (
              <button
                className="ops-link"
                type="button"
                onClick={() => setAfter(feed.data?.next_cursor ?? after)}
              >
                后续更新
              </button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}


type RelayState = { available: boolean; status: 'disabled' | 'active' | 'failed' | 'suspended'; cursor: number; attempts: number };
const relayStatus = { disabled: '已停用', active: '运行中', failed: '投递失败', suspended: '已暂停' };

function LocalRelay({ path }: { path: string }) {
  const status = useQuery({ queryKey: ['product-relay', path], queryFn: () => api<RelayState>(path),
    refetchInterval: query => query.state.data?.available ? 15000 : false });
  const change = useMutation({
    mutationFn: (enabled: boolean) => api(path, post({ enabled })),
    onSettled: () => status.refetch(),
  });
  if (!status.data?.available) return null;
  const current = status.data;
  return <div className="ops-stack">
    <h3 className="ops-subtitle">本机版本通知</h3>
    <p className="ops-muted">{relayStatus[current.status]} · 最新确认序号 {current.cursor}
      {current.attempts > 0 && ' · 本轮已尝试 ' + current.attempts + ' 次'}</p>
    <ErrorNotice error={status.error ?? change.error} />
    <div className="ops-actions">
      {current.status !== 'active' && <button type="button" className="ops-button" disabled={change.isPending}
        onClick={() => change.mutate(true)}>{current.status === 'disabled' ? '启用本机通知' : '恢复本机通知'}</button>}
      {current.status !== 'disabled' && <button type="button" className="ops-button" disabled={change.isPending}
        onClick={() => change.mutate(false)}>停用本机通知</button>}
    </div>
  </div>;
}
