import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import LiveHistory from './pages/LiveHistory';
import NexusLive from './pages/NexusLive';

export default function LiveStudioRouter() {
  return (
    <Routes>
      <Route index element={<NexusLive />} />
      <Route path="session/:sessionId" element={<NexusLive />} />
      <Route path="history" element={<LiveHistory />} />
      <Route path="settings" element={<NexusLive />} />
      <Route path="*" element={<Navigate to="/live" replace />} />
    </Routes>
  );
}
