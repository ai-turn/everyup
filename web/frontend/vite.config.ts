import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 공개 상태 페이지(/status/:slug)는 앱과 따로 빌드한 status.html이다. 배포에서는 Go 서버가 이 파일을 내주고,
// 개발·미리보기 서버에서는 이 플러그인이 같은 일을 한다(배지 SVG는 Go가 그리므로 프록시로 넘긴다).
function statusPageRoute(base: string): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    const path = req.url?.split('?')[0] ?? ''
    if (path.startsWith(`${base}status/`) && !path.includes('/badge/') && !path.endsWith('.html')) req.url = `${base}status.html`
    next()
  }
  return {
    name: 'status-page-route',
    configureServer: (server) => { server.middlewares.use(rewrite) },
    configurePreviewServer: (server) => { server.middlewares.use(rewrite) },
  }
}

// GitHub Pages 데모는 정적 호스팅이라 위의 되쓰기가 없다. 데모에 심어 둔 페이지(src/mocks/statusPages.ts의 slug 'demo')만
// status/demo/index.html로 복사해 두면 /status/demo가 디렉터리 주소로 열린다(Pages가 끝 슬래시로 보낸다).
// ponytail: 심은 slug 하나만 복사한다. 데모에서 새로 만든 페이지는 새 탭에서 어차피 사라지므로 열 필요가 없다.
function demoStatusPageCopy(): Plugin {
  return {
    name: 'demo-status-page-copy',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      const page = bundle['status.html'];
      if (page?.type === 'asset') this.emitFile({ type: 'asset', fileName: 'status/demo/index.html', source: page.source });
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 현재 모드(development)에 맞는 .env 파일을 로드
  const env = loadEnv(mode, process.cwd(), '')
  // GitHub Pages 배포 시 VITE_BASE_PATH=/everyup/ 로 설정
  const base = process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || '/'
  const apiTarget = env.VITE_API_TARGET || 'http://localhost:3001'

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      statusPageRoute(base),
      mode === 'demo' && demoStatusPageCopy(),
    ],
    build: {
      rollupOptions: {
        // e2e-api(.env.e2e-api)는 e2e의 API 실패·복구 시험용 빌드라 tooltips.spec이 여는 공용 컴포넌트 화면도 함께 만든다.
        input: { main: 'index.html', status: 'status.html', ...(mode === 'e2e-api' ? { tooltips: 'e2e/fixtures/tooltips.html' } : {}) },
      },
    },
    server: {
      port: 5174,
      proxy: {
        '/api/v1': {
          // .env에서 타겟 주소를 가져옴 (기본값: localhost:3001)
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
        '^/status/[^/]+/badge/': { target: apiTarget, changeOrigin: true },
      },
    },
  }
})
