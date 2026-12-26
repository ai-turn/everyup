import { useId } from 'react';
import { Input } from '../../../components/common';
import { Field } from '../../alerts/components/FormLayout';
import type { useConnectionAddress } from '../useConnectionAddress';

// 라벨 → 입력 8px, 입력 → 도움말 4px는 Field가 정한다(DESIGN.md §6 폼 리듬).
export function ConnectionAddressField({ address, hint = 'Docker Collector와 앱이 접속할 EveryUp 주소입니다. 모니터링할 서버에서 접속할 수 있는 주소를 입력하세요.' }: { address: ReturnType<typeof useConnectionAddress>; hint?: string }) {
  const id = useId();
  return (
    <Field label="EveryUp 연결 주소" htmlFor={id} hint={address.error || hint}>
      <Input id={id} type="url" spellCheck={false} value={address.baseUrl} onChange={event => address.setBaseUrl(event.target.value)} placeholder="https://monitor.example.com" warn={!address.valid} />
    </Field>
  );
}
