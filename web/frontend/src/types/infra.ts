// Infra domain types — used across features/, hooks/, and utils/

export interface Resource {
  id: string;
  name: string;
  type: 'server' | 'database' | 'container';
  status: 'healthy' | 'warning' | 'critical' | 'error' | 'paused' | 'unknown';
  severity?: 'none' | 'warning' | 'critical';
  statusReason?: string;
  cluster: string;
  ip: string;
  connectionType?: 'local' | 'remote';
  isActive?: boolean;
  isRemote?: boolean;
  lastSeenAt?: string;
  lastCollectedAt?: string;
  incidentSince?: string;
  lastError?: string;
  cpuUsage?: number;
  memoryUsage?: number;
  diskUsage?: number;
  netTrend?: number[];
  createdAt?: string;
  updatedAt?: string;
}

export interface GaugeData {
  label: string;
  percentage: number;
  subtitle: string;
  /** 최근 추이(비율 지표만) — 카드에 스파크라인으로 그린다. 없으면 용량 막대. */
  spark?: number[];
  displayValue?: string;
  displayUnit?: string;
}

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  /** 선 모양(SVG strokeDasharray). 색만으로 가르지 않게 둘째 시리즈에 준다. 범례 견본도 같은 선이다. */
  dash?: string;
}

export interface ChartData {
  title: string;
  unit: string;
  yMax?: number;
  /** 제목 아래 보조 줄 — 용량(11.7 GB / 16.0 GB)·코어 수처럼 현재 값을 읽는 단서. */
  caption?: { text: string; warning?: boolean; code?: string }[];
  /** 이 데이터를 조회한 시간 창(epoch ms). 차트의 X축 도메인이다. */
  window?: [number, number];
  /** 서버가 측정값을 줄인 구간의 길이(ms). 수집 공백을 판단하는 데 쓴다. */
  step?: number;
  /** 이 데이터를 조회한 기간. */
  range?: string;
  /** 점 하나가 한 시간이나 하루인 긴 기간: 첫 시리즈가 평균이고, 이 key의 값이 그동안의 최대다. */
  maxKey?: string;
  /** 기간 전체의 평균과 최대(시리즈 key별). 점은 줄인 값이라 점에서 구한 최대는 실제보다 낮다. */
  summary?: Record<string, { avg: number; max: number } | undefined>;
  /** 지금 값(시리즈 key별). 점 하나가 한 시간이나 하루의 평균인 긴 기간에서는 선에 붙이지 않고 따로 둔다. */
  now?: Record<string, number | undefined>;
  /** 행마다 `t`(epoch ms) + 시리즈 key별 값. 재지 못한 값은 undefined이고 선이 끊긴다. */
  data: ({ t: number } & Record<string, number | undefined>)[];
  series: ChartSeries[];
  /** 컨테이너 하나의 값. 서버 사용률의 `확인 필요 70%` 판정과 최댓값 표시를 하지 않고, 정해 둔 한도와 다시 뜬 시각을 긋는다. */
  container?: { format: (value: number) => string; limit?: { value: number; label: string }; marks: { t: number; label: string }[] };
}

export interface Process {
  id: string;
  name: string;
  icon: string;
  pid: string;
  cpu: string;
  cpuHighlight: boolean;
  memory: string;
  status: 'RUNNING' | 'IDLE' | 'STOPPED';
}
