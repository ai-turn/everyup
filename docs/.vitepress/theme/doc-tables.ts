// 본문 표를 좁은 화면에서 '항목명 한 줄, 아래 설명'으로 쌓기 위한 준비(custom.css의 표 절).
// - 열이 셋 이상인 표는 둘째 칸부터 열 이름(data-label)을 붙인다. 두 열 표의 설명 칸에는 붙이지 않는다('설명'은 읽지 않아도 안다).
// - CSS가 display를 바꾸면 표의 의미가 사라지므로 role을 직접 붙인다.
// - 표 안 코드(경로, attribute·환경 변수 이름)는 / . _ = , 뒤에 <wbr>을 넣어 글자 가운데가 아니라 마디에서 줄을 바꾼다. <wbr>은 복사해도 따라오지 않는다.
// - 짧은 첫 칸(SHORT자 이하)에는 data-short를 붙여 한 줄로 둔다. 열이 넓어져도 약 150px이라 다른 열을 누르지 않는다.
const SHORT = 12
const ROLES: [string, string][] = [
  ['table', 'table'],
  ['thead, tbody', 'rowgroup'],
  ['tr', 'row'],
  ['th', 'columnheader'],
  ['td', 'cell'],
]

export function prepareTables() {
  for (const table of document.querySelectorAll<HTMLTableElement>('.vp-doc table:not([data-prepared])')) {
    table.dataset.prepared = ''
    for (const [sel, role] of ROLES) {
      if (table.matches(sel)) table.setAttribute('role', role)
      for (const el of table.querySelectorAll(sel)) el.setAttribute('role', role)
    }
    for (const td of table.querySelectorAll<HTMLElement>('tbody td:first-child'))
      if (td.textContent!.trim().length <= SHORT) td.dataset.short = ''
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent!.trim())
    if (heads.length > 2)
      for (const tr of table.querySelectorAll('tbody tr'))
        [...tr.children].forEach((td, i) => i > 0 && heads[i] && td.setAttribute('data-label', heads[i]))
    for (const code of table.querySelectorAll('td code')) breakSegments(code)
  }
}

function breakSegments(code: Element) {
  for (const node of [...code.childNodes]) {
    if (node.nodeType !== Node.TEXT_NODE || !/[/._=,]/.test(node.textContent!)) continue
    const parts = node.textContent!.split(/(?<=[/._=,])/)
    node.replaceWith(...parts.flatMap((p, i) => (i < parts.length - 1 ? [p, document.createElement('wbr')] : [p])))
  }
}
