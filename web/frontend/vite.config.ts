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
