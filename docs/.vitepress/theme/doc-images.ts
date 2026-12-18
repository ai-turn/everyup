// 본문 스크린샷은 휴대폰에서 원래 폭(745~1440px)의 절반 아래로 줄어 글자를 읽을 수 없었다.
// 눌러서 원본을 새 탭에 열 수 있게 링크로 감싼다. 링크 이름은 이미지의 alt이고, 새 탭 안내는 a11y.ts가 붙인다.
export function linkImages() {
  for (const img of document.querySelectorAll<HTMLImageElement>('.vp-doc img:not([data-linked])')) {
    img.dataset.linked = ''
    if (img.closest('a')) continue
    const a = document.createElement('a')
    a.href = img.currentSrc || img.src
    a.target = '_blank'
    a.rel = 'noopener'
    // 테마별 짝(.only-light/.only-dark)은 링크도 함께 숨겨야 빈 링크가 Tab에 걸리지 않는다
    a.className = ['doc-image-link', ...[...img.classList].filter((c) => c.startsWith('only-'))].join(' ')
    img.replaceWith(a)
    a.append(img)
  }
}
