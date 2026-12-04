// Thin client for RoadLink Core. Errors always carry the server's stable `code`.
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function createApi({ baseUrl, getToken = () => null, onUnauthorized = () => {}, fetchImpl }) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));

  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await doFetch(`${baseUrl}/api/v1${path}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'Cannot reach the RoadLink server. Check the connection.');
    }
    if (res.status === 204) return null;

    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error body */ }

    if (!res.ok) {
      // A 401 while holding a token means the session expired or the account was disabled.
      if (res.status === 401 && token) onUnauthorized();
      throw new ApiError(res.status, data?.error?.code || 'ERROR', data?.error?.message || `Request failed (${res.status})`);
    }
    return data;
  }

  // Files that need the login token (a scene photo, a CSV export) cannot be a plain link: fetch them as a Blob.
  async function fetchBlob(path, failMessage) {
    const token = getToken();
    let res;
    try {
      res = await doFetch(`${baseUrl}/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    } catch {
      throw new ApiError(0, 'NETWORK', 'Cannot reach the RoadLink server. Check the connection.');
    }
    if (!res.ok) throw new ApiError(res.status, 'ERROR', failMessage);
    return res.blob();
  }

  return {
    login: (identifier, password) => request('POST', '/auth/login', { identifier, password }),
    changePassword: (current_password, new_password) => request('POST', '/auth/change-password', { current_password, new_password }),
    listIncidents: (status = 'all', limit = 100) => request('GET', `/incidents?status=${status}&limit=${limit}`).then((r) => r.incidents),
    timeline: (id) => request('GET', `/incidents/${id}/timeline`).then((r) => r.timeline),
    recommendations: (id) => request('GET', `/incidents/${id}/recommendations`),
    // No ambulanceId: the server picks the best available one. force: replace a crew that is already on the job.
    assignAmbulance: (id, { ambulanceId, force } = {}) => request('POST', `/incidents/${id}/ambulance`, {
      ...(ambulanceId ? { ambulance_id: ambulanceId } : {}), ...(force ? { force: true } : {}),
    }),
    // Alert a police unit by hand. No policeUnitId: the nearest other unit.
    assignPolice: (id, policeUnitId) => request('POST', `/incidents/${id}/police`, policeUnitId ? { police_unit_id: policeUnitId } : {}),
    assignHospital: (id, hospitalId) => request('POST', `/incidents/${id}/hospital`, { hospital_id: hospitalId }),
    close: (id, outcome, note) => request('POST', `/incidents/${id}/close`, { outcome, ...(note ? { note } : {}) }),
    createReport: (report) => request('POST', '/incidents', report),
    // The scene photo needs the login token, so it cannot be a plain <img src>: fetch it and hand back a Blob.
    photo: (id) => fetchBlob(`/incidents/${id}/photo`, 'Photo not available'),
    // More crews for one incident, once the first (lead) ambulance is assigned. No ambulanceId: the nearest free one.
    addAmbulance: (id, ambulanceId) => request('POST', `/incidents/${id}/ambulances`, ambulanceId ? { ambulance_id: ambulanceId } : {}),
    releaseAmbulance: (id, ambulanceId) => request('DELETE', `/incidents/${id}/ambulances/${ambulanceId}`),
    // An additional crew's patient goes to a hospital of its own.
    assignCrewHospital: (id, ambulanceId, hospitalId) => request('POST', `/incidents/${id}/ambulances/${ambulanceId}/hospital`, { hospital_id: hospitalId }),
    // Dispatcher notes; a follow-up stays on the shift handover until ticked off.
    notes: (id) => request('GET', `/incidents/${id}/notes`).then((r) => r.notes),
    addNote: (id, body, followUp) => request('POST', `/incidents/${id}/notes`, { body, follow_up: !!followUp }).then((r) => r.notes),
    setNoteDone: (id, noteId, done) => request('PATCH', `/incidents/${id}/notes/${noteId}`, { done }).then((r) => r.notes),
    // The printable incident report (HTML that the browser can save as PDF).
    reportHtml: (id) => fetchBlob(`/incidents/${id}/report`, 'Report not available'),
    handover: () => request('GET', '/analytics/handover'),
    // Is this a practice server? Asked at /api/v1/status, not /health, which browser blockers often block.
    health: async () => { try { const r = await doFetch(`${baseUrl}/api/v1/status`); return r.ok ? await r.json() : null; } catch { return null; } },
    // ---- analytics (dispatchers and administrators)
    responseTimes: (fromIso) => request('GET', `/analytics/response-times?from=${encodeURIComponent(fromIso)}`),
    incidentsCsv: (fromIso) => fetchBlob(`/analytics/incidents.csv?from=${encodeURIComponent(fromIso)}`, 'Export failed'),
    hotspots: (days = 90) => request('GET', `/analytics/hotspots?days=${days}`).then((r) => r.hotspots),
    // ---- administration (administrator accounts only). ?all=1 includes switched-off records.
    adminUsers: () => request('GET', '/admin/users').then((r) => r.users),
    createUser: (body) => request('POST', '/admin/users', body),
    updateUser: (id, body) => request('PATCH', `/admin/users/${id}`, body),
    adminAmbulances: () => request('GET', '/ambulances?all=1').then((r) => r.ambulances),
    createAmbulance: (body) => request('POST', '/admin/ambulances', body),
    updateAmbulance: (id, body) => request('PATCH', `/admin/ambulances/${id}`, body),
    adminPoliceUnits: () => request('GET', '/police-units?all=1').then((r) => r.police_units),
    createPoliceUnit: (body) => request('POST', '/admin/police-units', body),
    updatePoliceUnit: (id, body) => request('PATCH', `/admin/police-units/${id}`, body),
    adminHospitals: () => request('GET', '/hospitals?all=1').then((r) => r.hospitals),
    createHospital: (body) => request('POST', '/admin/hospitals', body),
    updateHospital: (id, body) => request('PATCH', `/admin/hospitals/${id}`, body),
    summary: (fromIso) => request('GET', `/admin/reports/summary?from=${encodeURIComponent(fromIso)}`),
    // ---- server mode: training (practice data, nothing sent) or live
    serverMode: () => request('GET', '/admin/mode'),
    setServerMode: (mode, clearPractice = false) => request('PUT', '/admin/mode', { mode, clear_practice: clearPractice }),
    loadPractice: (count) => request('POST', '/admin/practice-incidents', { count }),
    clearPractice: () => request('DELETE', '/admin/practice-incidents'),
    ambulances: () => request('GET', '/ambulances').then((r) => r.ambulances),
    policeUnits: () => request('GET', '/police-units').then((r) => r.police_units),
  };
}
