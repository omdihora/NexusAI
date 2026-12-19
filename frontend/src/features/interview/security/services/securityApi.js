import { rootHttp } from '../../../../services/api';

const BASE = '/api/interviews';

export const securityApi = {
  async initialize(sessionId, payload) {
    const { data } = await rootHttp.post(`${BASE}/${sessionId}/security/initialize/`, payload);
    return data;
  },
  async reportIncident(sessionId, incident) {
    const { data } = await rootHttp.post(`${BASE}/${sessionId}/security/incident/`, incident);
    return data;
  },
  async acknowledge(sessionId, incidentId) {
    const { data } = await rootHttp.post(`${BASE}/${sessionId}/security/acknowledge/`, {
      incident_id: incidentId || '',
    });
    return data;
  },
  async getStatus(sessionId) {
    const { data } = await rootHttp.get(`${BASE}/${sessionId}/security/status/`);
    return data;
  },
  async getReport(sessionId) {
    const { data } = await rootHttp.get(`${BASE}/${sessionId}/security/report/`);
    return data;
  },
};
