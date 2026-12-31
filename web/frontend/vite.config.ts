/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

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
    ],
    build: {
      rollupOptions: {
        // e2e-api(.env.e2e-api)는 e2e의 API 실패·복구 시험용 빌드라 tooltips.spec이 여는 공용 컴포넌트 화면도 함께 만든다.
        input: { main: 'index.html', ...(mode === 'e2e-api' ? { tooltips: 'e2e/fixtures/tooltips.html' } : {}) },
      },
    },
    test: { setupFiles: ['./src/mocks/clock.setup.ts'], env: { DEMO_AT: process.env.DEMO_AT ?? '2026-12-31T23:28:31Z' } },
    server: {
      port: 5174,
      proxy: {
        '/api/v1': {
          // .env에서 타겟 주소를 가져옴 (기본값: localhost:3001)
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  }
})
