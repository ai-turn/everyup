import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { api, type AgentServiceSnapshot, type ConnectedAgent } from '../../services/api';
import type { CollectorSetupStatus } from '../../services/api/agents';
import { getErrorMessage } from '../../utils/errors';
import { useConnectionAddress } from './useConnectionAddress';
import { setupGuide } from './setupGuide';

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export function buildInstallCommand(webBaseUrl: string, joinCode: string): string {
  const baseUrl = webBaseUrl.trim().replace(/\/+$/, '') || 'http://EVERYUP_WEB_SERVER:3001';
  return `curl -fsSL ${shellQuote(`${baseUrl}/api/v1/agents/install.sh`)} | sudo sh -s -- ${shellQuote(baseUrl)} ${shellQuote(joinCode)}`;
}

/** 다시 설치하면 코드를 받은 뒤(만료 10분 전 = 발급 시각 이후)에 등록한 기록이 있어야 새 설치다. */
function installed(status: CollectorSetupStatus | null, existingAgent: string | undefined, expiresAt: string): boolean {
  return !existingAgent
    || Boolean(expiresAt && status?.lastEnrolledAt && new Date(status.lastEnrolledAt).getTime() >= new Date(expiresAt).getTime() - 600_000);
}

/** 일회용 연결 코드(Docker Collector를 만들 때나 새 코드를 받을 때 돌아온다). */
export interface JoinCode { joinCode: string; expiresAt: string }

/**
 * Docker Collector 설치 단계의 상태: 일회용 연결 코드, 설치 명령, 5초마다 확인하는 연결 상태.
 * 설치 대화 상자(AddServiceModal)와 서버 추가 패널(ServerAddPanel)이 같은 단계를 쓴다.
 *
 * @param existingAgent 이미 있는 Docker Collector의 다시 설치·적용 명령이면 그 ID. 새 코드를 받아 시작하고,
 *   코드를 받은 뒤에 다시 등록해야 연결된 것으로 본다.
 * @param onConnected 연결과 설정 적용을 처음 확인했을 때 한 번 부른다.
 * @param active false면 자동 확인을 멈춘다(닫힌 서버 추가 패널).
 */
export function useDockerInstall({ existingAgent, onConnected, active = true }: { existingAgent?: string; onConnected: () => void; active?: boolean }) {
  const [agentId, setAgentId] = useState(existingAgent ?? '');
  const [joinCode, setJoinCode] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [refreshingCode, setRefreshingCode] = useState(Boolean(existingAgent));
  const [codeExpired, setCodeExpired] = useState(false);
  const [setupStatus, setSetupStatus] = useState<CollectorSetupStatus | null>(null);
  const [setupError, setSetupError] = useState('');
  const [connectedAgent, setConnectedAgent] = useState<ConnectedAgent | null>(null);
  const [detectedServices, setDetectedServices] = useState<AgentServiceSnapshot[]>([]);
  const [checking, setChecking] = useState(false);
  const address = useConnectionAddress();
  const announced = useRef(false);
  const checkedOnce = useRef(false);
  // 부르는 쪽은 그릴 때마다 새 함수를 넘긴다. 확인 주기가 그때마다 다시 시작되지 않게 ref로 둔다.
  const onConnectedRef = useRef(onConnected);
  useEffect(() => { onConnectedRef.current = onConnected; });

  useEffect(() => {
    setCodeExpired(false);
    if (!expiresAt) return;
    const remaining = new Date(expiresAt).getTime() - Date.now();
    if (remaining <= 0) { setCodeExpired(true); return; }
    const timer = window.setTimeout(() => setCodeExpired(true), remaining);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (!existingAgent) return;
    let live = true;
    api.createAgentJoinCode(existingAgent)
      .then((res) => {
        if (!live) return;
        setJoinCode(res.joinCode);
        setExpiresAt(res.expiresAt);
      })
      .catch((err) => { if (live) toast.error(getErrorMessage(err)); })
      .finally(() => { if (live) setRefreshingCode(false); });
    return () => { live = false; };
  }, [existingAgent]);

  const check = useCallback(async (showLoading = false) => {
    if (!agentId) return;
    if (showLoading) setChecking(true);
    try {
      const [agents, serviceList, status] = await Promise.all([
        api.getAgents(),
        api.getAgentServices(agentId),
        api.getCollectorSetupStatus(agentId),
      ]);
      const current = (agents ?? []).find((candidate) => candidate.id === agentId);
      setSetupStatus(status);
      setSetupError('');
      const firstCheck = !checkedOnce.current;
      checkedOnce.current = true;
      if (!current) { setConnectedAgent(null); return; }
      setConnectedAgent(current);
      setDetectedServices(serviceList ?? []);
      if (status.connected && status.configApplied && installed(status, existingAgent, expiresAt) && !announced.current) {
        announced.current = true;
        if (!firstCheck) toast.success('Docker Collector 연결을 확인했습니다');
        onConnectedRef.current();
      }
    } catch {
      // 확인은 5초마다 다시 한다. 실패는 본문의 상태 자리 한 곳에서만 말한다(토스트를 겹치지 않는다).
      setSetupError('연결 상태를 확인하지 못했습니다. 5초 뒤 자동으로 다시 확인합니다.');
    } finally {
      if (showLoading) setChecking(false);
    }
  }, [agentId, existingAgent, expiresAt]);

  useEffect(() => {
    if (!agentId || !active) return;
    void check(false);
    const timer = window.setInterval(() => void check(false), 5_000);
    return () => window.clearInterval(timer);
  }, [agentId, active, check]);

  /** 방금 만든 Docker Collector의 설치를 시작한다. */
  const start = useCallback((id: string, code: JoinCode) => {
    setAgentId(id);
    setJoinCode(code.joinCode);
    setExpiresAt(code.expiresAt);
  }, []);

  const refreshCode = async () => {
    if (!agentId) return;
    setRefreshingCode(true);
    try {
      const res = await api.createAgentJoinCode(agentId);
      setJoinCode(res.joinCode);
      setExpiresAt(res.expiresAt);
      toast.success('새 연결 코드를 발급했습니다');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRefreshingCode(false);
    }
  };

  const connected = !setupError && Boolean(setupStatus?.connected && setupStatus.configApplied && installed(setupStatus, existingAgent, expiresAt));
  // 진행 표시의 `기능 확인`은 설정 가이드의 필수 완료와 같은 판정이다(setupGuide).
  const diagnosed = connected && Boolean(connectedAgent && setupGuide(connectedAgent, setupStatus).requiredComplete);

  return {
    agentId,
    existing: Boolean(existingAgent),
    start,
    check,
    checking,
    refreshCode,
    refreshingCode,
    codeExpired,
    codeUnavailable: !joinCode || refreshingCode || codeExpired,
    expiresAt,
    address,
    installCommand: buildInstallCommand(address.baseUrl, joinCode),
    setupStatus: setupError ? null : setupStatus,
    setupError,
    connectedAgent,
    detectedServices,
    connected,
    diagnosed,
  };
}

export type DockerInstall = ReturnType<typeof useDockerInstall>;
