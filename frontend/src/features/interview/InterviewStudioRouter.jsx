import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import InterviewDashboard from './pages/InterviewDashboard';
import InterviewHistory from './pages/InterviewHistory';
import InterviewProgress from './pages/InterviewProgress';
import InterviewReport from './pages/InterviewReport';
import InterviewSetup from './pages/InterviewSetup';
import LiveInterview from './pages/LiveInterview';

export default function InterviewStudioRouter() {
  return (
    <Routes>
      <Route index element={<InterviewDashboard />} />
      <Route path="setup" element={<InterviewSetup />} />
      <Route path="practice/:sessionId" element={<LiveInterview />} />
      <Route path="report/:sessionId" element={<InterviewReport />} />
      <Route path="recording/:sessionId" element={<InterviewReport />} />
      <Route path="history" element={<InterviewHistory />} />
      <Route path="progress" element={<InterviewProgress />} />
      <Route path="*" element={<Navigate to="/interview" replace />} />
    </Routes>
  );
}
