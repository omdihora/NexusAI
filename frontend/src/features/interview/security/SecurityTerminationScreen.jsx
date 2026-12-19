import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldAlert, RotateCcw } from 'lucide-react';
import SecurityIncidentReport from './SecurityIncidentReport';
import { securityApi } from './services/securityApi';

export default function SecurityTerminationScreen() {
  const { sessionId } = useParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    securityApi
      .getReport(sessionId)
      .then(setReport)
      .catch((e) => setError(e.message || 'Unable to load incident report.'));
  }, [sessionId]);

  return (
    <div className="interview-workspace flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="p-6 rounded-3xl bg-[#17171F] border border-rose-500/40 text-center space-y-2.5">
          <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
          <h1 className="text-2xl font-bold text-[#F4F4F8]">INTERVIEW TERMINATED</h1>
          <p className="text-sm text-[#C8C8D8] max-w-xl mx-auto">
            The maximum security warning limit (3 of 3) has been reached. All camera, microphone, and AI interview
            operations have been stopped under the strict monitoring rules.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to="/interview/setup"
              className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Start New Practice Session
            </Link>
            <Link
              to="/interview/history"
              className="px-4 py-2 rounded-xl border border-white/[0.12] hover:bg-white/[0.06] text-[#F4F4F8] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> View Interview History
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">{error}</div>
        )}
        {report && <SecurityIncidentReport report={report} />}
      </div>
    </div>
  );
}
