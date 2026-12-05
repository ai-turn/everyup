// tokens.css의 모든 테마가 DESIGN.md §1.3·§1.4의 대비 규칙을 지키는지 검사한다. `pnpm lint`가 돌린다.
// 테마 목록이 tokens.css · contexts/themes.ts · public/theme-init.js · index.css(@variant dark)에서 같은지도 본다.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

const themes = {};
for (const [, name, body] of read('src/tokens.css').matchAll(/\[data-theme='([\w-]+)'\]\s*\{([^}]*)\}/g)) {
  themes[name] = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
  themes[name]['color-scheme'] = /color-scheme:\s*(\w+)/.exec(body)?.[1];
}

const rgb = (hex) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`hex가 아니다: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
};
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => rgb(hex).map(linear).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// OKLab 거리 — 상태 채움끼리, 그리고 강조색과 구분되는지.
const oklab = (hex) => {
  const [r, g, b] = rgb(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const distance = (a, b) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

// index.css @theme의 color-mix 토큰(주 버튼 hover·누름 accent-hover·accent-active)을 테마마다 섞어 더한다.
// srgb 섞기는 감마 값을 그대로 선형 보간한다. 형식이 바뀌어 못 찾으면 아래 CHECKS가 undefined로 실패한다.
for (const [, token, a, pct, b] of read('src/index.css').matchAll(/--color-([\w-]+):\s*color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\);/g)) {
  const p = Number(pct) / 100;
  for (const t of Object.values(themes)) {
    t[token] = '#' + rgb(t[a]).map((c, i) => Math.round((c * p + rgb(t[b])[i] * (1 - p)) * 255).toString(16).padStart(2, '0')).join('');
  }
}

// 글자가 실제로 놓이는 면. bg-subtle은 사이드바, surface-hover는 hover된 행·선택 목록이다(입력 바탕은 2026-11-30부터 surface,
// placeholder는 text-faint). accent 글자는 hover 면에 쓰지 않는다.
const TEXT = ['text', 'text-muted', 'text-faint', 'crit-text', 'attn-text', 'ok-text'];
const PLAIN = ['bg', 'bg-subtle', 'surface', 'surface-hover'];
// 옅은 바탕 배지(bg-crit-bg text-crit-text 등, 사이드바 현재 위치 포함). 반투명 바탕을 놓이는 면 위에 합성해 잰다.
const TINTED = [['crit-text', 'crit-bg'], ['attn-text', 'attn-bg'], ['ok-text', 'ok-bg'], ['accent', 'accent-bg']];
// 상태 채움(StatusShape·업타임 띠·차트 상태색)은 글자 없이 혼자 상태를 말하는 그래픽이라 놓이는 면 위 3:1(WCAG 1.4.11).
// surface-hover는 재지 않는다: hover는 잠깐이고 그때도 모양(네모·세모·동그라미)이 남는다.
const FILLS = ['crit', 'attn', 'ok', 'wait', 'uptime-ok', 'uptime-fail'];
const CHECKS = [
  ...TEXT.flatMap((fg) => PLAIN.map((bg) => [fg, bg, 4.5])),
  ...['bg', 'bg-subtle', 'surface'].map((bg) => ['accent', bg, 4.5]),
  ...TINTED.flatMap(([fg, tint]) => ['bg', 'bg-subtle', 'surface'].map((bg) => [fg, `${tint}/${bg}`, 4.5])),
  // 틴트 위에 겹친 글자: 사이드바 현재 위치 줄(accent-bg) 안의 장애 수(crit-text), 명령 팔레트 선택 줄의 보조 글자.
  ['crit-text', 'accent-bg/bg-subtle', 4.5],
  ['text-faint', 'accent-bg/surface', 4.5],
  ...FILLS.flatMap((fg) => ['bg', 'bg-subtle', 'surface'].map((bg) => [fg, bg, 3])),
  // 업타임 띠의 빈 칸(데이터 없음)이 정상 칸과 갈려야 한다. 빈 칸끼리 이어진 구간은 바탕과 비슷해도 된다(없음이므로).
  ['uptime-ok', 'uptime-no-data', 3],
  ['uptime-fail', 'uptime-no-data', 3],
  // 강조 채움 위 글자: 주 버튼(Button primary)의 쉼·hover·누름
  ['accent-text', 'accent', 4.5],
  ['accent-text', 'accent-hover', 4.5],
  ['accent-text', 'accent-active', 4.5],
  ['bg', 'crit', 4.5], // 파괴 확정 버튼(bg-crit text-bg)
  // 입력 필드(index.css field). 바탕은 surface이고 필드는 bg·surface 위에 놓인다. hover 경계 control-border와
  // 포커스 경계 focus는 3:1(WCAG 1.4.11). 쉴 때 경계 border-strong은 일부러 재지 않는다: 3:1이 안 되는 옅은 경계를
  // 소유자가 받아들였다(2026-11-30, DESIGN.md §6 "필드 모양"). 포커스는 focus 경계 + ring 후광이 알린다.
  // control-border는 SegmentedControl 선택 칸의 안쪽 선이기도 하다. 선택 칸 채움(surface-hover)은 트랙과 1.1~1.3:1이라
  // 선택은 이 선이 알린다: 트랙이 놓이는 bg·bg-subtle(사이드바)·surface 위 3:1.
  ...['bg', 'bg-subtle', 'surface'].map((bg) => ['control-border', bg, 3]),
  ...['bg', 'surface'].map((bg) => ['focus', bg, 3]),
];
// ponytail: 0.1은 기존 네 테마 최솟값 아래로 잡은 경험값이다. 사람 눈 실험을 대신하지 않는다.
const MIN_DISTANCE = 0.1;
const DISTINCT = ['crit', 'attn', 'ok', 'accent'];

// 'crit-bg/surface' → crit-bg(rgba)를 surface 위에 합성한 hex. 'a/b/c'처럼 여러 겹이면 오른쪽(불투명한 면)부터 쌓는다.
const color = (t, name) => {
  const layers = name.split('/');
  let out = rgb(t[layers.pop()]).map((c) => c * 255);
  for (const tint of layers.reverse()) {
    const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(t[tint]);
    if (!m) throw new Error(`rgba가 아니다: ${tint} ${t[tint]}`);
    const a = Number(m[4]);
    out = out.map((c, i) => Number(m[i + 1]) * a + c * (1 - a));
  }
  return '#' + out.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
};

const errors = [];
for (const [name, t] of Object.entries(themes)) {
  // 라이트에 있는 토큰은 모든 테마에 있어야 한다. ring처럼 새 토큰을 한 테마에서 빠뜨리면 그 테마에서만 조용히 사라진다.
  const missing = Object.keys(themes.light).filter((k) => !(k in t));
  if (missing.length) errors.push(`${name}: 토큰 없음 ${missing.join(', ')}`);
  for (const [fg, bg, min] of CHECKS) {
    const ratio = contrast(color(t, fg), color(t, bg));
    if (ratio < min) errors.push(`${name}: ${fg} ${color(t, fg)} / ${bg} ${color(t, bg)} = ${ratio.toFixed(2)} < ${min}`);
  }
  DISTINCT.forEach((a, i) => DISTINCT.slice(i + 1).forEach((b) => {
    const d = distance(t[a], t[b]);
    if (d < MIN_DISTANCE) errors.push(`${name}: ${a} ${t[a]} / ${b} ${t[b]} OKLab 거리 ${d.toFixed(3)} < ${MIN_DISTANCE}`);
  }));
}

// 테마 목록 네 곳이 같은지. 하나를 빠뜨리면 그 테마는 저장돼도 첫 페인트에서 OS 테마로 돌아가거나 고를 수 없다.
const names = Object.keys(themes).sort().join(',');
const lists = {
  'contexts/themes.ts': [...read('src/contexts/themes.ts').matchAll(/value: '([\w-]+)'/g)].map((m) => m[1]),
  'public/theme-init.js': [...(/\[([^\]]*)\]\.indexOf\(theme\)/.exec(read('public/theme-init.js'))?.[1] ?? '').matchAll(/'([\w-]+)'/g)].map((m) => m[1]),
};
for (const [file, list] of Object.entries(lists)) {
  if ([...list].sort().join(',') !== names) errors.push(`${file}의 테마 목록 [${list}]이 tokens.css [${names}]와 다르다`);
}
// 형식이 바뀌어 못 찾으면 빈 목록이 되어 아래 비교가 실패로 알린다.
const darkVariant = /@variant dark \(:where\(([^)]*)\)/.exec(read('src/index.css'))?.[1] ?? '';
const darkList = [...darkVariant.matchAll(/data-theme='([\w-]+)'/g)].map((m) => m[1]).sort().join(',');
const darkThemes = Object.keys(themes).filter((n) => themes[n]['color-scheme'] === 'dark').sort().join(',');
if (darkList !== darkThemes) errors.push(`index.css @variant dark [${darkList}]가 color-scheme: dark 테마 [${darkThemes}]와 다르다`);

if (process.argv.includes('--report')) {
  for (const [name, t] of Object.entries(themes)) {
    console.log(`${name}: ${CHECKS.map(([fg, bg]) => `${fg}/${bg} ${contrast(color(t, fg), color(t, bg)).toFixed(2)}`).join(' · ')}`);
  }
}
if (errors.length) {
  console.error(`테마 대비 검사 실패 ${errors.length}건\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`테마 대비 검사 통과 (${Object.keys(themes).length}개 테마)`);
