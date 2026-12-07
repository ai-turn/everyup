import { useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { ButtonLink, ConfirmDialog, FOLD_ABOVE, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, ResourceTableSkeleton, Tooltip, type OverflowMenuItem, type ResourceColumn } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { env } from '../../config/env';
import { api, type ApiToken, type TeamUser, type UserLink } from '../../services/api';
import { isExpired } from '../../features/api-tokens/tokenDisplay';
import { getErrorMessage } from '../../utils/errors';
import { InvitePanel } from '../../features/users/InvitePanel';
import { LinkDialog, RoleDialog } from '../../features/users/UserDialogs';
import { EXPIRY_TEXT, initial, lastLoginLabel, ROLE_LABEL, ROLE_PERMISSIONS, userStatus } from '../../features/users/userDisplay';
import { USERS_PATH, NEW_USER_PATH } from '../../features/users/userPaths';
import { Ban, CircleCheck, KeyRound, Link2, Trash2, UserCog, UserPlus } from 'lucide-react';

type Pending =
  | { kind: 'role'; user: TeamUser }
  | { kind: 'link'; user: TeamUser; link: UserLink }
  | { kind: 'disable' | 'delete'; user: TeamUser }
  | null;

const SELF = '자기 계정은 여기서 바꿀 수 없습니다';

/** 환경 설정 › 사용자(목업 §1). 관리자만 들어온다(읽기 전용은 서버가 403, 화면은 환경 설정으로 돌려보낸다). */
export function UsersPage() {
  useBreadcrumb([{ label: '사용자' }]);
  const { user: me, isAdmin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const inviting = useMatch(NEW_USER_PATH) !== null;
  const [users, setUsers] = useState<TeamUser[] | null>(null);
  // 비활성화·삭제하면 그 사람이 만든 API 토큰도 폐기된다. 확인 창이 몇 개인지 말한다(못 불러오면 말하지 않는다).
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

  // 목록에서 열었으면 뒤로 가기로 닫는다(서버 추가 패널과 같다). 주소로 왔으면 목록으로 바꾼다.
  const openedFromList = (location.state as { fromList?: boolean } | null)?.fromList === true;
  const closeInvite = useCallback(() => {
    if (openedFromList) navigate(-1);
    else navigate(USERS_PATH, { replace: true });
  }, [openedFromList, navigate]);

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
    try {
      setPending({ kind: 'link', user, link: await api.createUserLink(user.id) });
      void load();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    }
  };

  const menuFor = (user: TeamUser): OverflowMenuItem[] => {
    const self = user.id === myId;
    const selfLock = self ? { disabled: true, disabledReason: SELF } : {};
    if (user.status === 'invited') return [
      { label: '초대 링크 다시 만들기', icon: Link2, onSelect: () => void issueLink(user) },
      { label: '초대 취소', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }) },
    ];
    if (user.status === 'disabled') return [
      { label: '다시 활성화', icon: CircleCheck, onSelect: () => void run(() => api.enableUser(user.id), `${user.name} 님을 다시 활성화했습니다`) },
      { label: '삭제', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }) },
    ];
    return [
      { label: '역할 바꾸기', icon: UserCog, onSelect: () => setPending({ kind: 'role', user }), ...selfLock },
      { label: '비밀번호 재설정 링크', icon: KeyRound, onSelect: () => void issueLink(user), ...(self ? { disabled: true, disabledReason: '내 비밀번호는 환경 설정의 비밀번호 변경에서 바꿉니다' } : {}) },
      { label: '비활성화', icon: Ban, danger: true, onSelect: () => setPending({ kind: 'disable', user }), ...selfLock },
      { label: '삭제', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }), ...selfLock },
    ];
  };

  const columns: ResourceColumn<TeamUser>[] = [
    {
      key: 'user', label: '사용자', render: (u) => (
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-hover type-label-sm text-text-muted">{initial(u.name)}</span>
          <div className="min-w-0">
            <p className="wrap-anywhere type-label text-text">{u.name}{u.id === myId && <span className="ml-1.5 type-caption text-text-faint">나</span>}</p>
            <p className="wrap-anywhere type-caption text-text-muted">{u.username}</p>
            {/* 좁으면 역할·마지막 로그인 열이 숨으므로 아래로 접는다(DESIGN.md §4.5). 390px에서 고정 열이 폭을 다 가져가 이름이 사라졌다. */}
            <p className={`${FOLD_ABOVE['@lg']} wrap-anywhere type-caption tabular-nums text-text-faint`}>{ROLE_LABEL[u.role]} · 마지막 로그인 {lastLoginLabel(u.last_login_at)}</p>
          </div>
        </div>
      ),
    },
    { key: 'role', label: '역할', className: 'w-24', hideBelow: '@lg', render: (u) => <span className="text-text">{ROLE_LABEL[u.role]}</span> },
    { key: 'login', label: '마지막 로그인', className: 'w-36', hideBelow: '@lg', align: 'right', render: (u) => <span className="tabular-nums text-text-muted">{lastLoginLabel(u.last_login_at)}</span> },
    {
      key: 'status', label: '상태', className: 'w-36', render: (u) => {
        const s = userStatus(u);
        return <span className="flex min-w-0 items-center gap-2"><StatusShape tone={s.tone} /><span className="truncate text-text">{s.label}</span>
          {s.detail && <Tooltip content={s.detail} overflow><span className={`truncate type-caption tabular-nums ${s.expiry ? EXPIRY_TEXT[s.expiry] : 'text-text-faint'}`}>{s.detail}</span></Tooltip>}</span>;
      },
    },
    { key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16', align: 'right', render: (u) => <OverflowMenu label={`${u.name} 더보기`} items={menuFor(u)} /> },
  ];

  const target = pending && (pending.kind === 'disable' || pending.kind === 'delete') ? pending : null;
  const cancelInvite = target?.kind === 'delete' && target.user.status === 'invited';
  const liveTokens = target ? tokens.filter((t) => t.created_by === target.user.id && !isExpired(t)).length : 0;
  const tokenNote = liveTokens > 0 ? ` 이 사용자가 만든 API 토큰 ${liveTokens}개도 폐기됩니다.` : '';
  return (
    <div>
      <PageHeader title="사용자" count={users?.length ?? null} subtitle="함께 쓰는 계정과 역할. 메일은 보내지 않고 링크나 임시 비밀번호를 직접 전달합니다.">
        <ButtonLink to={NEW_USER_PATH} state={{ fromList: true }} aria-expanded={inviting}><UserPlus />사용자 초대</ButtonLink>
      </PageHeader>
      <div className="section-stack">
        <div className="space-y-heading">
          {error && <LoadErrorBanner title="사용자를 불러오지 못했습니다" message={error} onRetry={() => void load()} retrying={loading} />}
          {users ? <ResourceTable ariaLabel="사용자 목록" rows={users} rowKey={(u) => String(u.id)} columns={columns} />
            : !error && <ResourceTableSkeleton label="사용자 목록" />}
        </div>
        <section aria-labelledby="roles-heading" className="space-y-label">
          <h2 id="roles-heading" className="type-section text-text">역할</h2>
          <ResourceTable ariaLabel="역할별 권한" rowKey={(r) => r.role} rows={(['admin', 'viewer'] as const).map((role) => ({ role: ROLE_LABEL[role], ...ROLE_PERMISSIONS[role] }))} columns={[
            { key: 'role', label: '역할', className: 'w-24', hideBelow: '@lg', render: (r) => <span className="text-text">{r.role}</span> },
            { key: 'can', label: '할 수 있는 일', render: (r) => <span className="text-text-muted">{r.can}</span> },
            { key: 'cannot', label: '할 수 없는 일', hideBelow: '@lg', render: (r) => <span className="text-text-muted">{r.cannot}</span> },
          ]} />
        </section>
      </div>

      <InvitePanel open={inviting} onClose={closeInvite} onInvited={() => void load()} />
      {pending?.kind === 'role' && <RoleDialog user={pending.user} onClose={() => setPending(null)} onDone={() => { setPending(null); void load(); }} />}
      {pending?.kind === 'link' && <LinkDialog user={pending.user} link={pending.link} onClose={() => setPending(null)} />}
      <ConfirmDialog
        isOpen={target !== null}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (!target) return;
          const { user } = target;
          void (target.kind === 'disable'
            ? run(() => api.disableUser(user.id), `${user.name} 님을 비활성화했습니다`)
            : run(() => api.deleteUser(user.id), cancelInvite ? '초대를 취소했습니다' : `${user.name} 님을 삭제했습니다`));
        }}
        title={target?.kind === 'disable' ? `${target.user.name} 님을 비활성화할까요?` : cancelInvite ? '초대를 취소할까요?' : `${target?.user.name} 님을 삭제할까요?`}
        message={target?.kind === 'disable'
          ? `로그인이 바로 막히고, 열려 있는 로그인도 끊깁니다.${tokenNote} 나중에 다시 활성화할 수 있습니다.`
          : cancelInvite ? '보낸 초대 링크를 더 이상 쓸 수 없습니다.'
            : `로그인이 바로 막힙니다.${tokenNote} 이 사용자가 남긴 기록은 이름과 함께 남습니다. 잠시 막기만 하려면 비활성화를 쓰세요.`}
        confirmLabel={target?.kind === 'disable' ? '비활성화' : cancelInvite ? '초대 취소' : '삭제'}
        isProcessing={processing}
      />
    </div>
  );
}
