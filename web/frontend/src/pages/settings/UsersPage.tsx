import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, CELL_SECONDARY, ConfirmDialog, FOLD_ABOVE, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, ResourceTableSkeleton, type OverflowMenuItem, type ResourceColumn } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { env } from '../../config/env';
import { api, type ApiToken, type TeamUser, type UserLink } from '../../services/api';
import { isExpired } from '../../features/api-tokens/tokenDisplay';
import { getErrorMessage } from '../../utils/errors';
import { withWordBreaks } from '../../utils/wordBreaks';
import { InviteDialog } from '../../features/users/InviteDialog';
import { LinkDialog, RoleDialog } from '../../features/users/UserDialogs';
import { EXPIRY_TEXT, hasOpenLink, initial, lastLoginLabel, ROLE_LABEL, userStatus } from '../../features/users/userDisplay';
import { Ban, CircleCheck, KeyRound, Link2, Trash2, UserCog, UserPlus } from 'lucide-react';

type Pending =
  | { kind: 'invite' }
  | { kind: 'role'; user: TeamUser }
  | { kind: 'link'; user: TeamUser; link: UserLink }
  | { kind: 'disable' | 'delete' | 'relink'; user: TeamUser }
  | null;

const SELF = '내 역할과 상태는 다른 관리자만 바꿀 수 있습니다';

/** 상태 모양 + 라벨. 예외(비활성, 초대됨, 첫 로그인 전)만 모양이 있고 진하다. 평범한 `활성`은 흐린 글자다. */
function StatusLabel({ user }: { user: TeamUser }) {
  const { tone, label } = userStatus(user);
  return tone ? <><StatusShape tone={tone} /><span className="font-medium text-text">{label}</span></> : <span className="text-text-faint">{label}</span>;
}

