import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LucideProvider } from 'lucide-react';
import '../index.css';
import { PublicStatusApp } from './PublicStatusApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LucideProvider size={16} strokeWidth={1.75} className="shrink-0">
      <PublicStatusApp />
    </LucideProvider>
  </StrictMode>,
);
