// tokens.css의 모든 테마가 DESIGN.md §1.3·§1.4의 대비 규칙을 지키는지 검사한다. `pnpm lint`가 돌린다.
// 테마 목록이 tokens.css · contexts/themes.ts · public/theme-init.js · index.css(@variant dark)에서 같은지도 본다.
// 계산 함수는 export하고, 검사는 이 파일을 직접 실행할 때만 돈다(check-theme-contrast.test.mjs가 함수를 가져다 쓴다).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// prefers-contrast: more 블록은 맨 끝에 하나만 둔다(tokens.css). 닫는 괄호가 맨 앞 칸에 있는 줄까지가 블록이다.
const MORE = /@media \(prefers-contrast: more\) \{([\s\S]*?)\n\}/;
const blocks = (css) => {
  const out = {};
  for (const [, name, body] of css.matchAll(/\[data-theme='([\w-]+)'\]\s*\{([^}]*)\}/g)) {
    out[name] = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
    const scheme = /color-scheme:\s*(\w+)/.exec(body)?.[1];
    if (scheme) out[name]['color-scheme'] = scheme;
  }
  return out;
};
// { base: 테마별 토큰, more: 고대비 덮어쓰기를 얹은 테마별 토큰 }
export function parseThemes(css) {
  const base = blocks(css.replace(MORE, ''));
  const over = blocks(MORE.exec(css)?.[1] ?? '');
  const more = Object.fromEntries(Object.entries(base).map(([n, t]) => [n, { ...t, ...over[n] }]));
  return { base, more, over };
}

// 색은 0~255 실수 [r, g, b]로 다룬다. 반올림은 대비를 잴 때 한 번만, 불리한 쪽으로 한다(아래 ratio).
const hex = (v) => {
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`hex가 아니다: ${v}`);
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
};
const linear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (c) => c.map(linear).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratioOf = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
export const contrast = (a, b) => ratioOf(hex(a), hex(b));

// index.css @theme의 color-mix 토큰(주 버튼 accent-hover·accent-active, 파괴 버튼 crit-hover·crit-active)을 테마마다 섞어 더한다.
// srgb 섞기는 감마 값을 그대로 선형 보간한다. 형식이 바뀌어 못 찾으면 아래 CHECKS가 토큰 없음으로 실패한다.
export function addMixes(themes, indexCss) {
  for (const [, token, a, pct, b] of indexCss.matchAll(/--color-([\w-]+):\s*color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\);/g)) {
    const p = Number(pct) / 100;
    for (const t of Object.values(themes)) t[token] = hex(t[a]).map((c, i) => c * p + hex(t[b])[i] * (1 - p));
  }
}

// 면의 네 단(tokens.css 끝의 :where 두 묶음, DESIGN.md §1.8)을 테마마다 계산해 더한다. 밝은 묶음은 :root를 포함하고 어두운 묶음은
// [data-theme='dark']를 포함한다. 테마는 color-scheme으로 묶음을 고른다. 값 꼴은 var(--x), transparent,
// color-mix(in oklab, var(--a), var(--b) N%), color-mix(in oklab, var(--a) N%, transparent) 넷이다. 그림자(*-drop)는 재지 않는다.
// 형식이 바뀌어 못 읽으면 토큰이 빠져 아래 CHECKS가 토큰 없음으로 실패한다.
const toOklab = (c) => oklab(c);
const fromOklab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const delin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map((v) => Math.min(255, Math.max(0, delin(v) * 255)));
};
export function addSurfaces(themes, tokensCss) {
  const groups = [...tokensCss.matchAll(/:where\(([^)]*)\)\s*\{([^}]*)\}/g)]
    .filter(([, , body]) => /--card:/.test(body))
    .map(([, sel, body]) => ({ dark: /data-theme='dark'/.test(sel), decls: [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]) }));
  const byScheme = { dark: groups.find((x) => x.dark), light: groups.find((x) => !x.dark) };
  for (const t of Object.values(themes)) {
    const g = byScheme[t['color-scheme'] === 'dark' ? 'dark' : 'light'];
    if (!g) continue;
    const get = (k) => (Array.isArray(t[k]) ? t[k] : hex(t[k]));
    for (const [k, v] of g.decls) {
      let m;
      if (k.endsWith('-drop')) continue;
      if (v === 'transparent') t[k] = 'rgba(0, 0, 0, 0)';
      else if ((m = /^var\(--([\w-]+)\)$/.exec(v))) t[k] = t[m[1]];
      else if ((m = /^color-mix\(in oklab, var\(--([\w-]+)\), var\(--([\w-]+)\) (\d+)%\)$/.exec(v))) {
        const p = Number(m[3]) / 100;
        const [a, b] = [toOklab(get(m[1])), toOklab(get(m[2]))];
        t[k] = fromOklab(a.map((x, i) => x * (1 - p) + b[i] * p));
      } else if ((m = /^color-mix\(in oklab, var\(--([\w-]+)\) (\d+)%, transparent\)$/.exec(v))) {
        t[k] = `rgba(${get(m[1]).map(Math.round).join(', ')}, ${Number(m[2]) / 100})`;
      }
    }
  }
}

