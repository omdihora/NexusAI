import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export function createInterviewRecorder(stream, onComplete) {
  if (!stream || typeof MediaRecorder === 'undefined') return null;
  const formats = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm'];
  const mimeType = formats.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 700000,
    audioBitsPerSecond: 64000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
    onComplete?.(blob);
  };
  return recorder;
}

export function downloadRecording(blob, sessionId = 'session') {
  const url = URL.createObjectURL(blob);
  const ext = blob.type?.includes('mp4') ? 'mp4' : 'webm';
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-interview-${sessionId}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// IndexedDB local recording store (keeps recordings private on device, zero cloud upload required)
const DB_NAME = 'nexus_interview_recordings';
const STORE = 'blobs';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalRecording(sessionId, blob) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(blob, String(sessionId));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadLocalRecording(sessionId) {
  try {
    const db = await openDb();
    const blob = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(String(sessionId));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

export async function deleteLocalRecording(sessionId) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(String(sessionId));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export function exportInterviewReportPdf(report) {
  const doc = new jsPDF();
  doc.setFontSize(20);
  doc.text('Nexus Interview AI', 14, 18);
  doc.setFontSize(11);
  doc.setTextColor(90, 90, 110);
  doc.text(`Interview Performance Report · ${report.target_role || report.interview_type}`, 14, 26);

  autoTable(doc, {
    startY: 34,
    head: [['Metric', 'Result']],
    body: [
      ['Overall practice score', report.overall_score != null ? `${report.overall_score} / 100` : 'Unavailable'],
      ['Scoring coverage', report.score_coverage != null ? `${Math.round(report.score_coverage * 100)}%` : '0%'],
      ['Category / Difficulty', `${report.interview_type} · ${report.difficulty}`],
      ['Questions answered / skipped', `${report.questions_answered ?? 0} answered · ${report.questions_skipped ?? 0} skipped`],
      ['Speaking rate (avg WPM)', report.words_per_minute ?? 'Unavailable'],
      ['Filler words detected', report.filler_count ?? 'Unavailable'],
      ['Camera-facing time', report.camera_facing_percentage != null ? `${report.camera_facing_percentage}%` : 'Unavailable'],
      ['Duration', `${Math.round((report.duration_seconds || 0) / 60)} min ${Math.round((report.duration_seconds || 0) % 60)} sec`],
    ],
  });

  if (Array.isArray(report.questions) && report.questions.length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [['#', 'Question', 'Score', 'Key Feedback']],
      body: report.questions.map((q) => [
        q.sequence,
        String(q.question || '').slice(0, 160),
        q.skipped ? 'Skipped' : q.score != null ? `${q.score}` : 'N/A',
        q.skipped
          ? 'Skipped by candidate'
          : (q.evaluation?.improvements?.[0] || q.evaluation?.strengths?.[0] || q.evaluation?.limitations?.[0] || 'Recorded'),
      ]),
      styles: { fontSize: 8.5, cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 70 }, 2: { cellWidth: 18 } },
    });
  }

  doc.save(`NexusAI-Interview-Report-${report.session_id?.slice(0, 8) || 'report'}.pdf`);
}
