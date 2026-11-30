import { SVGProps } from 'react';
import { Bell, Mail, Webhook } from 'lucide-react';

// lucide-react에는 브랜드 로고가 없어 직접 그린다. 크기 단계는 lucide와 같다(기본 16, 머리·타일 20 — DESIGN.md §4.1 아이콘).
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/**
 * Telegram — 종이비행기 실루엣.
 * 공식 로고의 삼각형 종이비행기를 단순화한 형태.
 */
export function IconTelegram({ size = 16, className = '', ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...props}
    >
      <path d="M9.04 15.6l-.36 4.68c.52 0 .74-.22 1.02-.48l2.44-2.32 5.06 3.68c.92.52 1.58.24 1.82-.86l3.3-15.4h.02c.28-1.32-.48-1.84-1.36-1.52L2.7 10.62c-1.28.5-1.26 1.22-.22 1.54l4.98 1.54 11.56-7.2c.54-.36 1.04-.16.64.2L9.04 15.6z" />
    </svg>
  );
}

/**
 * Discord — 게임패드 얼굴 실루엣.
 * 공식 Clyde 로고를 단순화: 둥근 머리 + 두 눈 + 양쪽 귀(헤드셋) 형태.
 */
export function IconDiscord({ size = 16, className = '', ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...props}
    >
      <path d="M19.27 5.33C17.94 4.71 16.5 4.26 15 4a.09.09 0 0 0-.07.03c-.18.33-.39.76-.53 1.09a16.09 16.09 0 0 0-4.8 0c-.14-.34-.36-.76-.54-1.09c-.01-.02-.04-.03-.07-.03c-1.5.26-2.93.71-4.27 1.33c-.01 0-.02.01-.03.02c-2.72 4.07-3.47 8.03-3.1 11.95c0 .02.01.04.03.05c1.8 1.32 3.53 2.12 5.24 2.65c.03.01.06 0 .07-.02c.4-.55.76-1.13 1.07-1.74c.02-.04 0-.08-.04-.09c-.57-.22-1.11-.48-1.64-.78c-.04-.02-.04-.08-.01-.11c.11-.08.22-.17.33-.25c.02-.02.05-.02.07-.01c3.44 1.57 7.15 1.57 10.55 0c.02-.01.05-.01.07.01c.11.09.22.17.33.26c.04.03.04.09-.01.11c-.52.31-1.07.56-1.64.78c-.04.01-.05.06-.04.09c.32.61.68 1.19 1.07 1.74c.03.01.06.02.09.01c1.72-.53 3.45-1.33 5.25-2.65c.02-.01.03-.03.03-.05c.44-4.53-.73-8.46-3.1-11.95c-.01-.01-.02-.02-.04-.02zM8.52 14.91c-1.03 0-1.89-.95-1.89-2.12s.84-2.12 1.89-2.12c1.06 0 1.9.96 1.89 2.12c0 1.17-.84 2.12-1.89 2.12zm6.97 0c-1.03 0-1.89-.95-1.89-2.12s.84-2.12 1.89-2.12c1.06 0 1.9.96 1.89 2.12c0 1.17-.83 2.12-1.89 2.12z" />
    </svg>
  );
}

/**
 * Slack — 공식 풍차(pinwheel) 로고.
 * Adobe Illustrator 공식 SVG 기반, viewBox 270→24 스케일.
 */
export function IconSlack({ size = 16, className = '', ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="60 60 150 150"
      fill="currentColor"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...props}
    >
      <path d="M99.4,151.2c0,7.1-5.8,12.9-12.9,12.9s-12.9-5.8-12.9-12.9c0-7.1,5.8-12.9,12.9-12.9h12.9V151.2z" />
      <path d="M105.9,151.2c0-7.1,5.8-12.9,12.9-12.9s12.9,5.8,12.9,12.9v32.3c0,7.1-5.8,12.9-12.9,12.9s-12.9-5.8-12.9-12.9V151.2z" />
      <path d="M118.8,99.4c-7.1,0-12.9-5.8-12.9-12.9s5.8-12.9,12.9-12.9s12.9,5.8,12.9,12.9v12.9H118.8z" />
      <path d="M118.8,105.9c7.1,0,12.9,5.8,12.9,12.9s-5.8,12.9-12.9,12.9H86.5c-7.1,0-12.9-5.8-12.9-12.9s5.8-12.9,12.9-12.9H118.8z" />
      <path d="M170.6,118.8c0-7.1,5.8-12.9,12.9-12.9c7.1,0,12.9,5.8,12.9,12.9s-5.8,12.9-12.9,12.9h-12.9V118.8z" />
      <path d="M164.1,118.8c0,7.1-5.8,12.9-12.9,12.9c-7.1,0-12.9-5.8-12.9-12.9V86.5c0-7.1,5.8-12.9,12.9-12.9c7.1,0,12.9,5.8,12.9,12.9V118.8z" />
      <path d="M151.2,170.6c7.1,0,12.9,5.8,12.9,12.9c0,7.1-5.8,12.9-12.9,12.9c-7.1,0-12.9-5.8-12.9-12.9v-12.9H151.2z" />
      <path d="M151.2,164.1c-7.1,0-12.9-5.8-12.9-12.9c0-7.1,5.8-12.9,12.9-12.9h32.3c7.1,0,12.9,5.8,12.9,12.9c0,7.1-5.8,12.9-12.9,12.9H151.2z" />
    </svg>
  );
}

/**
 * 채널 타입에 맞는 아이콘 컴포넌트를 반환하는 헬퍼. 브랜드가 아닌 유형(Webhook·이메일·ntfy)은 Lucide 아이콘이다.
 */
export function ChannelIcon({ type, size = 16, className }: { type: string; size?: number; className?: string }) {
  switch (type) {
    case 'telegram':
      return <IconTelegram size={size} className={className} />;
    case 'discord':
      return <IconDiscord size={size} className={className} />;
    case 'slack':
      return <IconSlack size={size} className={className} />;
    case 'email':
      return <Mail size={size} className={className} aria-hidden="true" />;
    case 'ntfy':
      return <Bell size={size} className={className} aria-hidden="true" />;
    default:
      return <Webhook size={size} className={className} aria-hidden="true" />;
  }
}
