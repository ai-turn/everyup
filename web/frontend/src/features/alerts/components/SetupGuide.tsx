import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Lightbulb } from 'lucide-react';
import { STEP_NUMBER } from './alertStyles';

interface SetupGuideProps {
    type: 'telegram' | 'discord' | 'slack';
}

// 토글 이름은 질문이 아니라 무엇이 펼쳐지는지다. Bot Token·Webhook URL을 `API Key`라 부르지 않는다(DESIGN.md §2.7).
const GUIDE_TITLES: Record<SetupGuideProps['type'], string> = {
    telegram: 'Bot Token과 Chat ID 받는 방법',
    discord: 'Discord Webhook URL 만드는 방법',
    slack: 'Slack Webhook URL 만드는 방법',
};

// 따옴표 안은 그 서비스 화면의 메뉴·버튼 이름 그대로다(Discord 한국어 화면의 `웹후크`). 그 밖의 설명은 `Webhook`이다.
const GUIDE_STEPS: Record<SetupGuideProps['type'], string[]> = {
    telegram: [
        '텔레그램에서 @BotFather를 검색하세요',
        '/newbot 명령어를 보내고 안내에 따라 봇을 만드세요',
        'BotFather가 준 Bot Token을 복사하세요',
        '봇에게 아무 메시지를 보낸 뒤 https://api.telegram.org/bot<TOKEN>/getUpdates 에 접속해 Chat ID를 확인하세요',
    ],
    discord: [
        '디스코드 서버 설정 → 연동 → 웹후크로 이동하세요',
        '“새 웹후크”를 누르고 보낼 채널을 선택한 뒤 이름을 정하세요',
        '“웹후크 URL 복사”를 눌러 위 입력란에 붙여 넣으세요',
    ],
    slack: [
        'https://api.slack.com/apps 에서 새 앱을 만들거나 기존 앱을 선택하세요',
        '“Incoming Webhooks”로 이동해 켠 뒤 “Add New Webhook to Workspace”를 누르세요',
        '알림을 보낼 채널을 선택하고 Webhook URL을 복사해 위 입력란에 붙여 넣으세요',
    ],
};

const GUIDE_TIPS: Record<SetupGuideProps['type'], string> = {
    telegram: '그룹 채팅의 Chat ID는 마이너스(-)로 시작합니다(예: -100123456789). 봇을 먼저 그룹에 추가한 뒤 getUpdates를 확인하세요.',
    discord: 'Webhook 하나는 채널 하나에 연결됩니다. 여러 채널에 보내려면 채널마다 Webhook을 따로 만드세요.',
    slack: 'Webhook 하나는 채널 하나에 연결됩니다. 같은 Slack 앱에서 채널마다 Webhook을 만들 수 있습니다.',
};

export function SetupGuide({ type }: SetupGuideProps) {

    const [isOpen, setIsOpen] = useState(false);
    const steps = GUIDE_STEPS[type];
    const tip = GUIDE_TIPS[type];

    return (
        <div>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                aria-expanded={isOpen}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-left hover:bg-surface-hover transition-colors"
            >
                <span className="type-label text-text flex-1">
                    {GUIDE_TITLES[type]}
                </span>
                {isOpen ? <ChevronUp className="text-text-muted" /> : <ChevronDown className="text-text-muted" />}
            </button>

            {isOpen && (
                <div className="px-3 pb-3 space-y-label">
                    <ol className="mt-3 space-y-label">
                        {steps.map((step, i) => (
                            <li key={step} className="flex gap-2 type-body text-text">
                                <span className={STEP_NUMBER}>{i + 1}</span>
                                <span className="min-w-0 wrap-anywhere pt-0.5">{step}</span>
                            </li>
                        ))}
                    </ol>

                    {tip && (
                        <div className="flex gap-2 px-2.5 py-2 rounded-md bg-surface-hover">
                            <Lightbulb className="text-text-muted icon-lead" />
                            <p className="type-body text-text">{tip}</p>
                        </div>
                    )}

                    {/* 링크는 밑줄로 링크임을 드러낸다. hover에서만 밑줄이 생기면 글자와 구분되지 않았다(alerts#68). */}
                    <a
                        href="https://ai-turn.github.io/everyup/guide/notifications"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 type-label text-text link-underline"
                    >
                        <ExternalLink />
                        상세 가이드 보기
                    </a>
                </div>
            )}
        </div>
    );
}
