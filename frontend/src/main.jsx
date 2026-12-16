import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import App from './App';
import './styles/index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center bg-[#08090D] text-slate-300 text-sm">
          Loading Nexus AI…
        </div>
      }
    >
      <App />
    </Suspense>
  </React.StrictMode>
);
