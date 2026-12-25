import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, CELL_SECONDARY, ConfirmDialog, SecretBox, EmptyState, FOLD_ABOVE, FOLD_SUMMARY, FoldChevron, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, ResourceTableSkeleton, Truncate, type OverflowMenuItem, type ResourceColumn } from '../../components/common';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { env } from '../../config/env';
import { api, type ApiToken, type CreatedApiToken } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { withWordBreaks } from '../../utils/wordBreaks';
import { EXPIRY_TEXT } from '../../features/users/userDisplay';
import { CreatedTokenDialog, CreateTokenDialog, RenameTokenDialog } from '../../features/api-tokens/TokenDialogs';
import { curlLine, effectiveScopeLabel, expiryLine, isExpired, lastUsedLabel, LIMITED_BY_CREATOR, limitedByCreator, serversUrl, tokenExpiry } from '../../features/api-tokens/tokenDisplay';
import { Ban, KeyRound, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';

type Dialog =
  | { kind: 'create'; replacing?: ApiToken }
  | { kind: 'created'; created: CreatedApiToken }
  | { kind: 'rename' | 'revoke'; token: ApiToken }
  | null;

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

  const create = (replacing?: ApiToken) => setDialog({ kind: 'create', replacing });

  const revoke = async (token: ApiToken) => {
    setProcessing(true);
    try {
      await api.revokeApiToken(token.id);
      toast.success(isExpired(token) ? `${token.name} 토큰을 목록에서 지웠습니다` : `${token.name} 토큰을 폐기했습니다`);
      setDialog(null);
      await load();
    } catch (cause) {
      // 다른 탭이나 다른 관리자가 먼저 폐기했다: 바라던 결과가 이미 이뤄졌다. 오류로 창을 붙잡으면 다시 눌러도 같은 오류만 반복됐다.
      if (cause instanceof ApiError && cause.code === 'NOT_FOUND') {
        toast.success(`${token.name} 토큰은 이미 폐기되었습니다`);
        setDialog(null);
        await load();
      } else {
        toast.error(getErrorMessage(cause));
      }
    } finally {
      setProcessing(false);
    }
  };

  // 만료가 가까우면(목록이 `5일 남음`이라고 알릴 때부터) 그 행에서 바로 새 토큰을 만든다.
  const recreate = (token: ApiToken): OverflowMenuItem => ({ label: '다시 만들기', icon: RotateCcw, onSelect: () => create(token) });
  const menuFor = (token: ApiToken): OverflowMenuItem[] => isExpired(token)
    ? [
      recreate(token),
      { label: '목록에서 지우기', icon: Trash2, danger: true, onSelect: () => void revoke(token) },
    ]
    : [
      ...(tokenExpiry(token).state === 'soon' ? [recreate(token)] : []),
      { label: '이름 바꾸기', icon: Pencil, onSelect: () => setDialog({ kind: 'rename', token }) },
      { label: '폐기', icon: Ban, danger: true, onSelect: () => setDialog({ kind: 'revoke', token }) },
    ];

  // 본문 폭을 다 쓰는 표에서는 남는 폭을 짧은 열이 나눠 갖는다(@4xl, 사용자 표와 같다).
  const columns: ResourceColumn<ApiToken>[] = [
    {
      key: 'name', label: '이름', render: (t) => {
        const expired = isExpired(t);
        const { state } = tokenExpiry(t);
        return (
          <div className="min-w-0">
            <p className={`wrap-anywhere type-label ${expired ? 'text-text-muted' : 'text-text'}`}>{t.name}</p>
            {/* 좁으면 숨는 열을 이름 아래로 접는다(DESIGN.md §4.5). 1열(@lg 미만)은 세 줄이다: 이름 / 접두어 · 범위 / 만료 · 마지막 사용.
                IP와 만든 사람은 @lg~@3xl에서만 접어 보이고, 1열에서는 뺀다(행마다 4~5줄이 쌓였다, 2026-12-18). 접두어와 범위는 낱말 안에서 끊지 않는다. */}
            <p className={`${CELL_SECONDARY} text-text-muted`}><span className="whitespace-nowrap font-mono">{t.prefix}</span><span className={`${FOLD_ABOVE['@lg']} whitespace-nowrap`}> · {effectiveScopeLabel(t)}</span>{limitedByCreator(t) && <span className={FOLD_ABOVE['@lg']}> · {LIMITED_BY_CREATOR}</span>}</p>
            <p className={`${FOLD_ABOVE['@lg']} ${CELL_SECONDARY} flex flex-wrap gap-x-3 text-text-muted`}>
              <span className={`tabular-nums ${state === 'soon' || state === 'expired' ? EXPIRY_TEXT[state] : ''}`}>{expiryLine(t)}</span>
              <span className="tabular-nums text-text-faint">마지막 사용 {lastUsedLabel(t)}</span>
            </p>
            <p className={`hidden @lg:flex @3xl:hidden ${CELL_SECONDARY} flex-wrap gap-x-3 text-text-faint`}>
              <span className="tabular-nums">마지막 사용 {lastUsedLabel(t)}</span>
              {t.last_used_ip && <span className="wrap-break-word tabular-nums">{withWordBreaks(t.last_used_ip)}</span>}
              <span className="wrap-anywhere">만든 사람 {t.creator_name || '-'}</span>
            </p>
          </div>
        );
      },
    },
    {
      // 실제로 되는 범위다. 만든 사람이 읽기 전용이 된 쓰기 토큰은 `읽기`이고, 까닭을 아래 줄이 말한다.
      key: 'scope', label: '범위', className: 'w-28 @4xl:w-44', hideBelow: '@lg', render: (t) => (
        <div className="min-w-0">
          <p className={isExpired(t) ? 'text-text-muted' : 'text-text'}>{effectiveScopeLabel(t)}</p>
          {limitedByCreator(t) && <p className={`${CELL_SECONDARY} text-text-muted`}>{LIMITED_BY_CREATOR}</p>}
        </div>
      ),
    },
    {
      // 휴대폰(@lg 미만)에서는 이름 아래 줄로 접는다: 144px 고정 열이 이름 칸을 짓눌렀다. 날짜는 자르지 않고 낱말 사이에서 줄을 바꾼다.
      key: 'expiry', label: '만료', className: 'w-36 @4xl:w-44', hideBelow: '@lg', align: 'right', render: (t) => {
        const e = tokenExpiry(t);
        return (
          <div className="min-w-0">
            <p className={`tabular-nums ${e.state === 'expired' ? 'text-text-muted' : 'text-text'}`}>{e.label}</p>
            {e.detail && <p className={`${CELL_SECONDARY} tabular-nums ${e.state === 'expired' ? EXPIRY_TEXT.expired : EXPIRY_TEXT.soon}`}>{e.detail}</p>}
          </div>
        );
      },
    },
    {
      key: 'used', label: '마지막 사용', className: 'w-36 @4xl:w-44', align: 'right', hideBelow: '@3xl', render: (t) => (
        <div className="min-w-0">
          <p className="tabular-nums text-text-muted">{lastUsedLabel(t)}</p>
          {t.last_used_ip && <Truncate text={t.last_used_ip} className={`${CELL_SECONDARY} tabular-nums text-text-faint`} />}
        </div>
      ),
    },
    { key: 'creator', label: '만든 사람', className: 'w-28 @4xl:w-40', hideBelow: '@3xl', render: (t) => <Truncate text={t.creator_name || '-'} className="text-text-muted" /> },
    // 더보기 단추(44px)만 들어가면 된다. 휴대폰에서 80px이면 이름 칸이 16px 줄었다.
    { key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16 @lg:w-20', align: 'right', render: (t) => <OverflowMenu label={`${t.name} 더보기`} items={menuFor(t)} /> },
  ];

  const revoking = dialog?.kind === 'revoke' ? dialog.token : null;
  const exampleUrl = serversUrl(window.location.origin, env.apiBaseUrl, env.isDemoMode);
  return (
    <div>
      <PageHeader title="API 토큰" count={tokens?.length ?? null} compactActions>
        <Button onClick={() => create()}><Plus />토큰 추가</Button>
      </PageHeader>
      {/* section-stack의 구분선은 표의 맨 아래 선과 겹쳐 두 줄이 된다. */}
      <div className="space-y-section">
        <div className="space-y-heading">
          {error && <LoadErrorBanner title="API 토큰을 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
          {tokens === null ? !error && <ResourceTableSkeleton label="API 토큰" />
            : tokens.length === 0 ? (
              <EmptyState icon={KeyRound} headingLevel="h2" title="아직 토큰이 없습니다"
                description="스크립트나 CI에서 EveryUp API를 부를 때 씁니다."
                action={{ label: '토큰 추가', icon: Plus, onClick: () => create() }} />
            ) : <ResourceTable ariaLabel="API 토큰 목록" rows={tokens} rowKey={(t) => String(t.id)} columns={columns} />}
        </div>
        <details className="group open:space-y-heading">
          <summary className={FOLD_SUMMARY}>사용 예<FoldChevron /></summary>
          <div className="max-w-3xl space-y-label">
            <SecretBox value={curlLine('$EVERYUP_TOKEN', exampleUrl)} label="curl 명령" toastMessage="명령을 복사했습니다" />
            <p className="max-w-2xl type-body text-text-muted">토큰을 만든 사람이 비활성화되거나 삭제되면 그 사람이 만든 토큰도 함께 폐기됩니다.</p>
          </div>
        </details>
      </div>

      {dialog?.kind === 'create' && (
        <CreateTokenDialog replacing={dialog.replacing} onClose={() => setDialog(null)}
          onCreated={(created) => { setDialog({ kind: 'created', created }); void load(); }} />
      )}
      {dialog?.kind === 'created' && <CreatedTokenDialog created={dialog.created} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rename' && <RenameTokenDialog token={dialog.token} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void load(); }} />}
      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={() => setDialog(null)}
        onConfirm={() => { if (revoking) void revoke(revoking); }}
        title={`${revoking?.name} 토큰을 폐기할까요?`}
        message="폐기하면 되돌릴 수 없습니다. 이 토큰을 쓰는 요청은 바로 401로 거부됩니다."
        // 다시 만든 토큰은 이름이 같다. 접두어가 어느 쪽을 폐기하는지 가른다.
        description={revoking ? `${revoking.prefix} · 마지막 사용: ${[lastUsedLabel(revoking), revoking.last_used_ip].filter(Boolean).join(', ')}` : undefined}
        confirmLabel="토큰 폐기"
        isProcessing={processing}
      />
    </div>
  );
}
