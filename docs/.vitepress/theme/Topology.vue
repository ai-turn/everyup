<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { glue } from './glue'

// 무엇이 어느 서버에 설치되고 연결이 어느 방향으로 생기는지 보여 주는 배치 구성도. 홈(히어로 아래)과 소개 페이지에서 쓴다.
// 이미지가 아니라 텍스트라서 스크린 리더가 그대로 읽고, 폭이 좁으면(컨테이너 860px 미만, 문서 본문 포함) 세로로 쌓인다.
// 문법은 diagram-design skill의 deployment 유형을 따른다: 서버 = 점선 영역, 설치되는 것 = 칩, 연결 = 프로토콜·포트.
// 근거: 설치기 Compose(agent_installer.go)는 호스트 포트를 열지 않는다. eBPF Observer는 API 요청 수집을 고를 때만 설치된다.
// 아이콘: 앱과 같은 Lucide(ISC, lucide-static 1.71.0) 24px · 선 1.75(custom.css .topology-icon). rect·circle은 path로 옮겼다.
const icons = {
  server: ['M4 2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z', 'M4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z', 'M6 6h.01', 'M6 18h.01'],
  box: ['M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z', 'm3.3 7 8.7 5 8.7-5', 'M12 22V12'],
  container: ['M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5Z', 'M10 21.9V14L2.1 9.1', 'm10 14 11.9-6.9', 'M14 19.8v-8.1', 'M18 17.5V9.4'],
  scan: ['M3 7V5a2 2 0 0 1 2-2h2', 'M17 3h2a2 2 0 0 1 2 2v2', 'M21 17v2a2 2 0 0 1-2 2h-2', 'M7 21H5a2 2 0 0 1-2-2v-2', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'm16 16-1.9-1.9'],
  chart: ['M3 3v16a2 2 0 0 0 2 2h16', 'm19 9-5 5-4-4-3 3'],
  bell: ['M10.268 21a2 2 0 0 0 3.464 0', 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326'],
}

// heading: 홈에서는 구성도 위에 섹션 제목과 한 줄 설명을 둔다 (소개 페이지는 문서 제목 아래라 두지 않는다)
defineProps<{ noCaption?: boolean; heading?: boolean }>()

const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const link = (path: string) => withBase((ko.value ? '' : '/en') + path)

// 문구의 가운뎃점이 줄 맨 앞에 오지 않게 glue를 건다 (glue.ts)
const t = computed(() => {
  const s = ko.value
    ? {
        host: '모니터링할 서버',
        existing: '운영 중',
        app: '앱 컨테이너',
        appDesc: '코드·이미지는 그대로',
        collectorDesc: '컨테이너 상태, stdout/stderr 로그, 호스트 메트릭',
        optional: '선택',
        install: '설치',
        sockDesc: '상태·로그 읽기',
        otlpDesc: 'Observer가 보내는 트레이스',
        alt: 'Docker Collector 없이 수집',
        ebpfDesc: 'API 응답 시간과 트레이스, 앱 코드는 그대로',
        outbound: '인바운드 포트 불필요',
        dash: '대시보드 서버',
        webDesc: 'UI, REST API, SQLite, 알림 규칙 평가',
        uptime: '업타임 모니터',
        uptimeDesc: '웹 주소·포트·Ping 체크, 정기 작업 하트비트',
        otel: 'OTLP Endpoint',
        otelDesc: 'Docker 밖의 앱용',
        alert: '알림 발송',
        channels: '알림 채널',
        email: '이메일',
        heading: '어떻게 연결되나요',
        intro: 'Docker Collector는 대시보드 서버로 나가는 연결만 쓰므로, 모니터링할 서버에 포트를 새로 열지 않습니다.',
        caption:
          '모니터링할 서버마다 설치한 Collector는 수집하도록 선택한 데이터를 Web으로 보냅니다. 켜 둔 규칙의 조건을 충족하면 Web이 연결된 채널로 알림을 보냅니다.',
      }
    : {
        host: 'Monitored server',
        existing: 'existing',
        app: 'App containers',
        appDesc: 'No code or image changes',
        collectorDesc: 'Container state, stdout/stderr logs, host metrics',
        optional: 'optional',
        install: 'install',
        sockDesc: 'reads state & logs',
        otlpDesc: 'Observer sends traces',
        alt: 'Without the Docker Collector',
        ebpfDesc: 'API response times and traces, no app code changes',
        outbound: 'no inbound ports',
        dash: 'Dashboard server',
        webDesc: 'UI, REST API, SQLite, alert rule evaluation',
        uptime: 'Uptime monitors',
        uptimeDesc: 'Web address, port, and ping checks, heartbeats for scheduled jobs',
        otel: 'OTLP Endpoint',
        otelDesc: 'for apps outside Docker',
        alert: 'notifications',
        channels: 'Notification channels',
        email: 'Email',
        heading: 'How it connects',
        intro: 'The Docker Collector only makes outbound connections to the dashboard server, so monitored servers open no new ports.',
        caption:
          'The Collector on each monitored server sends the selected data to Web. Web notifies your connected channels when enabled rule conditions are met.',
      }
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, glue(v)])) as typeof s
})
</script>

