# 준비: docs에서 pnpm install을 마친 뒤 `pip install fonttools` (글꼴은 docs/node_modules의 pretendard에서 읽는다)
# 실행: python docs/scripts/home-figure.py  → docs 첫 화면 그림 1장과 README 그림 4장을 다시 만든다 (CI에서는 돌리지 않는다)
"""첫 화면과 README의 "서버 → Collector → EveryUp" 그림을 만든다.

EveryUp 화면이 바뀌면 screen()을 고치고 다시 실행한다.
- docs/.vitepress/theme/home-figure.svg: 가로 그림. HomeFigure.vue가 첫 화면의 HTML에 넣는다. 글자는 사이트의 Pretendard로 그리고,
  이름표는 HomeFigure.vue의 HTML이 맡는다(링크와 언어가 걸려 있다). 이름표 자리는 여기서 CSS(.hf-l0 등)로 내보낸다.
- docs/public/images/home/figure-{ko,en}-{light,dark}.svg: 세로 그림. README와 좁은 화면에서 <img>로 쓴다.
  <img> 안에서는 글꼴을 불러올 수 없어 글자를 윤곽선으로 바꾼다.

평행 투영이라 층을 벌리는 움직임이 translate 하나로 끝난다. 움직이는 값은 transform과 opacity뿐이다.
"""
import math
import re
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

DOCS = Path(__file__).resolve().parents[1]
FONTS = {k: TTFont(DOCS / f'node_modules/pretendard/dist/public/static/Pretendard-{n}.otf') for k, n in (('m', 'Medium'), ('s', 'SemiBold'))}
GLYPHS = {k: v.getGlyphSet() for k, v in FONTS.items()}
CMAP = {k: v.getBestCmap() for k, v in FONTS.items()}
UPM = FONTS['m']['head'].unitsPerEm

# ── 색 ───────────────────────────────────────────────────────────────────────
# 값은 제품의 기본 라이트·다크 테마(web/frontend/src/tokens.css)에서 왔다.
# 재질(mat): 윗면, 밝은 옆면(왼쪽 앞), 어두운 옆면(오른쪽 앞), 모서리. p=판, c=틀, o=회색 부품, b=파랑, r=장애
SHADES = 10
THEMES = {
    'light': dict(
        bg='#ffffff', text='#18181b', muted='#4f4f58', faint='#6a6a74', accent='#1f5ce4', crit='#cf3a3a', critt='#bd2d2e',
        critl='#cf3a3a', dot='#ffffff', attn='#855900', ok='#1f8f5a', guide='#9c9ca6', shadow='#1c1c28', sh='.035',
        ink='#3c3c44', inkf='#6a6a74', line='#d4d4d8', slot='#c9c9d0', onr='#ffffff', face='#ffffff', card='#fafafa',
        mat=dict(p=('#fbfbfc', '#e3e3e7', '#c8c8cf', '#a9a9b3'), c=('#eeeef1', '#d6d6dc', '#b6b6bf', '#9a9aa5'),
                 o=('#c3c3cb', '#a2a2ad', '#80808c', '#8a8a95'), b=('#5f8df2', '#1f5ce4', '#173f9c', '#1f5ce4'),
                 r=('#cf3a3a', '#b93232', '#8a2222', '#9f2a2a'))),
    'dark': dict(
        bg='#0a0a0b', text='#ededef', muted='#a3a3ab', faint='#8b8b94', accent='#6b9dfb', crit='#ef6461', critt='#ef6461',
        critl='#ff7f7b', dot='#ffe3e2', attn='#d6a243', ok='#3fb57a', guide='#5a5a63', shadow='#000000', sh='.16',
        ink='#c9c9d0', inkf='#8f8f99', line='#3a3a41', slot='#0c0c0e', onr='#1d0707', face='#111114', card='#17171a',
        mat=dict(p=('#242428', '#1b1b1f', '#0f0f11', '#505059'), c=('#2e2e33', '#232327', '#131316', '#5c5c66'),
                 o=('#7c7c87', '#55555e', '#37373e', '#9a9aa5'), b=('#6b9dfb', '#4875cf', '#2f5196', '#9dbffd'),
                 r=('#ef6461', '#c94a48', '#8c302f', '#f9a09d'))),
}
GITHUB_BG = {'light': '#ffffff', 'dark': '#0d1117'}


def mix(a, b, t):
    rgb = lambda c: [int(c[i:i + 2], 16) for i in (1, 3, 5)]
    return '#' + ''.join('%02x' % round(x + (y - x) * t) for x, y in zip(rgb(a), rgb(b)))


def variables(theme):
    out = {k: v for k, v in THEMES[theme].items() if k != 'mat'}
    for m, (top, light, dark, edge) in THEMES[theme]['mat'].items():
        out |= {f'{m}t': top, f'{m}e': edge} | {f'{m}{i}': mix(dark, light, i / (SHADES - 1)) for i in range(SHADES)}
    return out


STYLE = {f'.{m}{i}': f'fill:var(--{m}{i});stroke:var(--{m}{i})' for m in 'pcobr' for i in range(SHADES)}
STYLE |= {f'.{m}t': f'fill:var(--{m}t)' for m in 'pcobr'} | {f'.{m}e': f'stroke:var(--{m}e)' for m in 'pcobr'}
STYLE |= {f'.{k}': f'fill:var(--{k})' for k in 'bg text muted faint accent crit critt attn ok ink inkf slot line onr dot face card'.split()}
STYLE |= {
    '.e': 'fill:none;stroke-width:1.1;stroke-linejoin:round', '.q': 'stroke-width:.6', '.ri': 'opacity:.28',
    '.sh': 'fill:var(--shadow);opacity:var(--sh)', '.ink2': 'fill:var(--ink);opacity:.62', '.inkf2': 'fill:var(--inkf);opacity:.6',
    '.gd': 'fill:none;stroke:var(--guide);stroke-width:1.3;stroke-dasharray:2 5', '.ld': 'fill:none;stroke:var(--guide);stroke-width:1.3',
    '.zn': 'fill:none;stroke:var(--guide);stroke-width:1.5;stroke-dasharray:7 6', '.ln': 'fill:none;stroke:var(--line)',
    '.cb': 'stroke:var(--line)', '.sl': 'stroke:var(--line);stroke-dasharray:5 5', '.sp': 'fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round',
    '.critl': 'fill:var(--critl)', '.ar': 'fill:none;stroke:var(--critl);stroke-width:3.5;stroke-linecap:round;stroke-linejoin:round',
    '.plate-o': 'fill:var(--bg);opacity:.82', '.plate-r': 'fill:var(--bg);opacity:.86', '.on-o': 'fill:var(--text)', '.on-r': 'fill:var(--crit)',
}


# ── 도형 ─────────────────────────────────────────────────────────────────────
def n(v, digits=1):
    return f'{v:.{digits}f}'.rstrip('0').rstrip('.').replace('-0.', '-.').lstrip('0') or '0' if abs(v) >= .05 else '0'


def path(points):
    return 'M' + 'L'.join(f'{n(x)} {n(y)}' for x, y in points)


