<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { glue } from './glue'

// 홈 마무리 섹션 바로 앞의 자주 묻는 질문. 답은 저장소의 코드·가이드로 확인한 사실만 쓴다.
// 근거: Web 이미지만 배포(릴리스에 바이너리 없음), agent_installer.go의 docker.sock:ro 마운트,
// agent/internal/discovery/docker.go는 Docker API에 GET만 보냄, docker-publish.yml의 linux/amd64,linux/arm64,
// config.go의 보존 기본값, guide/backup-restore.md.
// CPU·메모리 최소 사양은 정해 두거나 측정한 값이 없어서 넣지 않았다. eBPF Observer의 메모리만 측정했다(agent_installer.go ebpf_memory).
// 답의 문자열은 v-html로 그린다(<code>만 쓴다). 링크는 base와 언어 경로를 붙이도록 따로 둔다.
// 배치: 넓은 화면에서는 왼쪽 1/3에 제목, 오른쪽 2/3에 질문 목록. 위 섹션들과 같은 1152px 폭·왼쪽 정렬을 지키면서
// 답의 한 줄 길이(최대 34em, 약 510px)는 읽기 좋은 폭으로 둔다. 예전에는 768px 목록만 왼쪽에 붙어 오른쪽 1/3이 비었다.
interface Item {
  q: string
  a: string[]
  links: { text: string; href: string }[]
}

const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const GH = 'https://github.com/ai-turn/everyup'
const link = (path: string) => (path.startsWith('http') ? path : withBase((ko.value ? '' : '/en') + path))