<template>
  <figure class="topology">
    <div v-if="heading" class="home-head">
      <h2 class="home-h2">{{ t.heading }}</h2>
      <p class="home-lede">{{ t.intro }}</p>
    </div>
    <div class="topology-flow">
      <div class="topology-zone">
        <p class="topology-place"><svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.server" :key="d" :d="d" /></svg>{{ t.host }}</p>
        <div class="topology-chip is-existing">
          <svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.box" :key="d" :d="d" /></svg>
          <span class="topology-tag">{{ t.existing }}</span>
          <strong>{{ t.app }}</strong>
          <span class="topology-sub">{{ t.appDesc }}</span>
        </div>
        <div class="topology-hop">
          <svg class="topology-hop-arrow" viewBox="0 0 12 24" aria-hidden="true"><path d="M6 0v20M1 15l5 5 5-5" /></svg>
          <code>docker.sock:ro</code><span>{{ t.sockDesc }}</span>
        </div>
        <div class="topology-chip">
          <svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.container" :key="d" :d="d" /></svg>
          <span class="topology-tag">{{ t.install }}</span>
          <a :href="link('/reference/collector')">Docker Collector</a>
          <span class="topology-sub">{{ t.collectorDesc }}</span>
        </div>
        <div class="topology-hop">
          <svg class="topology-hop-arrow" viewBox="0 0 12 24" aria-hidden="true"><path d="M6 24V4M1 9l5-5 5 5" /></svg>
          <code>OTLP/HTTP :4318</code><span>{{ t.otlpDesc }}</span>
        </div>
        <div class="topology-chip is-optional">
          <svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.scan" :key="d" :d="d" /></svg>
          <span class="topology-tag">{{ t.optional }}</span>
          <a :href="link('/guide/ebpf-observer')">eBPF Observer</a>
          <span class="topology-sub">{{ t.ebpfDesc }}</span>
        </div>
      </div>

      <div class="topology-edge is-primary">
        <svg class="topology-arrow" aria-hidden="true"><line x1="0" y1="6" x2="100%" y2="6" /><svg x="100%" overflow="visible"><path d="M-6 1l6 5-6 5" /></svg></svg>
        <p><code>HTTP(S) :3001</code><strong>{{ t.outbound }}</strong></p>
      </div>

      <div class="topology-zone">
        <p class="topology-place"><svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.server" :key="d" :d="d" /></svg>{{ t.dash }}</p>
        <div class="topology-chip is-focal">
          <svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.chart" :key="d" :d="d" /></svg>
          <span class="topology-tag">{{ t.install }}</span>
          <strong>EveryUp Web</strong>
          <span class="topology-sub">{{ t.webDesc }}</span>
          <p class="topology-subhead">{{ t.alt }}</p>
          <ul>
            <li><a :href="link('/guide/uptime-monitors')">{{ t.uptime }}</a><span class="topology-sub">{{ t.uptimeDesc }}</span></li>
            <li><a :href="link('/guide/monitoring-setup') + '#direct-otel'">{{ t.otel }}</a><span class="topology-sub"><code>/api/v1/otlp</code> {{ t.otelDesc }}</span></li>
          </ul>
        </div>
      </div>

      <div class="topology-edge">
        <svg class="topology-arrow" aria-hidden="true"><line x1="0" y1="6" x2="100%" y2="6" /><svg x="100%" overflow="visible"><path d="M-6 1l6 5-6 5" /></svg></svg>
        <p><code>HTTPS · SMTP</code>{{ t.alert }}</p>
      </div>

      <div class="topology-zone">
        <p class="topology-place"><svg class="topology-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in icons.bell" :key="d" :d="d" /></svg><a :href="link('/guide/notifications')">{{ t.channels }}</a></p>
        <ul class="topology-channels">
          <li>Telegram</li>
          <li>Discord</li>
          <li>Slack</li>
          <li>{{ t.email }}</li>
          <li>ntfy</li>
          <li>Webhook</li>
        </ul>
      </div>
    </div>
    <figcaption v-if="!noCaption">{{ t.caption }}</figcaption>
  </figure>
</template>
