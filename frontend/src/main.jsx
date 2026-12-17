import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import App from './App';
import './styles/index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense
      fallback={
        <div className="h-[100dvh] flex flex-col items-center justify-center gap-3 bg-white text-[#111827] text-sm">
          <img
            src="/nexus-mark.png"
            alt="NexusAI"
            className="w-12 h-12 object-contain animate-pulse"
          />
          <span className="text-xs font-medium text-[#6B7280] tracking-tight">Loading NexusAI…</span>
        </div>
      }
    >
      <App />
    </Suspense>
  </React.StrictMode>
);
