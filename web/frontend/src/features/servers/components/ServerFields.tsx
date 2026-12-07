import { Input } from '../../../components/common';
import { Field } from '../../alerts/components/FormLayout';
import type { useServerForm } from '../useServerForm';

export function ServerFields({ form, idPrefix, autoFocus = false }: { form: ReturnType<typeof useServerForm>; idPrefix: string; autoFocus?: boolean }) {
  const { draft, update, nameError, formError, nameRef } = form;
  return (
    <>
      {/* 서버 이름은 보통 호스트 이름(web-01)이라 맞춤법 검사 밑줄을 두지 않는다. */}
      <Field label="이름" htmlFor={`${idPrefix}-name`} required error={nameError ?? undefined}>
        <Input id={`${idPrefix}-name`} ref={nameRef} maxLength={200} data-autofocus={autoFocus || undefined} spellCheck={false} autoCapitalize="off"
          invalid={Boolean(nameError)} value={draft.name} onChange={(event) => update('name', event.target.value)} placeholder="예: web-01" />
      </Field>
      <Field label="설명" htmlFor={`${idPrefix}-description`}>
        <Input id={`${idPrefix}-description`} value={draft.description} onChange={(event) => update('description', event.target.value)} />
      </Field>
      {/* 이름 탓이 아닌 저장 실패. 열린 창의 실패는 토스트가 아니라 창 안의 alert 문단이다(5초 뒤 사라지면 읽기 전에 놓친다). */}
      {formError && <p role="alert" className="type-body text-crit-text">{formError}</p>}
    </>
  );
}
