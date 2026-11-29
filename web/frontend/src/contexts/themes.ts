// 테마 목록의 단일 출처. 값은 tokens.css의 [data-theme] 블록과 public/theme-init.js의 목록과 같아야 한다
// (scripts/check-theme-contrast.mjs가 pnpm lint에서 대조한다).
export const THEMES = [
  { value: 'dark', label: '다크' },
  { value: 'light', label: '라이트' },
  { value: 'latte', label: 'Catppuccin Latte' },
  { value: 'mocha', label: 'Catppuccin Mocha' },
  { value: 'dracula', label: 'Dracula' },
  { value: 'tokyo-night', label: 'Tokyo Night' },
  { value: 'gruvbox-dark', label: 'Gruvbox Dark' },
  { value: 'solarized-light', label: 'Solarized Light' },
] as const;

export type Theme = (typeof THEMES)[number]['value'];
