import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { incident, recommendations, withAmbulance } from './fixtures.js';

// The same controllable socket stand-in as app.test.jsx, with emit so presence can be announced.
const sock = vi.hoisted(() => {
  const handlers = {};
  return {
    sent: [],
    fire: (evt, payload) => (handlers[evt] || []).forEach((h) => h(payload)),
    reset() { Object.keys(handlers).forEach((k) => delete handlers[k]); this.sent.length = 0; },
    on: (evt, h) => { (handlers[evt] = handlers[evt] || []).push(h); },
  };
});
vi.mock('socket.io-client', () => ({
  io: () => ({ on: (e, h) => sock.on(e, h), emit: (e, p) => sock.sent.push([e, p]), close: () => {} }),
}));
vi.mock('../src/components/MapView.jsx', async () => {
  const React = await vi.importActual('react');
  return { default: () => React.createElement('div', { 'data-testid': 'map' }) };
});

import App from '../src/App.jsx';

let calls;
let incidents;

function installFetch(routes = {}) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace('/api/v1', '') + u.search;
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    let result;
    if (routes[key]) result = routes[key](body);
    else if (key === 'GET /incidents?status=all&limit=100') result = { incidents };
    else if (key === 'GET /ambulances') result = { ambulances: [] };
    else if (key === 'GET /police-units') result = { police_units: [] };
    else if (/^GET \/incidents\/[^/]+\/recommendations$/.test(key)) result = recommendations();
    else if (/^GET \/incidents\/[^/]+\/timeline$/.test(key)) result = { timeline: [] };
    else if (/^GET \/incidents\/[^/]+\/notes$/.test(key)) result = { notes: [] };
    else result = { error: { code: 'NOT_MOCKED', message: `No mock for ${key}` } };
    const failed = result && result.error;
    return { status: failed ? (result.status || 404) : 200, ok: !failed, json: async () => result };
  }));
}

const signIn = () => sessionStorage.setItem('roadlink.dispatch.session',
  JSON.stringify({ token: 'tok', user: { id: 'u-me', name: 'Dispatcher One', role: 'dispatcher' } }));
const sent = (method, path) => calls.find((c) => c.method === method && c.path === path);
const note = (over = {}) => ({
  id: 'n-1', body: 'Phone the family at 14:00', follow_up: true, created_at: '2026-10-18T08:10:00.000Z',
  done_at: null, author: 'Dispatcher One', done_by: null, ...over,
});

