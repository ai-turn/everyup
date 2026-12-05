import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, ConfirmDialog, EmptyState, FOLD_ABOVE, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, Tooltip, type OverflowMenuItem, type ResourceColumn } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { env } from '../../config/env';
import { api, type ApiToken, type CreatedApiToken } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { lastLoginLabel } from '../../features/users/userDisplay';
import { SecretBox } from '../../features/users/UserDialogs';
import { CreatedTokenDialog, CreateTokenDialog, RenameTokenDialog } from '../../features/api-tokens/TokenDialogs';
import { EMPTY_TOKEN, isExpired, SCOPE_LABEL, tokenExpiry, type TokenDraft } from '../../features/api-tokens/tokenDisplay';
import { Ban, ChevronDown, KeyRound, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';

type Dialog =
  | { kind: 'create'; initial: TokenDraft }
  | { kind: 'created'; created: CreatedApiToken }
  | { kind: 'rename' | 'revoke'; token: ApiToken }
  | null;

/** 마지막 사용: `3분 전`(하루 안) 또는 날짜. 아직 쓰지 않았으면 `-`(DESIGN.md §2.8). */
const lastUsed = (token: ApiToken) => lastLoginLabel(token.last_used_at);

/**
 * 환경 설정 › API 토큰(목업 §2). 스크립트·CI가 EveryUp API를 부를 때 쓰는 접근 토큰이다. 수집용 API Key(OTLP·Collector)와
 * 다른 것이라 용어와 화면을 섞지 않는다. 관리자만 들어온다(읽기 전용은 서버가 403, 화면은 환경 설정으로 돌려보낸다).
 */
export function ApiTokensPage() {
  useBreadcrumb([{ label: 'API 토큰' }]);
  const { isAdmin } = useAuth();
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [processing, setProcessing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTokens(await api.getApiTokens());
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (isAdmin) void load(); }, [load, isAdmin]);

  if (!isAdmin) return <Navigate to="/settings" replace />;

  const create = (initial: TokenDraft = EMPTY_TOKEN) => setDialog({ kind: 'create', initial });

  const revoke = async (token: ApiToken) => {
    setProcessing(true);
    try {
      await api.revokeApiToken(token.id);
      toast.success(isExpired(token) ? `${token.name} 토큰을 목록에서 지웠습니다` : `${token.name} 토큰을 폐기했습니다`);
      setDialog(null);
      await load();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setProcessing(false);
    }
  };

  const menuFor = (token: ApiToken): OverflowMenuItem[] => isExpired(token)
    ? [
      { label: '같은 설정으로 다시 만들기', icon: RotateCcw, onSelect: () => create({ name: token.name, scope: token.scope }) },
      { label: '목록에서 지우기', icon: Trash2, danger: true, onSelect: () => void revoke(token) },
    ]
    : [
      { label: '이름 바꾸기', icon: Pencil, onSelect: () => setDialog({ kind: 'rename', token }) },
      { label: '폐기', icon: Ban, danger: true, onSelect: () => setDialog({ kind: 'revoke', token }) },
    ];

  const columns: ResourceColumn<ApiToken>[] = [
    {
      key: 'name', label: '이름', render: (t) => {
        const expired = isExpired(t);
        return (
          <div className="min-w-0">
            <p className={`wrap-anywhere type-label ${expired ? 'text-text-muted' : 'text-text'}`}>{t.name}</p>
            {/* 좁으면 범위(@lg), 마지막 사용·만든 사람(@2xl) 열이 숨으므로 아래로 접는다(DESIGN.md §4.5). */}
            <p className="wrap-anywhere type-caption text-text-muted"><span className="font-mono">{t.prefix}</span><span className={FOLD_ABOVE['@lg']}> · {SCOPE_LABEL[t.scope]}</span></p>
            <p className={`${FOLD_ABOVE['@2xl']} wrap-anywhere type-caption text-text-faint`}>마지막 사용 {lastUsed(t)} · {t.creator_name || '-'}</p>
          </div>
        );
      },
    },
    { key: 'scope', label: '범위', className: 'w-24', hideBelow: '@lg', render: (t) => <span className={isExpired(t) ? 'text-text-muted' : 'text-text'}>{SCOPE_LABEL[t.scope]}</span> },
    {
      key: 'expiry', label: '만료', className: 'w-36', align: 'right', render: (t) => {
        const e = tokenExpiry(t);
        return (
          <div className="min-w-0">
            <p className={`truncate ${e.state === 'expired' ? 'text-text-muted' : 'text-text'}`}>{e.label}</p>
            {e.detail && <p className={`wrap-anywhere type-caption ${e.state === 'expired' ? 'text-crit-text' : 'text-attn-text'}`}>{e.detail}</p>}
          </div>
        );
      },
    },
    {
      key: 'used', label: '마지막 사용', className: 'w-36', align: 'right', hideBelow: '@2xl', render: (t) => (
        <div className="min-w-0">
          <p className="truncate text-text-muted">{lastUsed(t)}</p>
          {t.last_used_ip && <Tooltip content={t.last_used_ip} overflow><p className="truncate type-caption tabular-nums text-text-faint">{t.last_used_ip}</p></Tooltip>}
        </div>
      ),
    },
    { key: 'creator', label: '만든 사람', className: 'w-28', hideBelow: '@2xl', render: (t) => <Tooltip content={t.creator_name} overflow><span className="block truncate text-text-muted">{t.creator_name || '-'}</span></Tooltip> },
    { key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16', align: 'right', render: (t) => <OverflowMenu label={`${t.name} 더보기`} items={menuFor(t)} /> },
  ];

  const revoking = dialog?.kind === 'revoke' ? dialog.token : null;
  const exampleUrl = new URL(`${env.apiBaseUrl}/servers`, window.location.origin).href;
  return (
    <div>
      <PageHeader title="API 토큰" count={tokens?.length ?? null}>
        <Button onClick={() => create()}><Plus />토큰 만들기</Button>
      </PageHeader>
      <div className="section-stack">
        <div className="space-y-heading">
          {error && <LoadErrorBanner title="API 토큰을 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
          {tokens === null ? !error && <div className="h-40 animate-pulse rounded-lg bg-surface-hover" />
            : tokens.length === 0 ? (
              <EmptyState icon={KeyRound} headingLevel="h2" title="아직 토큰이 없습니다"
                description="스크립트·CI가 EveryUp API를 읽고 쓸 때 쓰는 토큰입니다. 수집용 API Key와는 다르고, 토큰 값은 만들 때 한 번만 보입니다."
                action={{ label: '토큰 만들기', onClick: () => create() }} />
            ) : <ResourceTable ariaLabel="API 토큰 목록" rows={tokens} rowKey={(t) => String(t.id)} columns={columns} />}
        </div>
        <details className="group max-w-3xl">
          <summary className="-mx-3 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 type-control text-text transition-colors hover:bg-surface-hover sm:min-h-9">
            사용 예
            <span className="min-w-0 truncate type-caption text-text-muted">Bearer 헤더, 읽기 토큰은 GET만</span>
            <ChevronDown className="ml-auto shrink-0 text-text-faint transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-label pt-3">
            <SecretBox value={`curl -H "Authorization: Bearer $EVERYUP_TOKEN" ${exampleUrl}`} label="사용 예 명령" toastMessage="명령을 복사했습니다" />
            <p className="type-caption text-text-muted">
              로그인과 같은 <code className="font-mono">/api/v1</code> 경로를 씁니다. 범위 <span className="text-text">읽기</span>는 GET만,{' '}
              <span className="text-text">읽기·쓰기</span>는 관리자와 같고 사용자·토큰·감사 로그만 다루지 못합니다. 토큰을 만든 사람이 비활성화되거나
              삭제되면 그 토큰도 폐기됩니다.
            </p>
          </div>
        </details>
      </div>

      {dialog?.kind === 'create' && (
        <CreateTokenDialog initial={dialog.initial} onClose={() => setDialog(null)}
          onCreated={(created) => { setDialog({ kind: 'created', created }); void load(); }} />
      )}
      {dialog?.kind === 'created' && <CreatedTokenDialog created={dialog.created} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rename' && <RenameTokenDialog token={dialog.token} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void load(); }} />}
      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={() => setDialog(null)}
        onConfirm={() => { if (revoking) void revoke(revoking); }}
        title={`${revoking?.name} 토큰을 폐기할까요?`}
        message="이 토큰을 쓰는 요청은 바로 401로 거부되고, 되돌릴 수 없습니다. 필요하면 새 토큰을 만드세요."
        description={revoking?.last_used_at ? `마지막 사용: ${[lastUsed(revoking), revoking.last_used_ip].filter(Boolean).join(', ')}` : '아직 쓴 적 없음'}
        confirmLabel="토큰 폐기"
        isProcessing={processing}
      />
    </div>
  );
}
