import { rootHttp } from '../../../services/api';

const BASE = '/api/interviews';

export const interviewApi = {
  getCategories: async () => (await rootHttp.get(`${BASE}/categories/`)).data,
  create: async (data) => (await rootHttp.post(`${BASE}/create/`, data)).data,
  parseResume: async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return (await rootHttp.post(`${BASE}/parse-resume/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  getSession: async (id) => (await rootHttp.get(`${BASE}/${id}/`)).data,
  start: async (id) => (await rootHttp.post(`${BASE}/${id}/start/`, {})).data,
  nextQuestion: async (id) => (await rootHttp.post(`${BASE}/${id}/next-question/`, {})).data,
  submitAnswer: async (id, data, signal) => (await rootHttp.post(`${BASE}/${id}/submit-answer/`, data, { signal })).data,
  skipQuestion: async (id, questionId) => (await rootHttp.post(`${BASE}/${id}/skip-question/`, { question_id: questionId })).data,
  pause: async (id) => (await rootHttp.post(`${BASE}/${id}/pause/`, {})).data,
  resume: async (id) => (await rootHttp.post(`${BASE}/${id}/resume/`, {})).data,
  syncMetrics: async (id, data) => (await rootHttp.post(`${BASE}/${id}/metrics/`, data)).data,
  logCoachingEvents: async (id, events) => (await rootHttp.post(`${BASE}/${id}/coaching-events/`, { events })).data,
  complete: async (id, durationSeconds) => (await rootHttp.post(`${BASE}/${id}/complete/`, { duration_seconds: durationSeconds })).data,
  getReport: async (id) => (await rootHttp.get(`${BASE}/${id}/report/`)).data,
  getHistory: async (params = {}) => (await rootHttp.get(`${BASE}/history/`, { params })).data,
  getProgress: async () => (await rootHttp.get(`${BASE}/progress/`)).data,
  deleteSession: async (id) => (await rootHttp.delete(`${BASE}/${id}/`)).data,
  deleteRecording: async (id) => (await rootHttp.delete(`${BASE}/${id}/recording/`)).data,
};