const items = computed<Item[]>(() =>
  ko.value
    ? [
        {
          q: 'Docker 없이도 쓸 수 있나요?',
          a: [
            'Web을 컨테이너로 실행하므로 대시보드 서버에는 Docker가 필요합니다. 모니터링할 서버에는 Docker가 없어도 됩니다.',
            '웹 주소와 포트는 Web만 있어도 확인할 수 있고, 정기 작업은 하트비트로 확인합니다. Docker 밖에서 실행하는 앱은 로그·트레이스·메트릭을 OpenTelemetry로 Web에 직접 보내고, 서버의 CPU·메모리·디스크는 OpenTelemetry Collector가 수집해 보냅니다.',
          ],
          links: [
            { text: '업타임 모니터 추가하기', href: '/guide/uptime-monitors' },
            { text: 'OpenTelemetry로 직접 연결하기', href: '/guide/monitoring-setup#direct-otel' },
          ],
        },
        {
          q: 'docker.sock을 마운트해도 안전한가요?',
          a: [
            'Docker Collector는 Docker 소켓으로 컨테이너 목록과 상세 정보, 로그, 자원 사용량을 읽기만 합니다. 컨테이너를 만들거나 중지하거나 삭제하는 요청은 보내지 않습니다.',
            '다만 소켓에 접근하는 권한은 서버 관리자 권한과 같고, 설치 명령이 쓰는 <code>:ro</code> 마운트로는 이 권한이 줄지 않습니다. 접근을 제한하려면 Docker Collector 앞에 Docker socket proxy를 두세요. API 요청 자동 수집을 켜면 eBPF Observer가 <code>privileged</code> 권한과 호스트 PID 네임스페이스(<code>pid: host</code>)로 따로 실행되고 같은 소켓도 읽으니, 허용할 수 없는 호스트에서는 이 기능을 끄세요.',
          ],
          links: [
            { text: 'Docker Collector가 수집하는 데이터 보기', href: '/guide/introduction#docker-collector' },
            { text: 'Docker socket proxy 설정 (영문)', href: `${GH}/blob/main/agent/docs/docker-socket-proxy.md` },
          ],
        },
        {
          q: '어떤 CPU 아키텍처를 지원하나요?',
          a: [
            'Web과 Docker Collector 이미지는 amd64와 arm64를 모두 지원합니다. Docker Collector는 Linux Docker 호스트에 설치합니다. API 요청 자동 수집(eBPF Observer)에는 Linux 커널 5.8 이상(RHEL 계열은 RHEL 8 이상)과 BTF, 사용 가능한 메모리 400MB 이상이 필요합니다.',
          ],
          links: [{ text: 'eBPF Observer 조건 보기', href: '/guide/ebpf-observer#notes' }],
        },
        {
          q: '데이터는 얼마나 보관되고 어떻게 백업하나요?',
          a: [
            '기본 보존 기간은 로그 3일, 업타임 체크 기록·트레이스·호스트 메트릭 7일, API 요청 14일, 감사 로그 90일입니다. 보존 기간은 환경 설정에서 바꿀 수 있고, 캡처한 바디의 보존 기간만 환경 변수로 바꿉니다.',
            '데이터는 <code>/app/data</code> 볼륨의 SQLite 파일(<code>monitoring.db</code>)에 들어 있습니다. <code>backup</code> 명령을 실행하면 Web을 멈추지 않고 백업할 수 있습니다. 백업 파일에는 암호화 키가 들어가지 않으므로, 자동으로 만든 키(<code>.encryption_key</code>)는 따로 보관하세요.',
          ],
          links: [
            { text: '백업·복원 방법', href: '/guide/backup-restore' },
            { text: '보존 기간 환경 변수', href: '/reference/web#retention' },
          ],
        },
      ]
    : [
        {
          q: 'Can I use it without Docker?',
          a: [
            'The dashboard server needs Docker, because Web runs as a container. The servers you monitor do not need Docker.',
            'Web alone checks web addresses, ports, and hosts (by ping), and watches scheduled jobs with heartbeats. Apps outside Docker send logs, traces, and metrics to Web directly with OpenTelemetry, and an OpenTelemetry Collector sends a server’s CPU, memory, and disk.',
          ],
          links: [
            { text: 'Add an uptime monitor', href: '/guide/uptime-monitors' },
            { text: 'Connect OpenTelemetry directly', href: '/guide/monitoring-setup#direct-otel' },
          ],
        },
        {
          q: 'Is it safe to mount docker.sock?',
          a: [
            'The Docker Collector only reads the container list and details, logs, and resource usage through the Docker socket. It never sends requests that create, stop, or remove containers.',
            'Access to the socket is still equivalent to administrator access on the server, and the <code>:ro</code> mount in the install command does not reduce it. To restrict access, put a Docker socket proxy in front of the Docker Collector. Turning on automatic API collection runs the eBPF Observer separately with <code>privileged</code> access in the host PID namespace (<code>pid: host</code>), where it also reads the same socket, so leave it off on hosts that cannot allow that.',
          ],
          links: [
            { text: 'What the Docker Collector reads', href: '/guide/introduction#docker-collector' },
            { text: 'Set up a Docker socket proxy', href: `${GH}/blob/main/agent/docs/docker-socket-proxy.md` },
          ],
        },
        {
          q: 'Which CPU architectures are supported?',
          a: [
            'Web and Docker Collector images are published for both amd64 and arm64. The Docker Collector runs on Linux Docker hosts. Automatic API collection (eBPF Observer) needs Linux kernel 5.8 or later (RHEL 8 or later) with BTF and at least 400 MB of available memory.',
          ],
          links: [{ text: 'eBPF Observer requirements', href: '/guide/ebpf-observer#notes' }],
        },
        {
          q: 'How long is data kept, and how do I back it up?',
          a: [
            'By default, logs are kept for 3 days, uptime check results, traces, and host metrics for 7 days, API requests for 14 days, and the audit log for 90 days. You can change retention in the settings, except for captured bodies, which use an environment variable.',
            'Data lives in a SQLite file (<code>monitoring.db</code>) on the <code>/app/data</code> volume. The <code>backup</code> command backs it up without stopping Web. The backup file does not include the encryption key, so save the auto-generated key (<code>.encryption_key</code>) separately.',
          ],
          links: [
            { text: 'Back up and restore', href: '/guide/backup-restore' },
            { text: 'Retention environment variables', href: '/reference/web#retention' },
          ],
        },
      ],
)
</script>

