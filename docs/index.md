---
layout: home

hero:
  name: EveryUp · 팀을 위한 셀프호스팅 모니터링
  text: 장애를 먼저 알아차리고, 원인까지 한 화면에서
  tagline: 컨테이너 하나로 설치하고, 모니터링할 서버에는 포트를 열지 않습니다.
  actions:
    - theme: brand
      text: 시작하기
      link: /guide/quickstart
    - theme: alt
      text: 라이브 데모
      link: https://ai-turn.github.io/everyup/demo/

carousel:
  - title: 개요
    image: overview
    alt: EveryUp 개요 화면. 정상 서버 6/13, 평균 업타임 99.80%, 활성 장애 2건, 오류 로그 178건의 요약 띠, 살펴볼 서버 5대(edge-host-01과 prod-server 장애, 확인 필요 3대)와 업타임 체크 띠, 최근 장애와 업타임 모니터 목록.
  - title: 업타임
    image: uptime
    alt: edge-host-01 서버의 Storefront 업타임 모니터. 24시간 업타임 99.41%, 30일 업타임 99.86%, 인증서 만료 82일 남음, 그 아래 지난 90일 업타임 띠(99.94%, 일부 실패 3일)와 장애 이력, 선택 기간 평균 137ms의 응답 시간 차트.
  - title: 로그
    image: logs
    alt: 전체 로그 화면. 앱 7개마다 수집 상태, 최근 24시간 오류·경고 건수와 추이, 최근 로그. 아래에 자주 발생한 오류·경고 목록.
  - title: 인프라
    image: infra
    alt: edge-host-01 서버의 인프라 탭. CPU 67.4%, 메모리 72.8%(확인 필요, 기준 70%), 디스크 41.2% 사용률과 네트워크 In·Out 추이 차트. 사용률 차트마다 확인 필요 기준선 70%가 있고, CPU 차트에는 알림 규칙 80% 선도 있다.
  - title: API 요청
    image: api
    alt: prod-server 서버에 있는 api 컨테이너의 API 요청 탭. 상태 코드 비율 띠, 요청 수·오류율·응답 시간 p95 지표, 10분 단위 요청·오류 막대와 배포 표시가 있는 추이 차트, Endpoint별 요청·오류율·p95·마지막 오류 표.
  - title: 트레이스
    image: trace
    alt: 결제 요청 트레이스 패널. SERVER·CLIENT span 오류(payment gateway timeout, certificate validation failed), 마스킹된 요청 JSON과 upstream_timeout 응답, 로그·API 요청 탭으로 이동하는 링크.
  - title: 알림
    image: alerts
    alt: 알림 화면의 알림 규칙 탭. 규칙 9개를 업타임·API 요청·로그·메트릭·인프라·시스템으로 거를 수 있고, 규칙마다 심각도·대상·발생 조건·채널·최근 발동을 보여 준다.

features:
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: 응답하지 않는 사이트
    details: HTTP·TCP·Ping으로 검사하고, 정기 작업은 하트비트로 지켜봅니다. 응답 키워드와 인증서 만료일도 확인합니다.
    link: /guide/uptime-monitors
    linkText: 업타임 모니터 추가하기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5Z"/><path d="M10 21.9V14L2.1 9.1"/><path d="m10 14 11.9-6.9"/><path d="M14 19.8v-8.1"/><path d="M18 17.5V9.4"/></svg>'
    title: 멈춘 컨테이너, 꽉 찬 디스크
    details: Docker Collector가 컨테이너 상태와 호스트의 CPU·메모리·디스크를 수집합니다.
    link: /guide/introduction#docker-collector
    linkText: 수집 데이터 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>'
    title: 느려진 API, 실패한 요청
    details: eBPF Observer가 앱 수정 없이 응답 시간과 트레이스를 수집합니다. OpenTelemetry를 연결하면 요청·응답의 헤더와 바디도 봅니다.
    link: /guide/ebpf-observer
    linkText: API 자동 수집 조건 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/></svg>'
    title: 반복되는 오류 로그
    details: 컨테이너와 앱의 로그를 모아 오류·경고 추이를 보여 주고, 같은 메시지는 패턴으로 묶습니다.
    link: /guide/introduction#핵심-기능
    linkText: 로그 기능 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/></svg>'
    title: 장애 알림과 대응
    details: Telegram·Discord·Slack·이메일·ntfy·Webhook으로 알립니다. 누군가 장애를 확인하면 반복 알림이 멈추고, 점검 시간에는 알림을 보내지 않습니다.
    link: /guide/notifications
    linkText: 알림 설정하기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>'
    title: 팀이 함께 쓰는 대시보드
    details: 관리자와 읽기 전용 계정으로 권한을 나눕니다. 자동화에는 API 토큰을 쓰고, 누가 무엇을 바꿨는지는 감사 로그에 남습니다.
    link: /guide/users-roles
    linkText: 사용자와 역할 보기
---
