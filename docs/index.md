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
  text: v1.10.0 · 같은 수치를 한 화면에 한 번만 표시하고, API 오류율이 높은 서버는 확인 필요로 표시합니다. v1.8.0 이상에서는 Web만 업그레이드하면 됩니다
  link: https://github.com/ai-turn/everyup/releases/tag/v1.10.0

carousel:
  - title: 개요
    image: overview
    alt: EveryUp 개요 화면. 위쪽 타일에 진행 중 장애, 90일 최저 업타임, 24시간 오류 로그가 보입니다. 아래 차트는 응답이 없는 Checkout API의 응답 시간을 다른 모니터와 함께 그리고, 장애 구간을 붉게 표시합니다.
  - title: 업타임
    image: uptime
    alt: Storefront 업타임 모니터 상세 화면. 90일 업타임 아래에 30일과 24시간 업타임이 있고, 옆에 90일 이력과 인증서 만료까지 남은 날이 표시됩니다. 이어서 체크 응답 시간 차트와 장애 이력 표를 볼 수 있습니다.
  - title: 로그
    image: logs
    alt: 앱 로그 화면. 오류가 많은 앱부터 24시간 오류·경고 건수와 추이를 보여 주고, 앱마다 마지막 오류 메시지를 함께 표시합니다.
  - title: 인프라
    image: infra
    alt: edge-host-01 서버의 인프라 탭. CPU 67.4%, 메모리 72.8%(기준 70%를 넘어 확인 필요), 디스크 41.2% 사용률과 네트워크 수신·송신 추이 차트가 있습니다. 사용률 차트마다 확인 필요 기준선(70%)이 그어져 있고, CPU 차트에는 알림 규칙 선(80%)도 있습니다.
  - title: API 요청
    image: api
    alt: prod-server 서버에 있는 shop/api 컨테이너의 API 요청 탭. 위쪽 타일은 최근 10분의 요청 수, 오류 수, 응답 시간 p95를 지난주와 비교합니다. 그 아래 요청 추이는 상태 코드별 요청 막대, 오류율, 응답 시간을 같은 시간 축에 그리고 배포 시점을 표시합니다.
  - title: 트레이스
    image: trace
    alt: 결제 요청의 트레이스 패널. SERVER와 CLIENT span에서 난 오류(payment gateway timeout, certificate validation failed)와 attribute, 마스킹된 요청·응답 이벤트가 보이고, 위쪽에 관련 로그와 API 요청으로 가는 링크가 있습니다.
  - title: 알림
    image: alerts
    alt: 알림 화면의 알림 규칙 탭. 심각도, 유형, 상태로 규칙을 필터링할 수 있습니다. 발동 중인 규칙 4개가 지속 시간과 함께 맨 위에 있고, 규칙마다 심각도, 대상, 조건이 보입니다.

cards:
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: 응답하지 않는 사이트
    details: 웹 주소와 포트, Ping 응답을 주기적으로 확인합니다. 정기 작업은 하트비트로 확인합니다.
    link: /guide/uptime-monitors
    linkText: 업타임 모니터 추가하기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5Z"/><path d="M10 21.9V14L2.1 9.1"/><path d="m10 14 11.9-6.9"/><path d="M14 19.8v-8.1"/><path d="M18 17.5V9.4"/></svg>'
    title: 멈춘 컨테이너, 꽉 찬 디스크
    details: Docker Collector가 컨테이너 상태와 호스트의 CPU·메모리·디스크 사용률을 수집합니다.
    link: /guide/introduction#docker-collector
    linkText: Docker Collector가 수집하는 데이터 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>'
    title: 느려진 API, 실패한 요청
    details: 앱 코드를 고치지 않아도 eBPF Observer가 응답 시간과 트레이스를 수집합니다.
    link: /guide/ebpf-observer#notes
    linkText: API 요청 자동 수집 조건 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/></svg>'
    title: 반복되는 오류 로그
    details: 컨테이너와 앱 로그를 수집하고, 숫자나 ID만 다른 메시지는 패턴 하나로 묶습니다.
    link: /guide/introduction#features
    linkText: 핵심 기능 표 보기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/></svg>'
    title: 놓친 장애
    details: Slack·Telegram·이메일 등으로 알리고, 장애를 확인하면 반복 알림이 멈춥니다.
    link: /guide/notifications
    linkText: 알림 설정하기
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>'
    title: 누가 바꿨는지 모르는 설정
    details: 관리자와 읽기 전용 두 역할이 있고, 누가 무엇을 바꿨는지 감사 로그에 남습니다.
    link: /guide/users-roles
    linkText: 사용자와 역할 보기
---