// 'crit-bg/surface' → crit-bg(rgba)를 surface 위에 합성한 색. 'a/b/c'처럼 여러 겹이면 오른쪽(불투명한 면)부터 쌓는다.
// 'attn@0.15'는 Tailwind의 bg-attn/15처럼 불투명 토큰에 알파를 준 겹이다.
// 알파는 브라우저처럼 8비트로 양자화한다: 0.1은 실제로 26/255(0.102)다. 실수 그대로 섞으면 4.49가 4.50으로 통과했다.
export function color(t, name) {
  const layers = name.split('/');
  const resolve = (k) => {
    if (!(k in t)) throw new Error(`토큰 없음: ${k}`);
    return Array.isArray(t[k]) ? t[k] : hex(t[k]);
  };
  let out = resolve(layers.pop());
  for (const layer of layers.reverse()) {
    const [k, alpha] = layer.split('@');
    let rgb, a;
    // 불투명한 겹(밝은 테마의 hover-fill = surface-hover처럼 hex·계산된 색)은 아래를 덮는다.
    if (!alpha && (Array.isArray(t[k]) || /^#/.test(t[k] ?? ''))) {
      out = resolve(k);
      continue;
    }
    if (alpha) [rgb, a] = [resolve(k), Number(alpha)];
    else {
      const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(t[k]);
      if (!m) throw new Error(`rgba가 아니다: ${k} ${t[k]}`);
      [rgb, a] = [m.slice(1, 4).map(Number), Number(m[4])];
    }
    a = Math.round(a * 255) / 255;
    out = out.map((c, i) => rgb[i] * a + c * (1 - a));
  }
  return out;
}
const toHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

// 대비는 내림으로 판정한다. 합성·섞기로 생긴 소수 채널을 화면은 8비트로 반올림하는데, 어느 쪽으로 떨어질지는
// 브라우저마다 다르므로 각 색을 내림·올림 두 경우로 두고 그중 가장 낮은 대비를 쓴다. hex 토큰끼리는 계산이 같다.
export function ratio(a, b) {
  const both = (c) => [c.map(Math.floor), c.map(Math.ceil)];
  return Math.min(...both(a).flatMap((x) => both(b).map((y) => ratioOf(x, y))));
}

// OKLab: 상태 채움끼리·강조색과 구분되는 거리, 글자 위계의 명도 차이.
const oklab = (c) => {
  const [r, g, b] = c.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const distance = (a, b) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));
const lightness = (c) => oklab(c)[0];

