import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { api, type PublicStatusPage, type StatusPage, type UptimeMonitor } from '../../services/api';
import { env } from '../../config/env';
import { getErrorMessage } from '../../utils/errors';
import { entriesFrom, missingDisplayName, rowsFrom, SLUG_PATTERN, type EditorRow } from './editorRows';

const SAVE_DELAY_MS = 600;
const LOGO_MAX_BYTES = 256 * 1024;

export type Settings = Pick<StatusPage, 'name' | 'slug' | 'theme' | 'timezone' | 'published' | 'showUptime' | 'showIncidents' | 'showMaintenance' | 'showResponseTime'>;
export type Change = <K extends keyof Settings>(key: K, value: Settings[K]) => void;
export type SaveState = { kind: 'idle' | 'saving' | 'saved' | 'error'; message?: string; at?: Date };

const settingsOf = (p: StatusPage): Settings => ({
  name: p.name, slug: p.slug, theme: p.theme, timezone: p.timezone, published: p.published,
  showUptime: p.showUptime, showIncidents: p.showIncidents, showMaintenance: p.showMaintenance, showResponseTime: p.showResponseTime,
});

/** 서버 검증 문구(영어)를 칸 옆 한국어로 옮긴다. */
export function saveProblem(message: string): string {
  if (message.includes('slug is already used')) return '다른 상태 페이지가 이미 쓰는 주소입니다.';
  if (message.includes('slug')) return '주소는 영문 소문자·숫자·하이픈 1~40자이고, 하이픈으로 시작하거나 끝날 수 없습니다.';
  if (message.includes('logo')) return '로고는 256KB 이하의 PNG·SVG·JPEG·WebP여야 합니다.';
  return `저장하지 못했습니다. ${message}`;
}

/** 저장을 막는 것. 그동안 서버에는 마지막으로 맞게 저장된 페이지가 남는다. */
function saveBlocker(settings: Settings | null, rows: EditorRow[]): string | null {
  if (!settings) return null;
  if (!SLUG_PATTERN.test(settings.slug)) return saveProblem('slug');
  if (!settings.name.trim()) return '페이지 이름을 적어 주세요.';
  if (missingDisplayName(rows)) return '공개하는 모니터마다 표시 이름을 적어 주세요.';
  return null;
}

/** 편집기의 데이터: 불러오기, 바꾸는 즉시(디바운스) 전체 저장, 저장 뒤 미리보기 갱신. */
export function useStatusPageEditor(id: number) {
  const [page, setPage] = useState<StatusPage | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [rows, setRows] = useState<EditorRow[]>([]);
  const [monitors, setMonitors] = useState<Map<string, UptimeMonitor>>(new Map());
  const [logo, setLogo] = useState<{ upload?: string; preview?: string }>({});
  const [preview, setPreview] = useState<PublicStatusPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  // 바뀌었지만 아직 저장을 시작하지 않았다(디바운스 중이거나 저장을 막는 문제가 있다). 떠날 때 묻는 근거다.
  const [dirty, setDirty] = useState(false);

  const refreshPreview = useCallback(() => api.getStatusPagePreview(id).then(setPreview).catch(() => undefined), [id]);

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.all([api.getStatusPage(id), api.getUptimeMonitors()]).then(([saved, list]) => {
      if (!alive) return;
      setPage(saved);
      setSettings(settingsOf(saved));
      setMonitors(new Map(list.map((m) => [m.id, m])));
      setRows(rowsFrom(saved.entries, list));
      setLogo(saved.hasLogo ? { preview: env.useMock ? undefined : `${env.apiBaseUrl}/status-pages/${id}/logo?v=${Date.parse(saved.updatedAt)}` } : {});
      setLoadError(null);
      void refreshPreview();
    }).catch((error) => { if (alive) setLoadError(getErrorMessage(error)); });
    return () => { alive = false; };
  }, [id, reloadKey, refreshPreview]);

  const change: Change = (key, value) => {
    setDirty(true);
    setSettings((s) => (s ? { ...s, [key]: value } : s));
  };
  const changeRows = (next: EditorRow[]) => { setDirty(true); setRows(next); };

  const problem = saveBlocker(settings, rows);

  // Debounced autosave of the whole page: typing keeps pushing the timer back.
  useEffect(() => {
    if (!dirty || !settings || problem) return;
    const timer = setTimeout(async () => {
      setDirty(false);
      setSave({ kind: 'saving' });
      try {
        const saved = await api.updateStatusPage(id, { ...settings, entries: entriesFrom(rows), ...(logo.upload !== undefined ? { logo: logo.upload } : {}) });
        setPage(saved);
        setLogo((l) => ({ preview: l.preview }));
        setSave({ kind: 'saved', at: new Date() });
        void refreshPreview();
      } catch (error) {
        setSave({ kind: 'error', message: saveProblem(getErrorMessage(error)) });
      }
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [dirty, id, settings, rows, logo.upload, problem, refreshPreview]);

  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) { toast.error('256KB 이하 이미지만 올릴 수 있습니다.'); return; }
    const reader = new FileReader();
    reader.onload = () => { setDirty(true); setLogo({ upload: String(reader.result), preview: String(reader.result) }); };
    reader.readAsDataURL(file);
  };
  const clearLogo = () => { setDirty(true); setLogo({ upload: '' }); };

  const blocked = saveBlocker(settings, rows) ?? (save.kind === 'error' ? save.message : undefined);
  return {
    unsaved: dirty || save.kind === 'saving' || save.kind === 'error',
    page, settings, rows, monitors, logo, preview, loadError, save, blocked,
    change, changeRows, pickLogo, clearLogo, reload: () => setReloadKey((k) => k + 1),
  };
}