def rect(x, y, w, d, r=0, seg=4):
    if r <= 0:
        return [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
    out = []
    for cx, cy, start in ((x + w - r, y + r, -90), (x + w - r, y + d - r, 0), (x + r, y + d - r, 90), (x + r, y + r, 180)):
        for i in range(seg + 1):
            t = math.radians(start + 90 * i / seg)
            out.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return out


def circle(cx, cy, r, count=36):
    return [(cx + r * math.cos(2 * math.pi * i / count), cy + r * math.sin(2 * math.pi * i / count)) for i in range(count)]


class Scene:
    """x 오른쪽, y 앞, z 위인 좌표를 방위 30°, 고도 27°의 평행 투영으로 그린다."""

    def __init__(self, k, ox, oy, outline, glyphs=None):
        a, e = math.radians(30), math.radians(27)
        self.azimuth = a
        self.X = (k * math.cos(a), k * math.sin(a) * math.sin(e))
        self.Y = (-k * math.sin(a), k * math.cos(a) * math.sin(e))
        self.Z = (0, -k * math.cos(e))
        self.ox, self.oy = ox, oy
        self.outline = outline  # True면 글자를 윤곽선으로 그린다
        self.glyphs = {} if glyphs is None else glyphs
        self.out = []

    def at(self, x, y, z=0):
        return self.ox + x * self.X[0] + y * self.Y[0], self.oy + x * self.X[1] + y * self.Y[1] + z * self.Z[1]

    def add(self, markup):
        self.out.append(markup)

    def take(self):
        """지금까지 그린 것을 꺼낸다. 같은 클래스가 이어지면 path 하나로 합쳐 용량을 줄인다(겹칠수록 진해지는 그림자는 빼고)."""
        out = []
        for m in self.out:
            a = re.fullmatch(r'<path class="([^"]+)" d="([^"]+)"/>', m)
            b = re.fullmatch(r'<path class="([^"]+)" d="([^"]+)"/>', out[-1]) if out and a else None
            if b and a[1] == b[1] and a[1] != 'sh':
                out[-1] = f'<path class="{a[1]}" d="{b[2]}{a[2]}"/>'
            else:
                out.append(m)
        self.out = []
        return ''.join(out)

    def poly(self, points, cls, close='Z'):
        self.add(f'<path class="{cls}" d="{path([self.at(*p) for p in points])}{close}"/>')

    def flat(self, outline, z, cls):
        self.poly([(x, y, z) for x, y in outline], cls)

    def line(self, points, cls):
        self.poly(points, cls, '')

    def prism(self, outline, z, h, mat='p', edge=True):
        vx, vy = math.sin(self.azimuth), math.cos(self.azimuth)
        for (x1, y1), (x2, y2) in zip(outline, outline[1:] + outline[:1]):
            nx, ny = y2 - y1, x1 - x2
            size = math.hypot(nx, ny)
            if size < 1e-6 or (nx * vx + ny * vy) / size <= 1e-6:
                continue
            light = max(0, min(1, (ny / size * .94 - nx / size * .34 + .34) / 1.28))
            self.poly([(x1, y1, z), (x2, y2, z), (x2, y2, z + h), (x1, y1, z + h)], f'q {mat}{round(light * (SHADES - 1))}')
        self.flat(outline, z + h, f'{mat}t')
        if edge:
            self.flat(outline, z + h, f'e {mat}e')

    def shadow(self, outline, z, grow=10, steps=5):
        xs, ys = [p[0] for p in outline], [p[1] for p in outline]
        cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
        w, d = (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2
        for i in range(steps):
            g = grow * (i + 1) / steps
            self.flat([(cx + (x - cx) * (w + g) / w + g * .5, cy + (y - cy) * (d + g) / d + g * .35) for x, y in outline], z, 'sh')

    def text(self, t, pos, size, weight='m', cls='text', u=(1, 0), v=(0, 1), anchor='start', spacing=0):
        """u, v는 글자의 가로축과 세로축이 화면에서 향하는 벡터. 글자 폭을 돌려준다."""
        advance = [GLYPHS[weight][CMAP[weight][ord(c)]].width + spacing * UPM for c in t]
        width, k = sum(advance) * size / UPM, size / UPM
        if not self.outline:
            m = ' '.join(f'{q:.4g}' for q in (*u, *v))
            a = '' if anchor == 'start' else f' text-anchor="{anchor}"'
            self.add(f'<text class="{cls} w{weight}" font-size="{size}"{a} transform="matrix({m} {n(pos[0])} {n(pos[1])})">{t}</text>')
            return width
        shift = {'start': 0, 'middle': -width / 2, 'end': -width}[anchor]
        x, uses = 0, ''
        for c, step in zip(t, advance):
            if c != ' ':
                key = f'{weight}{ord(c):x}'
                if key not in self.glyphs:
                    pen = SVGPathPen(GLYPHS[weight], ntos=lambda q: str(round(q)))
                    GLYPHS[weight][CMAP[weight][ord(c)]].draw(pen)
                    self.glyphs[key] = pen.getCommands()
                uses += f'<use href="#{key}" x="{round(x)}"/>'
            x += step
        m = ' '.join(f'{q:.5g}' for q in (u[0] * k, u[1] * k, -v[0] * k, -v[1] * k))
        self.add(f'<g class="{cls}" transform="matrix({m} {n(pos[0] + u[0] * shift)} {n(pos[1] + u[1] * shift)})">{uses}</g>')
        return width

    def text_top(self, t, x, y, z, size, weight='m', cls='ink', anchor='start'):
        return self.text(t, self.at(x, y, z), size, weight, cls, self.X, self.Y, anchor)

    def text_front(self, t, x, y, z, size, weight='m', cls='ink', anchor='start'):
        return self.text(t, self.at(x, y, z), size, weight, cls, self.X, (0, -self.Z[1]), anchor)


# ── 서버의 층 ────────────────────────────────────────────────────────────────
W, D, TH = 760, 430, 12  # 판의 폭, 깊이, 두께
CAUSE_X, CRATE_Y, CRATE_H = 578, 330, 60  # 원인 선이 지나는 x, 컨테이너 줄의 y와 높이
ROW_Y, ROW_H = 366, 42  # 오류 행의 가운데와 높이. Collector의 판도 이 줄에 선다
CHASSIS_H = 74
COS = math.cos(math.radians(27))


def plate(s):
    s.prism(rect(0, 0, W, D, 16), 0, TH)
    for x, y in ((20, 20), (W - 20, 20), (20, D - 20), (W - 20, D - 20)):
        s.flat(circle(x, y, 6, 16), TH, 'slot')


def chassis(s):
    h, t = CHASSIS_H, 10
    s.flat(rect(0, 0, W, D, 8), 0, 'p1')
    s.poly([(0, t, 0), (W, t, 0), (W, t, h), (0, t, h)], 'p4')
    s.poly([(t, 0, 0), (t, D, 0), (t, D, h), (t, 0, h)], 'p2')
    s.poly([(0, 0, h), (W, 0, h), (W, t, h), (t, t, h), (t, D, h), (0, D, h)], 'pt')
    s.flat(rect(t, t, W - 2 * t, D - 2 * t), 6, 'p3')

    def memory(x, count):
        for i in range(count):
            s.prism(rect(x + i * 16, 222, 7, 120), 6, 50, 'c')
            s.prism(rect(x + i * 16, 226, 7, 112), 56, 5, 'o', edge=False)

    memory(56, 6)
    s.prism(rect(172, 222, 128, 120, 6), 6, 16, 'c')  # CPU 방열판
    for i in range(11):
        s.prism(rect(178 + i * 11, 228, 5, 108), 22, 42, 'o')
    memory(322, 6)
    memory(438, 4)
    for i in range(3):  # 디스크
        s.prism(rect(528 + i * 68, 222, 56, 126, 3), 6, 40, 'c')
        s.flat(rect(537 + i * 68, 236, 38, 64, 2), 46, 'o2')
    s.poly([(W, 0, 0), (W, D, 0), (W, D, h), (W, 0, h)], 'p0')
    s.poly([(W - t, 0, h), (W, 0, h), (W, D, h), (0, D, h), (0, D - t, h), (W - t, D - t, h)], 'pt')
    front = lambda x, z, w, e, cls: s.poly([(x, D, z), (x + w, D, z), (x + w, D, z + e), (x, D, z + e)], cls)
    front(0, 0, W, h, 'p8')
    for i in range(8):
        x = 26 + i * 78
        front(x, 12, 70, 50, 'slot')
        front(x + 3, 15, 64, 44, 'c9')
        for j in range(5):
            front(x + 12 + j * 8, 24, 3, 26, 'slot')
        front(x + 56, 24, 5, 5, 'accent')
    s.line([(0, D, h), (W, D, h), (W, 0, h)], 'e pe')
    front(672, 20, 62, 34, 'slot')
    front(682, 31, 12, 12, 'crit')


def query_rows(s):
    for i, (a, b) in enumerate([(330, 62), (290, 86), (318, 40), (250, 52)]):
        y = 226 + i * 50
        s.prism(rect(222, y, 500, 38, 4), TH, 5, 'c')
        s.flat(rect(240, y + 13, a, 12, 6, 3), TH + 5, 'ink2')
        s.flat(rect(704 - b, y + 13, b, 12, 6, 3), TH + 5, 'ink2')


def database(s):
    plate(s)
    drum = circle(118, 300, 74, 48)
    s.shadow(drum, TH)
    for i in range(3):
        s.prism(drum, TH + i * 24, 20, 'o')
    query_rows(s)


def crate(s, name, x, mat):
    w, d, y = 196, 100, CRATE_Y - 50
    top = TH + CRATE_H
    s.prism(rect(x, y, w, d, 3), TH, CRATE_H, mat)
    for i in range(1, 12):
        s.line([(x + i * w / 12, y + 4, top), (x + i * w / 12, y + d - 4, top)], f'e {mat}e ri')
    s.poly([(x + 7, y + d, TH + 5), (x + w - 7, y + d, TH + 5), (x + w - 7, y + d, TH + 35), (x + 7, y + d, TH + 35)], f'plate-{mat}')
    s.text_front(name, x + w / 2, y + d, TH + 13, 22, 's', f'on-{mat}', 'middle')


def containers(s):
    plate(s)
    for name, x, mat in (('postgres', 36, 'o'), ('shop/api', 258, 'o'), ('payment-worker', CAUSE_X - 98, 'r')):
        s.add('<g class="nm">' if mat == 'o' else '<g>')
        s.shadow(rect(x, CRATE_Y - 50, 196, 100, 4), TH, 14)
        crate(s, name, x, mat)
        s.add('</g>')


BARS = [24, 30, 26, 34, 31, 40, 36, 28, 33, 39, 43, 37, 30, 35, 41, 45, 40, 36, 44, 62, 38, 32, 36]
BAD_BAR, BAR_W, BAR_Y = 19, 20, 282


def bar_x(i):
    return CAUSE_X - BAR_W / 2 + (i - BAD_BAR) * 29.2


def bar(s, i):
    bad = i == BAD_BAR
    s.prism(rect(bar_x(i) - bad, BAR_Y, BAR_W + 2 * bad, 34), TH, BARS[i], 'r' if bad else 'b')


def requests(s):
    plate(s)
    s.add('<g class="nm">')
    for i in range(1, BAD_BAR):
        bar(s, i)
    s.add('</g>')
    bar(s, BAD_BAR)
    s.add('<g class="nm">')
    for i in range(BAD_BAR + 1, len(BARS)):
        bar(s, i)
    s.prism(rect(34, 334, 692, 24, 3), TH, 6, 'o')
    s.add('</g>')
    s.prism(rect(36, 370, 688, 28, 3), TH, 6, 'r')


def error_row(s, group='<g>'):
    s.prism(rect(26, ROW_Y - ROW_H / 2, W - 52, ROW_H, 3), TH, 6, 'r')
    s.add(group)
    s.text_top('error', 46, ROW_Y + 10, TH + 6, 27, 's', 'onr')
    s.text_top('Payment gateway timeout', 146, ROW_Y + 10, TH + 6, 27, 's', 'onr')
    s.add('</g>')


def logs(s):
    plate(s)
    s.add('<g class="nm">')
    for i, (a, b) in enumerate([(70, 300), (62, 430), (70, 372), (56, 250), (62, 404)]):
        s.flat(rect(48, 52 + i * 54, a, 15, 7, 3), TH, 'inkf2')
        s.flat(rect(148, 52 + i * 54, b, 15, 7, 3), TH, 'ink2')
    s.add('</g>')
    error_row(s)


def lid(s):
    s.prism(rect(0, 0, W, D, 8), -6, 22, 'c')
    for c in range(3):
        for r in range(7):
            for i in range(9):
                s.flat(rect(72 + c * 216 + i * 21, 128 + r * 24, 13, 11, 4, 1), 16, 'slot')
    for x in (30, W / 2, W - 30):
        for y in (30, D - 30):
            s.flat(circle(x, y, 7, 18), 16, 'o4')
            s.line([(x - 4, y, 16), (x + 4, y, 16)], 'e pe')


LAYERS = [chassis, database, containers, requests, logs, lid]  # 아래에서 위로
HOT = (2, 3, 4)  # 원인 장면에서 흐려지지 않는 층
ARRIVAL = [4, 1, 2, 3, 0]  # 층마다 화면에 도착하는 순서. 아래 구역(로그)부터 채워야 조각이 서로 겹쳐 지나가지 않는다
CHIP_W, CHIP_H = 52, 46  # Collector에 꽂히는 작은 조각


def solve(x_axis, y_axis, x_to, y_to):
    """x_axis를 x_to로, y_axis를 y_to로 보내는 2×2 행렬 (CSS matrix의 a b c d 순서)."""
    det = x_axis[0] * y_axis[1] - x_axis[1] * y_axis[0]
    a, b, c, d = y_axis[1] / det, -y_axis[0] / det, -x_axis[1] / det, x_axis[0] / det
    return x_to[0] * a + y_to[0] * c, x_to[1] * a + y_to[1] * c, x_to[0] * b + y_to[0] * d, x_to[1] * b + y_to[1] * d


def chips(s):
    """층에서 떠나 Collector에 꽂히는 조각: (원래 자리의 중심, 그림, 꽂혔을 때의 행렬)."""
    def draw(center, fn):
        origin = s.ox, s.oy
        s.ox = s.oy = 0
        x, y = s.at(*center)
        s.ox, s.oy = -x, -y
        fn()
        s.ox, s.oy = origin
        return s.take()

    def gauges():
        for i, v in enumerate((.476, .584, .412)):
            s.flat(rect(160, 236 + i * 40, 420, 24), 60, 'line')
            s.flat(rect(160, 236 + i * 40, 420 * v, 24), 60, 'accent')

    down = (0, -s.Z[1])
    flat = lambda a, b: solve(s.X, s.Y, (s.X[0] * a, s.X[1] * a), (0, down[1] * b))  # 누운 조각은 세운다
    small = lambda q: (q, 0, 0, q)
    return [(c, draw(c, fn), m) for c, fn, m in (
        ((370, 288, 60), gauges, flat(CHIP_W / 420, .36)),
        ((472, 320, TH), lambda: query_rows(s), flat(CHIP_W / 500, .22)),
        ((CAUSE_X, CRATE_Y, TH + 30), lambda: crate(s, 'payment-worker', CAUSE_X - 98, 'r'), small(CHIP_W / 212)),
        ((bar_x(BAD_BAR) + 10, BAR_Y + 17, TH + 28), lambda: [bar(s, i) for i in range(17, 22)], small(CHIP_W / 158)),
        ((W / 2, ROW_Y, TH), lambda: error_row(s, '<g class="otx">'), flat(CHIP_W / 708, .3)),
    )]


# ── EveryUp 화면 ─────────────────────────────────────────────────────────────
class Screen:
    """세워 둔 화면. u는 오른쪽, v는 아래."""

    def __init__(self, scene, w):
        self.s, self.w = scene, w

    def at(self, u, v):
        return self.s.at(u, 0, -v)

    def box(self, u, v, w, h, cls, r=0):
        self.s.poly([(a, 0, -b) for a, b in rect(u, v, w, h, r)], cls)

    def text(self, t, u, v, size, weight='m', cls='text', anchor='start'):
        return self.s.text_front(t, u, 0, -v, size, weight, cls, anchor)

    def line(self, points, cls):
        self.s.line([(a, 0, -b) for a, b in points], cls)

    def status(self, bad, u, v):
        if bad:
            self.box(u, v - 12, 13, 13, 'crit', 2)
        else:
            self.s.poly([(a, 0, -b) for a, b in circle(u + 6.5, v - 5.5, 6.5, 20)], 'ok')

    def frame(self, h):
        self.s.prism(rect(self.w * .3, -66, self.w * .4, 128, 10), -h - 12, 10, 'c')
        self.s.prism(rect(0, -16, self.w, 16), -h, h, 'c')
        self.box(8, 8, self.w - 16, h - 16, 'face', 6)
        return self.s.take()


def screen(ui, wide):
    """구역마다 (빈 뼈대, 내용, 가운데 좌표)와 화면 높이. 가로 그림은 화면이 좁아서 열과 줄 간격을 줄인다."""
    s, w, p = ui.s, ui.w, 30
    inner, out = w - 2 * p, {}
    row, head = (37, 33) if wide else (42, 36)
    gap = 13 if wide else 18

    def section(key, v, h, content, skeleton, center=None):
        skeleton(v)
        blank = s.take()
        content(v)
        out[key] = blank, s.take(), ui.at(center or w / 2, v + h / 2)

    # 맨 위 장애 줄
    banner_h = 84 if wide else 60
    v = 26

    def banner(v):
        ui.box(p, v, inner, banner_h, 'rt', 4)
        ui.box(p, v, inner, banner_h, 'e re', 4)
        ui.box(p + 20, v + 23, 13, 13, 'onr', 2)
        if wide:
            ui.text('payment-worker 응답 없음', p + 46, v + 37, 23, 's', 'onr')
            ui.text('payment gateway timeout', p + 46, v + 66, 21, 'm', 'onr')
        else:
            ui.text('shop/payment-worker 응답 없음, 12분째: payment gateway timeout', p + 46, v + 39, 24, 's', 'onr')

    section('banner', v, banner_h, banner, lambda v: ui.box(p, v, inner, banner_h, 'e sl', 4))
    v += banner_h + 14

    # 숫자 타일
    tile_w, tile_h = (inner - 42) / 4, 94 if wide else 104
    tiles = [('API 오류' if wide else 'API 오류 · 10분', '3', '건', [2, 2, 9, 2, 2, 8, 2, 2, 2, 10, 2, 3, 24]),
             ('CPU', '47.6', '%', [10, 11, 9, 12, 10, 13, 11, 12, 10, 12, 13, 14, 15]),
             ('메모리', '58.4', '%', [16, 16, 17, 16, 17, 17, 18, 17, 18, 18, 19, 19, 19]),
             ('디스크', '41.2', '%', [11] * 13)]

    def tile(i, v):
        x = p + i * (tile_w + 14)
        name, value, unit, trend = tiles[i]
        ui.box(x, v, tile_w, tile_h, 'card', 6)
        ui.box(x, v, tile_w, tile_h, 'e cb', 6)
        ui.text(name, x + 16, v + 31, 20, 'm', 'muted')
        a = ui.text(value, x + 16, v + tile_h - 22, 35, 's')
        ui.text(unit, x + 20 + a, v + tile_h - 22, 21, 'm', 'muted')
        if not wide:
            ui.line([(x + tile_w - 96 + j * 80 / 12, v + 84 - y) for j, y in enumerate(trend)], 'sp')

    blanks = lambda span: lambda v: [ui.box(p + i * (tile_w + 14), v, tile_w, tile_h, 'e sl', 6) for i in span]
    section('requests', v, tile_h, lambda v: tile(0, v), blanks([0]), p + tile_w / 2)
    section('resources', v, tile_h, lambda v: [tile(i, v) for i in (1, 2, 3)], blanks([1, 2, 3]), p + tile_w * 2.5 + 28)
    v += tile_h + gap + 3

    # 표
    c2, c3, c4, right = p + inner * (.5 if wide else .335), p + inner * .48, p + inner * .645, w - p - 6

    def rules(v, count):
        for i in range(count + 1):
            ui.line([(p, v + head + i * row), (w - p, v + head + i * row)], 'ln')

    def table(key, title, note, count, content):
        nonlocal v

        def full(v):
            ui.box(p - 8, v - 2, inner + 16, head + count * row + 4, 'face')  # 뒤의 빈 뼈대를 덮는다
            a = ui.text(title, p, v + 23, 23, 's')
            if note:
                ui.text(note, p + a + 12, v + 23, 20, 'm', 'muted')
            rules(v, count)
            content(lambda i: v + head + (i + 1) * row - 13)

        h = head + count * row
        section(key, v, h, full, lambda v: [ui.box(p, v + 6, 90, 16, 'line', 8), rules(v, count)])
        v += h + gap

    def container_rows(y):
        rows = [('shop/', 'payment-worker', 4, 'ghcr.io/shop/payment-worker:1.8.3'), ('', 'postgres', 0, 'postgres:16-alpine'), ('shop/', 'api', 0, 'ghcr.io/shop/api:2.4.1')]
        for i, (project, name, restarts, image) in enumerate(rows):
            a = ui.text(project, p + 6, y(i), 21, 'm', 'muted') if project else 0
            ui.text(name, p + 6 + a, y(i), 21, 's')
            ui.status(restarts, c2, y(i))
            ui.text('장애' if restarts else '정상', c2 + 22, y(i), 21)
            ui.text(f'재시작 {restarts}', right if wide else c3, y(i), 21, 'm', 'attn' if restarts else 'muted', 'end' if wide else 'start')
            if not wide:
                ui.text(image, c4, y(i), 19.5, 'm', 'faint')

    def database_row(y):
        ui.text('orders-db', p + 6, y(0), 21, 's')
        ui.status(False, c2, y(0))
        ui.text('정상', c2 + 22, y(0), 21)
        if wide:
            a = ui.text('1.5 ms', right, y(0), 21, anchor='end')
            ui.text('평균', right - a - 7, y(0), 21, 'm', 'muted', 'end')
        else:
            a = ui.text('초당 쿼리', c3, y(0), 21, 'm', 'muted')
            ui.text('501', c3 + a + 8, y(0), 21)
            a = ui.text('평균 응답 시간', c4, y(0), 21, 'm', 'muted')
            ui.text('1.5 ms', c4 + a + 8, y(0), 21)

    def log_row(y):
        ui.text('error', p + 6, y(0), 21, 's', 'critt')
        if wide:
            ui.text('Payment gateway timeout', p + 74, y(0), 21)
        else:
            ui.text('shop/payment-worker', p + 82, y(0), 21, 'm', 'muted')
            ui.text('Payment gateway timeout after 5000ms', c2, y(0), 21)

    table('containers', '컨테이너', '장애 1 · 실행 중 2', 3, container_rows)
    table('database', 'DB', '', 1, database_row)
    table('logs', '최근 오류 로그', '', 1, log_row)
    return out, v + 6


# ── 배치 ─────────────────────────────────────────────────────────────────────
LABELS = {
    'ko': [('CPU · 메모리 · 디스크', '47.6% · 58.4% · 41.2%', 'muted'), ('DB', '초당 쿼리 501 · 평균 응답 1.5 ms', 'muted'), ('컨테이너', 'payment-worker 장애 · 재시작 4회', 'critt'),
           ('API 요청 · 트레이스', 'POST /api/v1/payments 503', 'critt'), ('로그', 'Payment gateway timeout', 'critt'), ('서버', '장애', 'critt')],
    'en': [('CPU · memory · disk', '47.6% · 58.4% · 41.2%', 'muted'), ('Databases', '501 queries/s · 1.5 ms on average', 'muted'), ('Containers', 'payment-worker down · 4 restarts', 'critt'),
           ('API requests · traces', 'POST /api/v1/payments 503', 'critt'), ('Logs', 'Payment gateway timeout', 'critt'), ('Server', 'Down', 'critt')],
}
OUTBOUND = {'ko': ('나가는 연결만', '서버 포트를 열지 않아도 됩니다'), 'en': ('Outbound only', 'No server ports to open')}
EVERYUP = {'ko': ('EveryUp', '원인까지 한 화면에'), 'en': ('EveryUp', 'See why on one screen')}


def bar_line(a, b, cls, halo=True, line=True):
    """a에서 b로 자라나는 선. 바깥 g가 방향을, 안쪽 g가 scaleX를 맡는다(stroke-dashoffset은 매 프레임 다시 그려야 해서 쓰지 않는다)."""
    size, angle = math.dist(a, b), math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    shape = lambda c, h, pad: f'<path class="{c}" d="M{n(-pad)} {n(-h / 2)}H{n(size + pad)}V{n(h / 2)}H{n(-pad)}Z"/>'
    body = shape('inkf', 3, 0) if cls == 'trunk' else shape('bg', 9, 0) * halo + shape('critl', 3.5, 1.7) * line
    return f'<g transform="translate({n(a[0])} {n(a[1])}) rotate({n(angle, 2)})"><g class="{cls}">{body}</g></g>'


class Figure:
    """wide: 서버 오른쪽에 EveryUp이 나란히 선다(docs). 아니면 서버 아래에 선다(README)."""

    def __init__(self, wide, lang='ko'):
        self.wide, self.lang = wide, lang
        self.gap = 95 if wide else 114
        k = self.k = .59 if wide else .86
        self.open = [-i * self.gap for i in range(6)]
        s = self.s = Scene(k, 424, 5 * self.gap + 14, False) if wide else Scene(k, 384, 5 * self.gap + 34, True)
        level = lambda i: i * self.gap / (COS * k)
        self.labels_css = {}

        # Collector: 층의 가장자리와 나란히 서고, 층마다 꽂는 자리가 있다
        board_w, board_gap, face_y = 128, 58 if wide else 80, ROW_Y + 10
        reach = board_w + board_gap
        x0, x1 = (W + board_gap, W + reach) if wide else (-reach, -board_gap)
        self.lane = x1 - 30 if wide else x0 + 30
        slot_x = x0 + 14 + CHIP_W / 2 if wide else x1 - 14 - CHIP_W / 2
        slot_z = [level(i) + (22 if i else 34) for i in range(5)]
        top = level(4) + 74
        for i in range(5):
            a, b = (W, x0) if wide else (x1, 0)
            s.prism(rect(a, ROW_Y - 9, b - a, 18), level(i) + (3 if i else 34), 6, 'o')
        tabs = s.take()
        s.prism(rect(x0, ROW_Y - 10, board_w, 20), -14, top + 14, 'c')
        s.poly([(x0 + 8, face_y, -6), (x1 - 8, face_y, -6), (x1 - 8, face_y, top - 8), (x0 + 8, face_y, top - 8)], 'face')
        slot = lambda z, cls: s.poly([(a, face_y, b) for a, b in rect(slot_x - CHIP_W / 2 - 7, z - CHIP_H / 2, CHIP_W + 14, CHIP_H, 4)], cls)
        for z in slot_z:
            slot(z, 'e cb')
        self.board = tabs + s.take()
        slot(slot_z[4], 'face')
        slot(slot_z[4], 'e cb')
        self.log_slot = s.take()
        self.slots = [s.at(slot_x, face_y, z) for z in slot_z]

        # 층, 층 사이의 점선, 이름표
        self.layers, self.guides, self.leaders = [], [], []
        for fn in LAYERS:
            fn(s)
            self.layers.append(s.take())
        for i in range(5):
            d = ''
            for x, y in ((3, D - 3), (W - 3, 3)):
                a, b = s.at(x, y, TH if i else CHASSIS_H), s.at(x, y)
                d += f'M{n(a[0])} {n(a[1] + self.open[i] - 4)}V{n(b[1] + self.open[i + 1] + 3)}'
            self.guides.append(f'<path class="gd" d="{d}"/>')
        self.label_x = s.at(0, D)[0] - 36 if wide else s.at(W, 0)[0] + 50
        for i in range(6):
            z = {0: 24, 5: 5}.get(i, TH / 2)
            x, y = s.at(3, D - 3, z) if wide else s.at(W - 3, 3, z)
            if wide:
                s.add(f'<path class="ld" d="M{n(x - 9)} {n(y)}H{n(self.label_x + 12)}"/>')
                self.labels_css[f'l{i}'] = self.label_x, y + self.open[i]
            else:
                self.label((x, y), *LABELS[lang][i], square=i == 5)
            self.leaders.append(s.take())

        # 원인 선: 장애가 난 컨테이너 → 실패한 요청 → 오류 행
        self.cause = {}
        for i, y, z, hit in ((2, CRATE_Y, TH + CRATE_H, 398), (3, BAR_Y + 17, TH + BARS[BAD_BAR], ROW_Y + ROW_H / 2)):
            px, py = s.at(CAUSE_X, y, z)
            top_y = s.at((px - s.ox - hit * s.Y[0]) / s.X[0], hit, TH + 3)[1]
            start = px, py + self.open[i]
            self.cause[i] = bar_line(start, (px, top_y + self.open[i + 1] + 1), f'grow{i}') + f'<ellipse class="dot" cx="{n(px)}" cy="{n(start[1])}" rx="{n(6.5 * k)}" ry="{n(3.6 * k)}"/>'
        self.chips = chips(s)
        self.place_screen(reach)

    def label(self, at, title, value, cls, square=False):
        s, (x, y), left = self.s, at, self.label_x
        s.add(f'<path class="ld" d="M{n(x + 9)} {n(y)}H{n(left - 14)}"/>')
        s.text(title, (left, y + 10.8), 30, 's', spacing=-.012)
        if square:
            s.add(f'<path class="crit" d="M{n(left)} {n(y + 30.1)}h13v13h-13Z"/>')
            left += 21
        s.text(value, (left, y + 44.2), 23, 'm', cls)

    def place_screen(self, reach):
        s, wide = self.s, self.wide
        ui = Screen(Scene(1, 0, 0, s.outline, s.glyphs), 604)
        row_z = TH + 3
        up = self.open[4]
        out_x, out_y = s.at(self.lane, ROW_Y, row_z)
        corner = self.corner = out_x, out_y + up  # 오류 행 높이에서 빨간 선이 Collector의 세로줄과 만나는 점
        slope = s.X[1] / s.X[0]
        if wide:
            # 로그 층 높이에서 나가는 선이 장애 줄로 곧게 들어간다
            ui.s.ox = 1440 - 28 - ui.w * ui.s.X[0]
            ui.s.oy = corner[1] + (ui.s.ox - corner[0]) * slope + 64 * ui.s.Z[1]
            start, end = s.at(W - 28, ROW_Y, row_z), ui.at(30, 64)
            self.entry = ui.at(0, 64)
            self.red = [((start[0], start[1] + up), end)]
            self.trunk = s.at(self.lane, ROW_Y, 34), corner
            mid = (s.at(W + reach, ROW_Y)[0] + ui.s.ox) / 2
            mid_y = corner[1] + (mid - corner[0]) * slope
            tip = mid + 16, mid_y + 16 * slope
            self.arrow = f'M{n(tip[0] - 9)} {n(tip[1] - 11)}L{n(tip[0] + 2)} {n(tip[1] + .6)}L{n(tip[0] - 12)} {n(tip[1] + 6)}'
            self.zone = f'<path class="zn" d="M{n(mid)} {n(mid_y - 196)}V{n(mid_y - 16)}M{n(mid)} {n(mid_y + 24)}V{n(s.at(W + reach, ROW_Y, -60)[1] + 30)}"/>'
            bottom = s.at(W + reach - 128, ROW_Y + 10, -14)
            self.labels_css |= {'out': (mid + 16, mid_y - 186), 'col': (bottom[0], bottom[1] + 42), 'ev': (ui.s.ox + 4, ui.s.oy - 46)}
        else:
            m, z = 34, -26
            edge = rect(-reach - 30, -m, W + m + reach + 30, D + 2 * m, 18)
            s.add(f'<path class="zn" d="{path([s.at(x, y, z) for x, y in edge])}Z"/>')
            self.zone = s.take()
            left = s.at(-reach, ROW_Y)[0] - 22
            front = s.at(-reach - 30, D + m, z)
            ui.w = (s.at(W, 0)[0] - left) / ui.s.X[0]
            ui.s.ox, ui.s.oy = left, front[1] + (left - front[0]) * slope + 140
            lane_u = (out_x - left) / ui.s.X[0]
            start, self.entry = s.at(28, ROW_Y, row_z), ui.at(lane_u, 0)
            self.red = [((start[0], start[1] + up), corner), (corner, (out_x, ui.at(lane_u, 26)[1] + 1))]
            self.trunk = (out_x, self.entry[1]), corner
            tip = self.entry[1] - 46
            self.arrow = f'M{n(out_x - 9)} {n(tip)}L{n(out_x)} {n(tip + 10)}L{n(out_x + 9)} {n(tip)}'
            title, value = OUTBOUND[self.lang]
            s.text(title, (out_x + 30, self.entry[1] - 36), 30, 's', spacing=-.012)
            s.text(value, (out_x + 30, self.entry[1] - 3), 23, 'm', 'muted')
            self.out_label = s.take()
            x, y = s.at(-reach, ROW_Y + 10, 4 * self.gap / (COS * self.k) + 74)
            s.text('Collector', (x - 4, y - 16), 30, 's', spacing=-.012)
            self.board += s.take()
            self.label(ui.at(ui.w, 90), *EVERYUP[self.lang], 'muted')
            self.everyup_label = s.take()
        self.sections, h = screen(ui, wide)
        self.frame = ui.frame(h)
        bottom = ui.at(ui.w, h)[1] + 24
        self.view = (0, 0, 1440, math.ceil(bottom)) if wide else (0, 8, math.ceil(self.label_x + 390), math.ceil(bottom - 8))


# ── 움직임 ───────────────────────────────────────────────────────────────────
# 시각은 초. 조립 → 분해(.6) → 원인(2.7) → 수집(4.1) → EveryUp(6.1) → 끝(8.6). docs는 이것을 PLAY초로 줄여 한 번 재생한다
END, PLAY = 8.6, 6.6
SCENES = {'open': .6, 'cause': 2.7, 'collect': 4.1, 'everyup': 6.1}  # HomeFigure.vue의 SCENE_AT와 같은 값(× PLAY / END)
SECTIONS = ['resources', 'database', 'containers', 'requests', 'logs', 'banner']  # 층 순서, 마지막은 장애 줄
SWING, SETTLE = 'cubic-bezier(.3,0,.15,1)', 'cubic-bezier(.16,1,.3,1)'
HIDE, SHOW = 'opacity:0', 'opacity:1'
DIM_LAYER, DIM_PART = 'opacity:.16', 'opacity:.22'


def move(x, y, m=(1, 0, 0, 1)):
    return f'transform:translate({x:.1f}px,{y:.1f}px) matrix({",".join(f"{v:.4f}" for v in m)},0,0)'


class Motion:
    def __init__(self, fig):
        self.fig, gap = fig, fig.gap
        self.open = [f'transform:translateY({n(y)}px)' for y in fig.open]
        middle = -1.9 * gap
        self.shut = [f'transform:translateY({n(y)}px)' for y in [middle] + [middle - (CHASSIS_H + 6) * COS * fig.k] * 5]
        self.home = [move(*fig.s.at(*c)) for c, _, _ in fig.chips]

    def flight(self, i, steps=9):
        """조각이 층에서 Collector까지 가는 길. 누운 조각은 행렬만 보간하면 엉뚱한 쪽으로 돌아서, 각도를 나눠 실제로 일으킨다."""
        fig, s = self.fig, self.fig.s
        center, _, m = fig.chips[i]
        a, b = s.at(*center), (fig.slots[i][0], fig.slots[i][1] - fig.open[i])
        up = (0, -s.Z[1])
        to = lambda v: (m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1])
        sx, sy = to(s.X)[0] / s.X[0], to(s.Y)[1] / up[1]
        out = []
        for j in range(steps):
            t = j / (steps - 1)
            w = t * t * (3 - 2 * t)
            angle, fx, fy = w * math.pi / 2, 1 + (sx - 1) * w, 1 + (sy - 1) * w
            if i in (2, 3):  # 서 있는 조각은 줄기만 한다
                shape = (1 + (m[0] - 1) * w, 0, 0, 1 + (m[3] - 1) * w)
            else:
                shape = solve(s.X, s.Y, (s.X[0] * fx, s.X[1] * fx), tuple(fy * (math.cos(angle) * s.Y[q] + math.sin(angle) * up[q]) for q in (0, 1)))
            out.append((t, move(a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, shape)))
        return out

    def parcel(self, i):
        """Collector에서 EveryUp으로 나가는 작은 조각의 길: 칸 → 세로줄 → (가로 그림은 빨간 선을 따라) 화면."""
        fig = self.fig
        m = [v * .82 for v in fig.chips[i][2]]
        (x, y), (lane, turn) = fig.slots[i], fig.corner
        if fig.wide:
            return [move(x, y, m), move(lane, y, m), move(lane, turn, m), move(fig.entry[0] - 8, fig.entry[1], m)]
        return [move(x, y, m), move(lane, y - 3, m), move(lane, fig.entry[1] - 10, m)]

    def folded(self, key, q=.05):
        """화면의 구역이 펼쳐지기 전: 선이 들어오는 곳에 작게 접혀 있다."""
        x, y = self.fig.sections[key][2]
        ex, ey = self.fig.entry[0] + 6, self.fig.entry[1] + (0 if self.fig.wide else 14)
        return f'transform:translate({ex - q * x:.1f}px,{ey - q * y:.1f}px) scale({q})'

    def tracks(self, loop):
        """(선택자, 키프레임 이름, [(초, 선언)]). loop면 완성된 그림에서 시작해 수집부터 다시 보여 준다(README)."""
        out, fig = [], self.fig
        add = lambda sel, name, stops: out.append((sel, name, stops))
        ease = lambda e: ';animation-timing-function:' + e
        rest = 'transform:translate(0px,0px) scale(1)'
        if not loop:
            for i in range(6):
                start, inner = .6 + (5 - i) * .1, 1 <= i <= 4
                add(f'.L{i}', f'l{i}', [(start, self.shut[i] + (';' + HIDE if inner else '') + ease(SWING))] + ([(start + .25, SHOW)] if inner else [])
                    + [(start + 1.3, self.open[i] + (';' + SHOW if inner else ''))])
                add(f'.B{i}', f'b{i}', [(start + 1, HIDE), (start + 1.3, SHOW)])
            add('.gs', 'gs', [(2.3, HIDE), (2.6, SHOW)])
            add('.cold', 'cold', [(2.7, SHOW), (3.2, DIM_LAYER), (4.1, DIM_LAYER), (4.5, SHOW)])
            add('.nm', 'nm', [(2.7, SHOW), (3.2, DIM_PART), (4.1, DIM_PART), (4.5, SHOW)])
            for i, (a, b) in {2: (2.75, 3.1), 3: (3.15, 3.55)}.items():
                add(f'.T{i}', f't{i}', [(a - .02, HIDE), (a, SHOW)])
                add(f'.grow{i}', f'g{i}', [(a, 'transform:scaleX(0)'), (b, 'transform:scaleX(1)')])
            add('.zo', 'zo', [(4.1, HIDE), (4.5, SHOW)])
            add('.co', 'co', [(4.1, HIDE + ';transform:translate(-44px,-12px)' + ease(SETTLE)), (4.3, SHOW), (4.7, SHOW + ';transform:translate(0px,0px)')])
            add('.trunk', 'trunk', [(4.6, 'transform:scaleX(0)'), (5.2, 'transform:scaleX(1)')])
            add('.scr', 'scr', [(4.1, 'opacity:.55'), (4.7, SHOW)])
        reset = [(0, SHOW), (3.3, SHOW), (3.8, HIDE)] if loop else []
        for i in range(5):
            a = 4.6 + .16 * ARRIVAL[i]
            hops = self.flight(i)
            add(f'.K{i}', f'k{i}', [(a - .02, hops[0][1] + ';' + HIDE)] + [(a + .8 * t, d + ';' + SHOW) for t, d in hops] + [(a + .82, hops[-1][1] + ';' + HIDE)])
            add(f'.Q{i}', f'q{i}', reset + [(a + .7, HIDE), (a + .8, SHOW)])
            c, way = a + .82, self.parcel(i)
            at = [0, .14, .24, .7] if fig.wide else [0, .16, .7]
            add(f'.M{i}', f'm{i}', [(c - .02, way[0] + ';' + HIDE)] + [(c + t, d + ';' + SHOW) for t, d in zip(at, way)] + [(c + .73, way[-1] + ';' + HIDE)])
        add('.otx', 'otx', [(4.8, SHOW), (5.1, HIDE)])
        for i, key in enumerate(SECTIONS):
            a, b = (6.06 + .16 * ARRIVAL[i], 6.76 + .16 * ARRIVAL[i]) if i < 5 else (7.7, 8.3)
            small = self.folded(key)
            stops = [(a, small + ';' + HIDE + ease(SETTLE)), (a + .1, SHOW), (b, rest + ';' + SHOW)]
            add(f'.S{i}', f's{i}', [(0, rest + ';' + SHOW), (3.3, rest + ';' + SHOW), (3.8, rest + ';' + HIDE), (3.84, small + ';' + HIDE)] + stops if loop else stops)
        add('.T4', 't4', reset + [(6.83, HIDE), (6.85, SHOW)])
        tip = 6.85 + .95 * (.55 if fig.wide else .9)  # 선이 화살촉을 지나는 때
        add('.tip', 'tip', reset + [(tip, HIDE), (tip + .05, SHOW)])
        lengths = [math.dist(*seg) for seg in fig.red]
        t = 6.85
        for i, size in enumerate(lengths):
            u = t + .95 * size / sum(lengths)
            full = [(0, 'transform:scaleX(1)'), (3.82, 'transform:scaleX(1)'), (3.84, 'transform:scaleX(0)')] if loop else []
            add(f'.red{i}', f'r{i}', full + [(t, 'transform:scaleX(0)'), (u, 'transform:scaleX(1)')])
            t = u
        return out


def keyframes(name, stops, length):
    """앞뒤의 빈 구간을 채워 초를 %로 바꾼다."""
    stops = [(t / length * 100, d) for t, d in stops]
    if stops[0][0] > 0:
        stops.insert(0, (0, stops[0][1]))
    if stops[-1][0] < 100:
        stops.append((100, stops[-1][1]))
    return f'@keyframes hf-{name}{{' + ''.join(f'{t:.2f}%{{{d}}}' for t, d in stops) + '}'


# ── 내보내기 ─────────────────────────────────────────────────────────────────
def body(fig):
    """z 순서가 곧 그리는 순서다. 가로 그림에서는 Collector가 층보다 앞에 선다."""
    # <use>로 복사한 그림에는 .hf로 시작하는 규칙이 닿지 않아, docs의 그림에서는 그대로 한 번 더 그린다
    chip = lambda i: fig.chips[i][1] if fig.wide else f'<use href="#hf-c{i}"/>'
    board = f'<g class="co">{fig.board}</g>{bar_line(*fig.trunk, "trunk")}'
    slots = ''.join(f'<g class="Q{i}"><g transform="translate({n(x)} {n(y)}) matrix({" ".join(f"{v:.4f}" for v in fig.chips[i][2])} 0 0)">{chip(i)}</g></g>' for i, (x, y) in enumerate(fig.slots))
    out = f'<g class="zo">{fig.zone}</g>' + ('' if fig.wide else board)
    for i in range(6):
        out += f'<g class="L{i}"><g class="{"hot" if i in HOT else "cold"}">{fig.layers[i]}</g>'
        out += (f'<g class="K{i}"><g id="hf-c{i}">{fig.chips[i][1]}</g></g>' if i < 5 else '') + f'<g class="B{i}">{fig.leaders[i]}</g></g>'
        out += f'<g class="gs">{fig.guides[i]}</g>' if i < 5 else ''
        out += f'<g class="T{i - 1}">{fig.cause[i - 1]}</g>' if i - 1 in fig.cause else ''
    out += board if fig.wide else ''
    out += f'<g class="scr">{fig.frame}{"".join(fig.sections[k][0] for k in SECTIONS)}{"" if fig.wide else fig.everyup_label}</g>'
    out += ''.join(f'<g class="S{i}">{fig.sections[k][1]}</g>' for i, k in enumerate(SECTIONS))
    out += '<g class="T4">' + ''.join(bar_line(*seg, f'red{i}', halo, not halo) for halo in (True, False) for i, seg in enumerate(fig.red)) + fig.log_slot + '</g>'
    out += slots  # 로그 칸과 조각은 빨간 선보다 위: 선이 칸에 들어갔다가 나오는 것으로 보인다
    out += f'<path class="ar tip" d="{fig.arrow}"/>' + ('' if fig.wide else f'<g class="zo">{fig.out_label}</g>')
    return out + ''.join(f'<g class="M{i}">{chip(i)}</g>' for i in range(5))


def rest_rules(motion):
    """완성된 그림. 애니메이션이 없거나 꺼져 있으면 이 모습이다."""
    rules = {f'.L{i}': motion.open[i] for i in range(6)}
    return rules | {f':is({",".join(f".{k}{i}" for k in "KM" for i in range(5))})': HIDE} | {'.otx': HIDE}


def used(markup):
    """그림에 나오는 클래스의 규칙과 그 규칙이 쓰는 변수 이름만 남긴다."""
    names = {c for group in re.findall(r'class="([^"]+)"', markup) for c in group.split()}
    rules = {k: v for k, v in STYLE.items() if k[1:] in names}
    return rules, set(re.findall(r'var\(--([\w-]+)\)', ';'.join(rules.values())))


def css(rules, scope=''):
    return ''.join(','.join(scope + part for part in sel.split(', ')) + f'{{{decl}}}' for sel, decl in rules.items())


def declare(values, names):
    return ';'.join(f'--{k}:{v}' for k, v in values.items() if k in names)


def write(path, markup):
    path.write_text(markup + '\n', encoding='utf8', newline='\n')
    print(f'{path.relative_to(DOCS).as_posix()}  {len(markup.encode()) / 1000:.0f} KB')


def write_readme(lang):
    fig = Figure(False, lang)
    motion, markup = Motion(fig), body(fig)
    rules, names = used(markup)
    length = 14
    tracks = motion.tracks(loop=True)
    moving = ''.join(keyframes(name, stops, length) + f'{sel}{{animation:hf-{name} {length}s linear 6 both}}' for sel, name, stops in tracks)
    glyphs = ''.join(f'<path id="{k}" d="{d}"/>' for k, d in fig.s.glyphs.items())
    x, y, w, h = fig.view
    for theme in THEMES:
        values = variables(theme) | {'bg': GITHUB_BG[theme]}
        style = f'svg{{{declare(values, names)}}}{css(rules)}{css(rest_rules(motion))}@media (prefers-reduced-motion:no-preference){{{moving}}}'
        write(DOCS / f'public/images/home/figure-{lang}-{theme}.svg',
              f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" width="{w}" height="{h}"><style>{style}</style><defs>{glyphs}</defs>{markup}</svg>')


def write_home():
    fig = Figure(True)
    motion, markup = Motion(fig), body(fig)
    rules, names = used(markup)
    _, _, w, h = fig.view
    light, dark = variables('light'), variables('dark')
    scene = lambda *names: '.hf:is(' + ','.join(f'[data-scene={q}]' for q in names) + ') '
    before = {  # 장면마다 완성된 그림과 다른 점
        ('shut',): {f'.L{i}': motion.shut[i] for i in range(6)} | {':is(.L1,.L2,.L3,.L4,.B0,.B1,.B2,.B3,.B4,.B5,.gs)': HIDE},
        ('shut', 'open'): {':is(.T2,.T3)': HIDE, ':is(.grow2,.grow3)': 'transform:scaleX(0)'},
        ('cause',): {'.cold': DIM_LAYER, '.nm': DIM_PART},
        ('shut', 'open', 'cause'): {':is(.zo,.co,.Q0,.Q1,.Q2,.Q3,.Q4)': HIDE, '.co': 'transform:translate(-44px,-12px)', '.trunk': 'transform:scaleX(0)', '.scr': 'opacity:.55'},
        ('shut', 'open', 'cause', 'collect'): {':is(.T4,.tip,.S0,.S1,.S2,.S3,.S4,.S5)': HIDE, '.red0': 'transform:scaleX(0)'} | {f'.S{i}': motion.folded(k) for i, k in enumerate(SECTIONS)},
    }
    style = f'.hf{{{declare(light, names)}}}.dark .hf{{{declare({k: v for k, v in dark.items() if light[k] != v}, names)}}}'
    style += css(rules, '.hf ') + css(rest_rules(motion), '.hf ')
    style += '.hf .wm{font-weight:500}.hf .ws{font-weight:600}'
    style += ''.join(f'.hf-{k}{{--x:{x / w * 100:.2f}%;--y:{y / h * 100:.2f}%}}' for k, (x, y) in fig.labels_css.items())
    style += ''.join(css(rules_, scene(*names_)) for names_, rules_ in before.items())
    # 재생하기 전: 스크립트가 있고 움직임을 줄이지 않았으면 처음부터 조립된 모습이라, 완성된 그림이 먼저 보였다가 되돌아가지 않는다
    style += '@media (scripting:enabled) and (prefers-reduced-motion:no-preference){' + ''.join(css(r, '.hf:not([data-scene]) ') for q, r in before.items() if 'shut' in q) + '}'
    # 장면 버튼으로 고른 장면은 transition으로, 저절로 재생되는 장면은 키프레임으로 움직인다
    style += '@media (prefers-reduced-motion:no-preference){'
    style += css({':is(.L0,.L1,.L2,.L3,.L4,.L5)': f'transition:transform .8s {SWING},opacity .3s', ':is(.cold,.nm,.B0,.B1,.B2,.B3,.B4,.B5,.gs,.T2,.T3,.T4,.tip,.zo,.scr)': 'transition:opacity .4s',
                  ':is(.grow2,.grow3,.trunk,.red0)': 'transition:transform .5s', '.co': f'transition:transform .5s {SETTLE},opacity .3s',
                  ':is(.S0,.S1,.S2,.S3,.S4,.S5)': f'transition:transform .6s {SETTLE},opacity .2s'}, '.hf ')
    for i in range(5):
        style += keyframes(f'j{i}', [(.05, motion.home[i] + ';' + HIDE)] + [(.06 + t * .9, d + ';' + SHOW) for t, d in motion.flight(i)] + [(1, motion.flight(i)[-1][1] + ';' + HIDE)], 1)
        delay = .3 + .1 * ARRIVAL[i]
        style += css({f'.K{i}': f'animation:hf-j{i} .8s {delay:.1f}s linear both', f'.Q{i}': f'transition:opacity .1s {delay + .7:.1f}s'}, scene('collect'))
    style += css({f'.S{i}': f'transition-delay:{.08 * (ARRIVAL + [7])[i]:.2f}s' for i in range(6)}, scene('everyup'))
    for sel, name, stops in motion.tracks(loop=False):
        style += keyframes(name, stops, END) + f'.hf[data-scene=play] {sel}{{animation:hf-{name} {PLAY}s linear both}}'
    style += '}'
    write(DOCS / '.vitepress/theme/home-figure.svg',
          f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" lang="ko" aria-hidden="true"><style>{style}</style>{markup}</svg>')


if __name__ == '__main__':
    write_home()
    for lang in LABELS:
        write_readme(lang)