// 글자가 실제로 놓이는 면. bg-subtle은 사이드바, surface-hover는 hover된 행·선택 목록이면서 늘 깔린 바탕이기도 하다
// (설정 가이드 카드·범례 칩·성공률 막대 트랙·업타임 점검 칸). 입력 바탕은 surface, placeholder는 text-faint다.
const SURFACES = ['bg', 'bg-subtle', 'surface', 'surface-hover'];
// 새 면(DESIGN.md §1.8): 카드(위쪽 끝색 포함), 올라온 면(SELECTED_CELL·보조 버튼·사이드바 현재 위치), 떠 있는 면(메뉴·툴팁·대화 상자),
// 카드·사이드바 위 hover(hover-fill은 반투명이라 카드 위에 합성한다). 글자는 이 면들 위에서도 4.5:1, 그래픽은 3:1이다.
const PLANES = ['card', 'card-top', 'raised', 'raised-top', 'float', 'hover-fill/card'];
const TEXT = ['text', 'text-muted', 'text-faint', 'crit-text', 'attn-text', 'ok-text'];
// 옅은 바탕 배지(bg-crit-bg text-crit-text 등). 반투명 바탕을 놓이는 면 위에 합성해 잰다. hover 행 안의 배지가 있어 surface-hover도 잰다.
const TINTED = [['crit-text', 'crit-bg'], ['attn-text', 'attn-bg'], ['ok-text', 'ok-bg']];
// accent 글자는 링크와 옅은 강조 배지(accent-bg 위)다. hover 면에는 쓰지 않는다: 승인된 강조색(DESIGN §1.4)을 hover 틴트 위
// 4.5:1까지 어둡게 하지 않으려는 것이라, hover 행 안에 강조 배지를 두지 않는다(span 종류 배지는 색 없는 글자).
const ACCENT_ON = ['bg', 'bg-subtle', 'surface'];
// 상태 채움(StatusShape·업타임 띠·차트 상태색·성공률 막대)은 글자 없이 혼자 상태를 말하는 그래픽이라 놓이는 면 위 3:1(WCAG 1.4.11).
// fill-neutral은 상태를 말하지 않는 채움(기준 안의 사용률 막대)이지만 같은 그래픽이라 같은 3:1이다.
const FILLS = ['crit', 'attn', 'ok', 'wait', 'uptime-ok', 'uptime-fail', 'fill-neutral'];
// 차트 시리즈 선·막대는 카드(surface)와 페이지(bg) 위에, 범례 점은 범례 칩(surface-hover) 위에 놓인다.
const CHARTS = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'];
export const CHECKS = [
  ...TEXT.flatMap((fg) => SURFACES.map((bg) => [fg, bg, 4.5])),
  ...[...TEXT, 'accent'].flatMap((fg) => PLANES.map((bg) => [fg, bg, 4.5])),
  // 카드 위의 그래픽(상태 모양·차트 선·사용률 막대)과 선택의 3:1 선(SELECTED_CELL은 올라온 면).
  // 트랙(sunken) 안의 선택 칸은 고대비 설정에서만 이 선을 쓴다(아래 MORE_CHECKS).
  ...[...FILLS, 'chart-1'].map((fg) => [fg, 'card', 3]),
  ...['card', 'raised'].map((bg) => ['control-border', bg, 3]),
  // 사이드바(bg-subtle) 줄의 hover 바탕과 그 위의 글자·상태 모양.
  ...['text', 'text-muted', 'text-faint'].map((fg) => [fg, 'hover-fill/bg-subtle', 4.5]),
  ...['crit', 'attn', 'ok', 'wait'].map((fg) => [fg, 'hover-fill/bg-subtle', 3]),
  ...TINTED.flatMap(([fg, tint]) => SURFACES.map((bg) => [fg, `${tint}/${bg}`, 4.5])),
  ...ACCENT_ON.flatMap((bg) => [['accent', bg, 4.5], ['accent', `accent-bg/${bg}`, 4.5]]),
  // 강조 틴트 위 글자: 명령 팔레트 선택 줄의 글자, 설정 가이드 카드의 대기 단계 번호.
  ...['text', 'text-muted', 'text-faint'].map((fg) => [fg, 'accent-bg/surface', 4.5]),
  ['text', 'accent-bg/surface-hover', 4.5],
  // Tailwind 알파 바탕 위 글자: 파괴 보조 버튼 누름(bg-crit/15), 설정 가이드 카드(surface-hover) 안의 단계 배지·문단.
  ...['bg', 'surface'].map((bg) => ['crit-text', `crit@0.15/${bg}`, 4.5]),
  ['text-muted', 'wait@0.1/surface-hover', 4.5],
  ['attn-text', 'attn@0.15/surface-hover', 4.5],
  ['attn-text', 'attn@0.05/surface-hover', 4.5],
  // 차트의 장애 띠(incident-band, 카드 위) 안에 다는 이름표 `장애 22:18~`(ChartAnnotations). 띠 자체는 바탕에서 보여야 한다(1.15:1).
  ['crit-text', 'incident-band/surface', 4.5],
  ['incident-band/surface', 'surface', 1.15],
  ...FILLS.flatMap((fg) => SURFACES.map((bg) => [fg, bg, 3])),
  ...CHARTS.flatMap((fg) => SURFACES.map((bg) => [fg, bg, 3])),
  // 업타임 띠의 빈 칸(데이터 없음)이 정상·일부 실패·실패 칸과 갈려야 한다. 빈 칸끼리 이어진 구간은 바탕과 비슷해도 된다(없음이므로).
  ...['uptime-ok', 'uptime-fail', 'attn'].map((fg) => [fg, 'uptime-no-data', 3]),
  // 점검 칸(index.css bg-maintenance)의 빗금은 wait 색이고 surface-hover 위에 그린다.
  ['wait', 'surface-hover', 3],
  // 강조 채움 위 글자: 주 버튼(Button primary)의 쉼·hover·누름
  ...['accent', 'accent-hover', 'accent-active'].map((bg) => ['accent-text', bg, 4.5]),
  // 파괴 확정 버튼(bg-crit text-bg)의 쉼·hover·누름. hover·누름은 불투명 crit-hover·crit-active다(반투명이면 바탕이 비쳐 대비가 떨어진다).
  ...['crit', 'crit-hover', 'crit-active'].map((bg) => ['bg', bg, 4.5]),
  // 입력 필드(index.css field). 바탕은 surface이고 필드는 bg·surface 위에 놓인다. hover 경계 control-border와
  // 포커스 경계 focus는 3:1(WCAG 1.4.11). 쉴 때 경계 border-strong은 일부러 재지 않는다: 3:1이 안 되는 옅은 경계를
  // 소유자가 받아들였다(2026-11-30, DESIGN.md §6 "필드 모양"). 고대비 설정에서는 3:1로 올린다(아래 MORE_CHECKS).
  // control-border는 고른 칩·쪽 번호·눌린 버튼(SELECTED_CELL)의 선이기도 하다. 그것들이 놓이는 bg·bg-subtle·surface 위 3:1.
  ...['bg', 'bg-subtle', 'surface'].map((bg) => ['control-border', bg, 3]),
  ...['bg', 'surface'].map((bg) => ['focus', bg, 3]),
];
// 로그 레벨 info(chart-1)와 성공 요청 2xx(fill-neutral)의 옅은 채움(levelMarks.tsx 'tint', TINT_ALPHA). 바탕과의 3:1 경계는 원색 윗변 1px이
// 맡는다(위 CHARTS의 chart-1). 옅은 몸통은 바탕에서 보이되(MIN_TINT) 오류의 진한 채움과 명도로 갈려야 한다(MIN_TINT_VS_FILL).
// ponytail: 두 하한은 0.35 알파에서 여덟 테마 최솟값(1.46, 2.33) 아래로 잡은 경험값이다.
const MIN_TINT = 1.4;
const MIN_TINT_VS_FILL = 2;
export const tintChecks = (alpha) => ['chart-1', 'fill-neutral'].flatMap((fg) => [
  ...SURFACES.map((bg) => [`${fg}@${alpha}/${bg}`, bg, MIN_TINT]),
  ['crit', `${fg}@${alpha}/surface`, MIN_TINT_VS_FILL],
]);
// 평소 테마에서만 재는 쌍. 중립 사용률 막대(fill-neutral)는 트랙(border-strong) 위에 놓인다. 고대비에서는 트랙이 control-border로
// 진해져 어떤 중간색도 트랙과 3:1이 되지 않는다(Latte는 text도 2.3:1). 그때는 트랙과 막대가 각각 바탕 위 3:1이라 둘 다 보인다.
export const BASE_ONLY_CHECKS = [['fill-neutral', 'border-strong', 3]];
// prefers-contrast: more(tokens.css 끝 블록). 보조 글자는 AAA 7:1, 경계는 입력란 쉴 때 경계(border-strong)까지 3:1.
export const MORE_CHECKS = [
  ...['text-muted', 'text-faint'].flatMap((fg) => SURFACES.map((bg) => [fg, bg, 7])),
  ...['border', 'border-strong'].flatMap((fg) => ['bg', 'surface'].map((bg) => [fg, bg, 3])),
  // 트랙 안 선택 칸의 선(index.css selection-track). 평소에는 옅은 edge라 재지 않는다: 면과 글자색이 선택을 말한다.
  ['control-border', 'sunken', 3],
];
// ponytail: 0.1은 기존 네 테마 최솟값 아래로 잡은 경험값이다. 사람 눈 실험을 대신하지 않는다.
const MIN_DISTANCE = 0.1;
const DISTINCT = ['crit', 'attn', 'ok', 'accent'];
// 글자 세 단(text > text-muted > text-faint)이 명도로 갈려야 한다. Latte·Solarized에서 muted와 faint가 0.01 차이라 한 단으로 읽혔다.
// ponytail: 0.03은 라이트·다크의 간격(0.08~0.1)보다 한참 낮은 하한이다.
const MIN_TIER_STEP = 0.03;
// hover 바탕은 사이드바(bg-subtle)와 행 경계(border)에서도 보여야 한다. 같으면 사이드바 hover가 안 보이고 hover한 행의 경계가 사라진다.
const MIN_HOVER_STEP = 1.04;

