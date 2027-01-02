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
  text: v1.14.2 · 메트릭 그래프를 누르면 그 자리에서 커집니다
  link: https://github.com/ai-turn/everyup/releases/tag/v1.14.2

carousel:
  - title: 개요
    image: overview
    alt: EveryUp 개요 화면. 위쪽 타일에 진행 중 장애, 90일 최저 업타임, 24시간 오류 로그가 보입니다. 아래 차트는 응답이 없는 Checkout API의 응답 시간을 다른 모니터와 함께 그리고, 장애 구간을 붉게 표시합니다.
  - title: 업타임
    image: uptime
    alt: Storefront 업타임 모니터 상세 화면. 90일 업타임 아래에 30일과 24시간 업타임이 있고, 옆에 90일 이력과 인증서 만료까지 남은 날이 표시됩니다. 이어서 체크 응답 시간 차트와 장애 이력 표를 볼 수 있습니다.
  - title: 로그
    image: logs
    alt: 전체 로그 화면. 오류가 많은 앱과 컨테이너부터 24시간 오류·경고 건수와 추이를 보여 주고, 각각의 마지막 오류 메시지를 함께 표시합니다.
  - title: 인프라
    image: infra
    alt: edge-host-01 서버의 인프라 탭. 최근 6시간의 CPU(67.4%)와 메모리(72.8%, 기준 70%를 넘어 확인 필요) 사용률 차트가 있고, 그 아래로 디스크 사용률 41.2%와 네트워크 수신·송신 속도가 이어집니다. 두 차트에는 확인 필요 기준선(70%)이 그어져 있고, CPU 차트에는 알림 규칙 선(80%)도 있습니다.
  - title: API 요청
    image: api
    alt: prod-server 서버에 있는 shop/api 컨테이너의 API 요청 탭. 위쪽 타일은 최근 10분의 요청 수, 오류 수, 응답 시간 p95를 지난주와 비교합니다. 그 아래 요청 추이는 상태 코드별 요청 막대, 오류율, 응답 시간을 같은 시간 축에 그리고 배포 시점을 표시합니다.
  - title: 트레이스
    image: trace
    alt: 503으로 실패한 결제 요청의 트레이스 패널. 실패한 곳(POST payments.partner.io/charge)과 원인(payment gateway timeout)이 맨 위에 있고, 그 아래에 처리 과정이 시간축 막대로 이어집니다. 관련 로그와 마스킹된 요청·응답 바디도 함께 보입니다.
  - title: 알림
    image: alerts
    alt: 알림 화면의 알림 규칙 탭. 심각도, 유형, 상태로 규칙을 필터링할 수 있습니다. 발동 중인 규칙 6개가 지속 시간과 함께 맨 위에 있고, 규칙마다 심각도, 대상, 조건이 보입니다.

cards:
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: 응답하지 않는 사이트
    details: 웹 주소와 포트, Ping 응답을 주기적으로 확인합니다. 정기 작업은 하트비트로 확인합니다.
    link: /guide/uptime-monitors
    linkText: 업타임 모니터 추가하기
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