beforeEach(() => {
  sock.reset(); sessionStorage.clear(); localStorage.clear(); incidents = [incident()];
  document.documentElement.removeAttribute('data-theme');
  window.history.replaceState(null, '', '/');
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('dispatcher notes', () => {
  it('lists the notes and adds one marked for follow-up', async () => {
    signIn();
    installFetch({
      'GET /incidents/inc-1/notes': () => ({ notes: [note({ follow_up: false, body: 'Caller says two children in the car' })] }),
      'POST /incidents/inc-1/notes': (b) => ({ notes: [note({ follow_up: false, body: 'Caller says two children in the car' }), note({ id: 'n-2', body: b.body })] }),
    });
    render(<App />);
    const user = userEvent.setup();
    expect(await screen.findByText('Caller says two children in the car')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a note' }));
    await user.type(screen.getByLabelText('New note'), 'Phone the family at 14:00');
    await user.click(screen.getByLabelText('Follow up next shift'));
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(sent('POST', '/incidents/inc-1/notes').body).toEqual({ body: 'Phone the family at 14:00', follow_up: true }));
    expect(await screen.findByText('Phone the family at 14:00')).toBeInTheDocument();
    expect(screen.queryByLabelText('New note')).not.toBeInTheDocument();
  });

  it('ticks off a follow-up', async () => {
    signIn();
    installFetch({
      'GET /incidents/inc-1/notes': () => ({ notes: [note()] }),
      'PATCH /incidents/inc-1/notes/n-1': () => ({ notes: [note({ done_at: '2026-10-18T09:00:00.000Z', done_by: 'Dispatcher One' })] }),
    });
    render(<App />);
    const user = userEvent.setup();
    const row = (await screen.findByText('Phone the family at 14:00')).closest('li');
    await user.click(within(row).getByRole('checkbox'));
    await waitFor(() => expect(sent('PATCH', '/incidents/inc-1/notes/n-1').body).toEqual({ done: true }));
    expect(await within(row).findByText('Done')).toBeInTheDocument();
  });
});

describe('several crews, several hospitals', () => {
  it('sends an additional crew to its own hospital', async () => {
    signIn();
    const extra = { ambulance_id: 'amb-2', plate_number: 'ADX-1002', state: 'en_route', eta_minutes: 7, hospital: null };
    incidents = [withAmbulance('arrived', { victim_count: 3, assignment: { ...withAmbulance('arrived').assignment, extra_ambulances: [extra] } })];
    installFetch({ 'POST /incidents/inc-1/ambulances/amb-2/hospital': () => incidents[0] });
    render(<App />);
    const user = userEvent.setup();
    const pick = await screen.findByLabelText('Hospital for ADX-1002');
    await user.selectOptions(pick, 'h-1');
    await waitFor(() => expect(sent('POST', '/incidents/inc-1/ambulances/amb-2/hospital').body).toEqual({ hospital_id: 'h-1' }));
  });

  it('shows where an additional crew is going', async () => {
    signIn();
    const extra = { ambulance_id: 'amb-2', plate_number: 'ADX-1002', state: 'transporting', hospital: { hospital_id: 'h-2', name: 'Avenues Clinic', bay_reserved: true, state: 'acknowledged' } };
    incidents = [withAmbulance('arrived', { assignment: { ...withAmbulance('arrived').assignment, extra_ambulances: [extra] } })];
    installFetch();
    render(<App />);
    expect(await screen.findByText('to Avenues Clinic, bay ready')).toBeInTheDocument();
  });
});

describe('hospital suggestions', () => {
  it('warns when no suggested hospital has a free trauma bay', async () => {
    signIn();
    incidents = [withAmbulance('assigned')];
    const full = recommendations();
    full.hospitals = full.hospitals.map((h) => ({ ...h, trauma_bays_free: 0, has_capacity: false }));
    installFetch({ 'GET /incidents/inc-1/recommendations': () => full });
    render(<App />);
    expect(await screen.findByTestId('no-free-bay')).toHaveTextContent('Phone ahead');
  });

  it('offers a retry when suggestions fail to load', async () => {
    signIn();
    let fail = true;
    installFetch({
      'GET /incidents/inc-1/recommendations': () => (fail ? { error: { code: 'INTERNAL', message: 'Database unavailable' }, status: 500 } : recommendations()),
    });
    render(<App />);
    const user = userEvent.setup();
    const retry = (await screen.findAllByRole('button', { name: 'Retry' })).find((b) => b.closest('.warn'));
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('ADX-1002')).toBeInTheDocument();
  });
});

describe('the desk', () => {
  it('shows when another dispatcher has the same incident open', async () => {
    signIn();
    installFetch();
    render(<App />);
    await screen.findByTestId('severity-provenance').catch(() => null);
    await screen.findByRole('button', { name: 'Close incident' });
    act(() => sock.fire('presence', { viewers: [{ user_id: 'u-2', name: 'Rudo', incident_id: 'inc-1' }, { user_id: 'u-me', name: 'Dispatcher One', incident_id: 'inc-1' }] }));
    expect(await screen.findByTestId('also-open')).toHaveTextContent('Also open on Rudo');
    expect(screen.getByText(/Open on Rudo/)).toBeInTheDocument();
    expect(sock.sent).toContainEqual(['viewing', 'inc-1']);
  });

  it('shows a training banner on a practice server', async () => {
    signIn();
    installFetch({ 'GET /status': () => ({ status: 'ok', training: true }) });
    render(<App />);
    expect(await screen.findByText(/Training mode: new reports are practice incidents/)).toBeInTheDocument();
  });

  it('follows a switch made on another console at once: the banner goes and comes back', async () => {
    signIn();
    installFetch({ 'GET /status': () => ({ status: 'ok', training: true }) });
    render(<App />);
    expect(await screen.findByText(/Training mode:/)).toBeInTheDocument();
    act(() => sock.fire('mode', { mode: 'live', training: false }));
    await waitFor(() => expect(screen.queryByText(/Training mode:/)).not.toBeInTheDocument());
    expect(screen.getByText('The server is now live: new reports are real.')).toBeInTheDocument();
    act(() => sock.fire('mode', { mode: 'training', training: true }));
    expect(await screen.findByText(/Training mode:/)).toBeInTheDocument();
  });

  it('tags practice incidents, and drops them from the board when they are cleared', async () => {
    signIn();
    incidents = [incident({ id: 'inc-p', reference_number: 'RL-2600099', is_practice: true }), incident({ id: 'inc-r', reference_number: 'RL-2600100' })];
    installFetch();
    render(<App />);
    const practiceRow = await screen.findByRole('button', { name: /RL-2600099, practice/ });
    expect(within(practiceRow).getByText('practice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^RL-2600100,/ })).toBeInTheDocument();
    act(() => sock.fire('incidents:removed', { ids: ['inc-p'], reason: 'practice_cleared' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /RL-2600099/ })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /^RL-2600100,/ })).toBeInTheDocument();
  });

  it('switches between Auto, Light and Dark and remembers the choice', async () => {
    signIn();
    installFetch();
    render(<App />);
    const user = userEvent.setup();
    const colours = await screen.findByRole('group', { name: 'Colours' });
    expect(within(colours).getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(colours).getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('roadlink.theme')).toBe('dark');
    expect(within(colours).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(colours).getByRole('button', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(within(colours).getByRole('button', { name: 'Auto' }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem('roadlink.theme')).toBeNull();
  });

  it('prints a report of the incident', async () => {
    signIn();
    const open = vi.fn(() => ({}));
    vi.stubGlobal('open', open);
    URL.createObjectURL = vi.fn(() => 'blob:report');
    URL.revokeObjectURL = vi.fn();
    installFetch();
    // The report route returns HTML, not JSON; answer it here.
    const json = fetch;
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => (String(url).endsWith('/incidents/inc-1/report')
      ? { ok: true, status: 200, blob: async () => new Blob(['<h1>RL-2600001</h1>'], { type: 'text/html' }) }
      : json(url, opts))));
    render(<App />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Print report' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('blob:report', '_blank', 'noopener'));
  });
});

describe('shift handover and the wall board', () => {
  it('lists the follow-ups and open incidents, and ticks one off', async () => {
    signIn();
    let followups = [{ ...note(), incident_id: 'inc-1', reference_number: 'RL-2600001', status: 'policeNotified', severity: 'serious' }];
    installFetch({
      'GET /analytics/handover': () => ({ generated_at: '2026-10-18T14:00:00.000Z', open: incidents, followups }),
      'PATCH /incidents/inc-1/notes/n-1': () => { followups = []; return { notes: [] }; },
    });
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Handover' }));
    const dialog = await screen.findByRole('dialog', { name: 'Shift handover' });
    expect(await within(dialog).findByText('Phone the family at 14:00')).toBeInTheDocument();
    expect(within(dialog).getByRole('cell', { name: 'ambulance' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent('PATCH', '/incidents/inc-1/notes/n-1').body).toEqual({ done: true }));
    expect(await within(dialog).findByText('No open follow-ups.')).toBeInTheDocument();
  });

  it('moves focus into the handover, keeps Tab inside it, and closes it with Escape', async () => {
    signIn();
    installFetch({ 'GET /analytics/handover': () => ({ generated_at: '2026-10-18T14:00:00.000Z', open: [], followups: [] }) });
    render(<App />);
    const user = userEvent.setup();
    const opener = await screen.findByRole('button', { name: 'Handover' });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Shift handover' });
    await within(dialog).findByText('No open follow-ups.');
    expect(dialog.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 4; i += 1) await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Shift handover' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it('opens the wall board and leaves it with Escape', async () => {
    signIn();
    installFetch();
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Wall view' }));
    const wall = await screen.findByRole('main', { name: 'Wall board' });
    expect(within(wall).getByText('RL-2600001')).toBeInTheDocument();
    expect(window.location.hash).toBe('#wall');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('main', { name: 'Wall board' })).not.toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });
});
