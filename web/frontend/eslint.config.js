import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import betterTailwind from 'eslint-plugin-better-tailwindcss'
import { getDefaultSelectors } from 'eslint-plugin-better-tailwindcss/defaults'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'dist-e2e-api']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-restricted-syntax': ['error', {
        selector: ":matches(JSXOpeningElement, JSXSelfClosingElement)[name.type='JSXIdentifier'][name.name=/^([a-z]|Link$)/] > JSXAttribute[name.name='title']",
        message: '브라우저 title 툴팁 대신 공통 Tooltip을 사용하세요. 버튼·입력의 title prop은 공통 컴포넌트가 처리합니다.',
      }],
    },
  },
  // Tailwind 클래스 검사(DESIGN.md §9): 생성되지 않는 클래스(오타, 지운 팔레트)와 같은 속성을 두 번 정하는 클래스 쌍.
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'better-tailwindcss': betterTailwind },
    settings: { 'better-tailwindcss': {
      entryPoint: 'src/index.css',
      // 기본(className·classes·clsx 등)에 더해 클래스 문자열을 담는 이름의 상수(titleClass, chartCardClass, CARD_CLASS)도 본다.
      selectors: [...getDefaultSelectors(), { kind: 'variable', name: '^(?:[a-z][A-Za-z0-9]*Class(?:es)?|[A-Z][A-Z0-9_]*_CLASS)$', match: [{ type: 'strings' }] }],
    } },
    rules: {
      // index.css가 손으로 쓴 클래스(@utility가 아니라 플러그인이 모른다)와 e2e가 찾는 차트 표지 클래스만 뺀다.
      'better-tailwindcss/no-unknown-classes': ['error', { ignore: ['^(modal-body|card-interactive|metric-grid|animate-slide-in-right|pb-safe-bottom|response-outage|response-failure)$'] }],
      'better-tailwindcss/no-conflicting-classes': 'error',
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
])
