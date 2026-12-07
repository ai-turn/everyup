import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { THEMES, type Theme } from './themes';

interface ThemeContextType {
  /** 지금 화면에 걸린 테마. 시스템을 따를 때는 OS에 맞춘 light/dark다. */
  theme: Theme;
  /** 고른 테마가 없어 OS 설정을 따르는 중인지. */
  followsSystem: boolean;
  /** 'system'은 저장한 선택을 지우고 다시 OS 설정을 따른다. */
  setTheme: (theme: Theme | 'system') => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const isTheme = (value: unknown): value is Theme => THEMES.some((t) => t.value === value);
const systemTheme = (): Theme => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem('theme');
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => storedTheme() ?? systemTheme());
  const [followsSystem, setFollowsSystem] = useState(() => storedTheme() === null);

  // 첫 페인트 전 적용은 public/theme-init.js가 한다. 여기서는 이후 변경만 반영한다.
  // 바꾸는 순간에는 전환을 모두 끈다: 그대로 두면 transition-colors를 가진 요소 200여 개가 각자 다른 길이로 색을 옮겨,
  // 옛 테마와 새 테마가 섞인 프레임이 보였다. 스타일을 한 번 계산시킨 뒤 다음 두 프레임이 지나면 되살린다.
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.theme === theme) return;
    const freeze = document.createElement('style');
    freeze.textContent = '*,*::before,*::after{transition:none!important}';
    document.head.appendChild(freeze);
    root.dataset.theme = theme;
    void getComputedStyle(root).color;
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => freeze.remove()); });
    return () => { cancelAnimationFrame(frame); freeze.remove(); };
  }, [theme]);

  // 사용자가 직접 고르기 전까지는 OS 설정 변경을 따라간다.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const followSystem = () => {
      if (!storedTheme()) setThemeState(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', followSystem);
    return () => media.removeEventListener('change', followSystem);
  }, []);

  // 저장은 명시적 선택일 때만 — 시스템 기본값까지 저장하면 OS 테마를 바꿔도 따라가지 않는다.
  const setTheme = (next: Theme | 'system') => {
    try {
      if (next === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', next);
    } catch { /* 저장 못 해도 이번 세션에는 적용한다 */ }
    setFollowsSystem(next === 'system');
    setThemeState(next === 'system' ? systemTheme() : next);
  };

  return (
    <ThemeContext.Provider value={{ theme, followsSystem, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