<template>
  <section class="home-section home-faq" aria-labelledby="home-faq-heading">
    <div class="home-faq-inner">
      <div class="home-head">
        <h2 id="home-faq-heading" class="home-h2">{{ ko ? '자주 묻는 질문' : 'FAQ' }}</h2>
      </div>
      <div>
        <details v-for="item in items" :key="item.q" class="home-faq-item">
          <summary>{{ item.q }}</summary>
          <div class="home-faq-answer">
            <p v-for="(p, i) in item.a" :key="i" v-html="glue(p)" />
            <p class="home-faq-links">
              <a v-for="l in item.links" :key="l.href" :href="link(l.href)">{{ l.text }}</a>
            </p>
          </div>
        </details>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* 폭·좌우 여백·위 간격은 .home-section, 제목은 .home-h2 (custom.css) */
/* 기능 카드와 같은 3열·같은 간격이다: 질문 목록의 왼쪽 끝이 둘째 카드의 왼쪽 끝과 맞는다 */
@media (min-width: 960px) {
  .home-faq-inner {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    column-gap: var(--home-gap-md);
    align-items: start;
  }
  .home-faq-inner > .home-head {
    margin-bottom: 0;
  }
  .home-faq-inner > :last-child {
    grid-column: span 2;
  }
}
.home-faq-item {
  border-bottom: 1px solid var(--vp-c-divider);
}
.home-faq-item:first-of-type {
  border-top: 1px solid var(--vp-c-divider);
}
.home-faq-item summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 56px;
  padding: 12px 0;
  font-size: 1rem;
  line-height: 1.5;
  font-weight: 600;
  color: var(--vp-c-text-1);
  cursor: pointer;
  list-style: none;
}
.home-faq-item summary::-webkit-details-marker {
  display: none;
}
/* 펼침 표시: lucide chevron-down 16px(선 1.75)을 mask로 그려 글자색(hover 포함)을 그대로 받는다 */
.home-faq-item summary::after {
  content: '';
  flex: none;
  width: 16px;
  height: 16px;
  background-color: var(--vp-c-text-2);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") center / contain no-repeat;
  transition: transform 0.15s ease-out;
}
.home-faq-item[open] summary::after {
  transform: rotate(180deg);
}
@media (hover: hover) {
  .home-faq-item summary:hover {
    color: var(--vp-c-brand-1);
  }
  .home-faq-item summary:hover::after {
    background-color: currentColor;
  }
}
@media (forced-colors: active) {
  .home-faq-item summary::after {
    forced-color-adjust: none;
    background-color: CanvasText;
  }
}
.home-faq-item summary:focus-visible {
  border-radius: 4px;
}
.home-faq-answer {
  padding-bottom: 16px;
}
/* 넓은 화면에서도 한 줄이 한글 40자 안팎에서 꺾이게 한다 */
.home-faq-answer p {
  max-inline-size: 34em;
  margin: 0 0 8px;
  font-size: var(--home-text-body);
  line-height: var(--home-leading-body);
  color: var(--vp-c-text-2);
  text-wrap: pretty;
}
.home-faq-answer :deep(code) {
  padding: 0.15em 0.3em;
  border-radius: 4px;
  background-color: var(--vp-code-bg); /* 문서 본문의 인라인 코드와 같은 표면 */
  font-family: var(--vp-font-family-mono);
  font-size: 0.875em;
  color: var(--vp-code-color);
}
.home-faq-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
.home-faq-links a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: var(--home-text-ui);
  font-weight: 500;
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 2px;
}
@media (hover: hover) {
  .home-faq-links a:hover {
    color: var(--vp-c-brand-2);
  }
}
</style>