/** 환경 설정 › 사용자(목업 §1). 관리자만 들어온다(읽기 전용은 서버가 403, 화면은 환경 설정으로 돌려보낸다). */
export function UsersPage() {
  useBreadcrumb([{ label: '사용자' }]);
  const { user: me, isAdmin } = useAuth();
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  // 비활성화·삭제하면 그 사람이 만든 API 토큰도 폐기된다. 확인 창이 몇 개인지 말한다. 역할 창도 읽기만 되는 쓰기 토큰을 센다(못 불러오면 말하지 않는다).
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [processing, setProcessing] = useState(false);
  // 데모에는 로그인이 없다. 보는 사람은 데모 목록의 첫 관리자(src/mocks/users.ts)다.
  const myId = me?.user_id ?? (env.isDemoMode ? 1 : undefined);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await api.getUsers());
      setError(null);
      api.getApiTokens().then(setTokens).catch(() => setTokens([]));
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (isAdmin) void load(); }, [load, isAdmin]);

  if (!isAdmin) return <Navigate to="/settings" replace />;

  const run = async (action: () => Promise<unknown>, message: string) => {
    setProcessing(true);
    try {
      await action();
      toast.success(message);
      setPending(null);
      await load();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setProcessing(false);
    }
  };

  const issueLink = async (user: TeamUser) => {
    setProcessing(true);
    try {
      setPending({ kind: 'link', user, link: await api.createUserLink(user.id) });
      void load();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setProcessing(false);
    }
  };
  // 새로 만들면 이미 보낸 링크가 바로 끊긴다. 끊길 링크가 있을 때만 먼저 묻는다.
  const requestLink = (user: TeamUser) => { if (hasOpenLink(user)) setPending({ kind: 'relink', user }); else void issueLink(user); };

  const menuFor = (user: TeamUser): OverflowMenuItem[] => {
    const self = user.id === myId;
    const selfLock = self ? { disabled: true, disabledReason: SELF } : {};
    if (user.status === 'invited') return [
      { label: '역할 바꾸기', icon: UserCog, onSelect: () => setPending({ kind: 'role', user }) },
      { label: '초대 링크 다시 만들기', icon: Link2, onSelect: () => requestLink(user) },
      { label: '초대 취소', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }) },
    ];
    if (user.status === 'disabled') return [
      { label: '다시 활성화', icon: CircleCheck, onSelect: () => void run(() => api.enableUser(user.id), `${user.name} 님의 계정을 다시 활성화했습니다`) },
      { label: '삭제', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }) },
    ];
    return [
      { label: '역할 바꾸기', icon: UserCog, onSelect: () => setPending({ kind: 'role', user }), ...selfLock },
      { label: '비밀번호 재설정 링크 만들기', icon: KeyRound, onSelect: () => requestLink(user), ...(self ? { disabled: true, disabledReason: '내 비밀번호는 환경 설정에서 변경하세요' } : {}) },
      { label: '비활성화', icon: Ban, danger: true, onSelect: () => setPending({ kind: 'disable', user }), ...selfLock },
      { label: '삭제', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }), ...selfLock },
    ];
  };

  /** 상태 열: 상태 모양 + 라벨, 아래 줄에 초대 남은 시간. 1열(@lg 미만)에서는 이름 줄 오른쪽과 역할 줄 끝으로 접는다. */
  const statusOf = (u: TeamUser) => {
    const s = userStatus(u);
    return <>
      <span className="flex items-center gap-2 whitespace-nowrap"><StatusLabel user={u} /></span>
      {/* 모양(10px)과 간격(8px)만큼 들여 라벨의 글자에 맞춘다. */}
      {s.detail && <span className={`${CELL_SECONDARY} block pl-4.5 tabular-nums ${s.expiry ? EXPIRY_TEXT[s.expiry] : 'text-text-faint'}`}>{s.detail}</span>}
    </>;
  };

  // 본문 폭을 다 쓰는 표에서는 남는 폭을 짧은 열이 나눠 갖는다(@4xl): 이름 열이 다 받으면 이름에서 역할까지 480px 넘게 비었다.
  const columns: ResourceColumn<TeamUser>[] = [
    {
      key: 'user', label: '사용자', render: (u) => {
        const st = userStatus(u);
        return (
          <div className="flex min-w-0 items-start gap-3">
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-hover type-label-sm text-text-muted">{initial(u.name)}</span>
            <div className="min-w-0 flex-1">
              {/* 1열(@lg 미만)에서는 상태가 이름 줄 오른쪽이다: 행은 이름·상태 / 이메일 / 역할·마지막 로그인 세 줄(DESIGN.md §4.5 1열 모드). */}
              <div className="flex items-start gap-3">
                {/* 이름과 `(나)` 사이는 진짜 공백이다: 없으면 낭독이 `데모 관리자나`로 붙었다. */}
                <p className="min-w-0 flex-1 wrap-anywhere type-label text-text">{u.name}{u.id === myId && <>{' '}<span className="type-caption text-text-faint">(나)</span></>}</p>
                <span className={`${FOLD_ABOVE['@lg']} flex shrink-0 items-center gap-2 whitespace-nowrap type-control`}><StatusLabel user={u} /></span>
              </div>
              <p className={`${CELL_SECONDARY} wrap-break-word text-text-muted`}>{withWordBreaks(u.username)}</p>
              {/* 좁으면 역할·마지막 로그인(@2xl)과 상태(@lg) 열이 숨으므로 아래로 접는다. 320px에서 고정 열이 폭을 다 가져가 이름이 글자마다 줄을 바꿨다.
                  초대 남은 시간은 1열에서 이 줄 끝에 붙는다. */}
              <p className={`${FOLD_ABOVE['@2xl']} ${CELL_SECONDARY} tabular-nums text-text-faint`}>
                {ROLE_LABEL[u.role]} · 마지막 로그인 {lastLoginLabel(u.last_login_at)}
                {st.detail && <span className={`${FOLD_ABOVE['@lg']} ${st.expiry ? EXPIRY_TEXT[st.expiry] : ''}`}> · {st.detail}</span>}
              </p>
            </div>
          </div>
        );
      },
    },
    { key: 'role', label: '역할', className: 'w-24 @4xl:w-40', hideBelow: '@2xl', render: (u) => <span className="text-text">{ROLE_LABEL[u.role]}</span> },
    { key: 'login', label: '마지막 로그인', className: 'w-36 @4xl:w-44', hideBelow: '@2xl', align: 'right', render: (u) => <span className="tabular-nums text-text-muted">{lastLoginLabel(u.last_login_at)}</span> },
    { key: 'status', label: '상태', className: 'w-32 @4xl:w-52', hideBelow: '@lg', render: statusOf },
    { key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16 @lg:w-20', align: 'right', render: (u) => <OverflowMenu label={`${u.name} 더보기`} items={menuFor(u)} /> },
  ];

  const target = pending && (pending.kind === 'disable' || pending.kind === 'delete' || pending.kind === 'relink') ? pending : null;
  const cancelInvite = target?.kind === 'delete' && target.user.status === 'invited';
  const liveTokensOf = (user: TeamUser) => tokens.filter((t) => t.created_by === user.id && !isExpired(t));
  const liveTokens = target ? liveTokensOf(target.user).length : 0;
  const tokenNote = liveTokens > 0 ? ` 이 사용자가 만든 API 토큰 ${liveTokens}개도 폐기됩니다.` : '';
  const confirmText = (() => {
    if (!target) return null;
    const { user } = target;
    if (target.kind === 'relink') return {
      title: `${user.status === 'invited' ? '초대 링크' : '비밀번호 재설정 링크'}를 다시 만들까요?`, message: '이미 보낸 링크는 바로 쓸 수 없게 됩니다.', confirm: '링크 다시 만들기', done: '',
    };
    if (target.kind === 'disable') return {
      title: `${user.name} 님의 계정을 비활성화할까요?`,
      message: `모든 기기에서 바로 로그아웃되고 다시 로그인할 수 없습니다.${tokenNote} 나중에 다시 활성화할 수 있습니다.`,
      confirm: '계정 비활성화', done: `${user.name} 님의 계정을 비활성화했습니다`,
    };
    if (cancelInvite) return {
      title: `${user.name} 님의 초대를 취소할까요?`,
      message: '이미 보낸 초대 링크를 쓸 수 없게 됩니다.',
      confirm: '초대 취소', cancel: '닫기', done: `${user.name} 님의 초대를 취소했습니다`,
    };
    // 비활성 계정은 이미 로그인이 막혀 있고 토큰도 폐기됐다. 막힌다고 다시 말하면 지금 상태를 잘못 읽게 된다.
    const active = user.status !== 'disabled';
    return {
      title: `${user.name} 님의 계정을 삭제할까요?`,
      message: `${active ? `모든 기기에서 바로 로그아웃${liveTokens > 0 ? `되고 이 사용자가 만든 API 토큰 ${liveTokens}개도 폐기` : ''}됩니다. ` : ''}활동 기록은 이름과 함께 남습니다. 되돌릴 수 없습니다.${active ? ' 로그인만 막으려면 비활성화하세요.' : ''}`,
      confirm: '계정 삭제', done: `${user.name} 님의 계정을 삭제했습니다`,
    };
  })();
  return (
    <div>
      <PageHeader title="사용자" countUnit="명" count={users?.length ?? null} compactActions>
        <Button onClick={() => setPending({ kind: 'invite' })}><UserPlus />사용자 초대</Button>
      </PageHeader>
      <div className="space-y-heading">
        {error && <LoadErrorBanner title="사용자를 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
        {users ? <ResourceTable ariaLabel="사용자 목록" rows={users} rowKey={(u) => String(u.id)} columns={columns} />
          : !error && <ResourceTableSkeleton label="사용자 목록" />}
      </div>

      {pending?.kind === 'invite' && <InviteDialog onClose={() => setPending(null)} onInvited={() => void load()} />}
      {pending?.kind === 'role' && <RoleDialog user={pending.user} writeTokens={liveTokensOf(pending.user).filter((t) => t.scope === 'write').length} onClose={() => setPending(null)} onDone={() => { setPending(null); void load(); }} />}
      {pending?.kind === 'link' && <LinkDialog user={pending.user} link={pending.link} onClose={() => setPending(null)} />}
      <ConfirmDialog
        isOpen={target !== null}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (!target || !confirmText) return;
          const { user } = target;
          if (target.kind === 'relink') void issueLink(user);
          else void run(() => (target.kind === 'disable' ? api.disableUser(user.id) : api.deleteUser(user.id)), confirmText.done);
        }}
        title={confirmText?.title ?? ''}
        message={confirmText?.message ?? ''}
        confirmLabel={confirmText?.confirm}
        cancelLabel={confirmText?.cancel}
        variant={target?.kind === 'relink' ? 'primary' : 'danger'}
        isProcessing={processing}
      />
    </div>
  );
}