export function check(themes, checks) {
  const errors = [];
  for (const [name, t] of Object.entries(themes)) {
    for (const [fg, bg, min] of checks) {
      try {
        const r = ratio(color(t, fg), color(t, bg));
        if (r < min) errors.push(`${name}: ${fg} ${toHex(color(t, fg))} / ${bg} ${toHex(color(t, bg))} = ${r.toFixed(3)} < ${min}`);
      } catch (e) {
        errors.push(`${name}: ${fg} / ${bg} — ${e.message}`);
      }
    }
  }
  return errors;
}

function main() {
  const tokensCss = read('src/tokens.css');
  const indexCss = read('src/index.css');
  const { base, more, over } = parseThemes(tokensCss);
  addMixes(base, indexCss);
  addMixes(more, indexCss);
  addSurfaces(base, tokensCss);
  addSurfaces(more, tokensCss);
  // 형식이 바뀌어 못 찾으면 NaN 알파가 되어 검사가 실패로 알린다.
  const tint = tintChecks(Number(/export const TINT_ALPHA = ([\d.]+);/.exec(read('src/components/charts/levelMarks.tsx'))?.[1]));
  const errors = [...check(base, [...CHECKS, ...tint, ...BASE_ONLY_CHECKS]), ...check(more, [...CHECKS, ...tint, ...MORE_CHECKS]).map((e) => `고대비 ${e}`)];
  for (const [name, t] of Object.entries(base)) {
    // 라이트에 있는 토큰은 모든 테마에 있어야 한다. ring처럼 새 토큰을 한 테마에서 빠뜨리면 그 테마에서만 조용히 사라진다.
    const missing = Object.keys(base.light).filter((k) => !(k in t));
    if (missing.length) errors.push(`${name}: 토큰 없음 ${missing.join(', ')}`);
    if (!over[name]) errors.push(`${name}: prefers-contrast: more 블록이 없다`);
    const c = (k) => color(t, k);
    DISTINCT.forEach((a, i) => DISTINCT.slice(i + 1).forEach((b) => {
      const d = distance(c(a), c(b));
      if (d < MIN_DISTANCE) errors.push(`${name}: ${a} ${t[a]} / ${b} ${t[b]} OKLab 거리 ${d.toFixed(3)} < ${MIN_DISTANCE}`);
    }));
    for (const [a, b] of [['text', 'text-muted'], ['text-muted', 'text-faint']]) {
      const step = Math.abs(lightness(c(a)) - lightness(c(b)));
      if (step < MIN_TIER_STEP) errors.push(`${name}: ${a} ${t[a]} / ${b} ${t[b]} OKLab 명도 차 ${step.toFixed(3)} < ${MIN_TIER_STEP}`);
    }
    for (const b of ['bg-subtle', 'border']) {
      const r = ratio(c('surface-hover'), c(b));
      if (r < MIN_HOVER_STEP) errors.push(`${name}: surface-hover ${t['surface-hover']} / ${b} ${t[b]} = ${r.toFixed(3)} < ${MIN_HOVER_STEP}`);
    }
  }

  // 테마 목록 네 곳이 같은지. 하나를 빠뜨리면 그 테마는 저장돼도 첫 페인트에서 OS 테마로 돌아가거나 고를 수 없다.
  const names = Object.keys(base).sort().join(',');
  const lists = {
    'contexts/themes.ts': [...read('src/contexts/themes.ts').matchAll(/value: '([\w-]+)'/g)].map((m) => m[1]),
    'public/theme-init.js': [...(/\[([^\]]*)\]\.indexOf\(theme\)/.exec(read('public/theme-init.js'))?.[1] ?? '').matchAll(/'([\w-]+)'/g)].map((m) => m[1]),
  };
  for (const [file, list] of Object.entries(lists)) {
    if ([...list].sort().join(',') !== names) errors.push(`${file}의 테마 목록 [${list}]이 tokens.css [${names}]와 다르다`);
  }
  // 형식이 바뀌어 못 찾으면 빈 목록이 되어 아래 비교가 실패로 알린다.
  const darkVariant = /@variant dark \(:where\(([^)]*)\)/.exec(indexCss)?.[1] ?? '';
  const darkList = [...darkVariant.matchAll(/data-theme='([\w-]+)'/g)].map((m) => m[1]).sort().join(',');
  const darkThemes = Object.keys(base).filter((n) => base[n]['color-scheme'] === 'dark').sort().join(',');
  if (darkList !== darkThemes) errors.push(`index.css @variant dark [${darkList}]가 color-scheme: dark 테마 [${darkThemes}]와 다르다`);

  if (process.argv.includes('--report')) {
    for (const [name, t] of Object.entries(base)) {
      console.log(`${name}: ${CHECKS.map(([fg, bg]) => `${fg}/${bg} ${ratio(color(t, fg), color(t, bg)).toFixed(2)}`).join(' · ')}`);
    }
  }
  if (errors.length) {
    console.error(`테마 대비 검사 실패 ${errors.length}건\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`테마 대비 검사 통과 (${Object.keys(base).length}개 테마, 고대비 포함)`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
