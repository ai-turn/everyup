---
layout: home

hero:
  name: EveryUp · 팀을 위한 셀프호스팅 모니터링
  text: 장애를 먼저 알아차리고, 원인까지 한 화면에서
  tagline: 설치는 컨테이너 하나면 되고, 모니터링할 서버에는 포트를 열지 않아도 됩니다.
  actions:
    - theme: brand
      text: 시작하기
      link: /guide/quickstart
    - theme: alt
      text: 데모 보기
      link: https://ai-turn.github.io/everyup/demo/

# 히어로 제목 위의 릴리스 소식 한 줄 (HomeNews.vue). 릴리스할 때 고친다.
news:
  label: 새 버전
  text: v1.6.3 · 서버의 로그·API 요청·메트릭 탭에서 앱 목록을 거치지 않고 데이터를 바로 봅니다
  link: https://github.com/ai-turn/everyup/releases/tag/v1.6.3

carousel:
  - title: 개요
    image: overview
    alt: EveryUp 개요 화면. 맨 위 요약 띠에 정상 서버 6/13, 평균 업타임 99.80%, 활성 장애 2건, 오류 로그 178건이 나옵니다. 그 아래에 살펴볼 서버 5대(edge-host-01과 prod-server는 장애, 3대는 확인 필요)와 업타임 체크 띠가 있고, 최근 장애와 업타임 모니터 목록이 이어집니다.
  - title: 업타임
    image: uptime
    alt: edge-host-01 서버의 Storefront 업타임 모니터. 24시간 업타임은 99.41%, 30일 업타임은 99.86%이고, 인증서 만료까지 82일 남았습니다. 그 아래에 지난 90일 업타임 띠(99.94%, 일부 실패한 날 3일)와 장애 이력, 선택한 기간의 응답 시간 차트(평균 137ms)가 있습니다.
  - title: 로그
    image: logs
    alt: 전체 로그 화면. 앱 7개마다 수집 상태, 최근 24시간 오류·경고 건수와 추이, 최근 로그가 나오고, 아래에는 자주 나온 오류·경고 목록이 있습니다.
  - title: 인프라
    image: infra
    alt: edge-host-01 서버의 인프라 탭. CPU 67.4%, 메모리 72.8%(기준 70%를 넘어 확인 필요), 디스크 41.2% 사용률과 네트워크 수신·송신 추이 차트가 있습니다. 사용률 차트마다 확인 필요 기준선(70%)이 그어져 있고, CPU 차트에는 알림 규칙 선(80%)도 있습니다.
  - title: API 요청
    image: api
    alt: prod-server 서버에 있는 api 컨테이너의 API 요청 탭. 위쪽에 상태 코드 비율 띠와 요청 수·오류율·응답 시간 p95 지표가 있고, 가운데 추이 차트는 요청과 오류를 10분 단위 막대로 보여 주며 배포 시점을 표시합니다. 맨 아래 표에는 Endpoint마다 요청 수, 오류율, p95, 마지막 오류가 나옵니다.
  - title: 트레이스
    image: trace
    alt: 결제 요청의 트레이스 패널. SERVER·CLIENT span에서 난 오류(payment gateway timeout, certificate validation failed), 마스킹된 요청 JSON, upstream_timeout 응답이 보이고, 로그·API 요청 탭으로 가는 링크가 있습니다.
  - title: 알림
    image: alerts
    alt: 알림 화면의 알림 규칙 탭. 규칙 9개를 업타임·API 요청·로그·메트릭·인프라·시스템 유형으로 걸러 볼 수 있고, 규칙마다 심각도, 대상, 발생 조건, 채널, 최근 발동 시각이 나옵니다.

cards:
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: 응답하지 않는 사이트
    details: 사이트와 포트는 HTTP·TCP·Ping 체크로 확인하고, 정기 작업은 하트비트로 지켜봅니다. 응답 본문의 키워드와 인증서 만료일도 확인합니다.
    link: /guide/uptime-monitors
    linkText: 업타임 모니터 추가하기
    screen: uptime
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5Z"/><path d="M10 21.9V14L2.1 9.1"/><path d="m10 14 11.9-6.9"/><path d="M14 19.8v-8.1"/><path d="M18 17.5V9.4"/></svg>'
    title: 멈춘 컨테이너, 꽉 찬 디스크
    details: 서버에 Docker Collector를 설치하면 컨테이너 상태와 호스트의 CPU·메모리·디스크 사용률이 대시보드에 올라옵니다.
    link: /guide/introduction#docker-collector
    linkText: Docker Collector가 모으는 데이터 보기
    screen: infra
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>'
    title: 느려진 API, 실패한 요청
    details: 앱 코드를 고치지 않아도 eBPF Observer가 응답 시간과 트레이스를 모읍니다. 요청·응답의 헤더와 바디까지 보려면 OpenTelemetry를 연결합니다.
    link: /guide/ebpf-observer#notes
    linkText: API 요청 자동 수집 조건 보기
    screen: api
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/></svg>'
    title: 반복되는 오류 로그
    details: 컨테이너와 앱 로그를 한곳에 모읍니다. 오류·경고가 언제 늘었는지 추이로 보여 주고, 숫자나 ID만 다른 메시지는 패턴 하나로 묶습니다.
    link: /guide/introduction#핵심-기능
    linkText: 핵심 기능 표 보기
    screen: logs
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/></svg>'
    title: 놓친 장애
    details: 알림은 Telegram·Discord·Slack·이메일·ntfy·Webhook으로 보냅니다. 팀원 한 명이 장애를 확인하면 반복 알림이 멈추고, 점검 시간에는 알림을 보내지 않습니다.
    link: /guide/notifications
    linkText: 알림 설정하기
    screen: alerts
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>'
    title: 누가 바꿨는지 모르는 설정
    details: 계정 권한은 관리자와 읽기 전용 두 가지입니다. 자동화에는 API 토큰을 쓰고, 누가 무엇을 바꿨는지는 감사 로그에 남습니다.
    link: /guide/users-roles
    linkText: 사용자와 역할 보기
---
