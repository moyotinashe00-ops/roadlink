import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { incident } from './fixtures.js';

const sock = vi.hoisted(() => {
  const handlers = {};
  return { handlers, fire: (e, p) => (handlers[e] || []).forEach((h) => h(p)) };
});
vi.mock('socket.io-client', () => ({ io: () => ({ on: (e, h) => { (sock.handlers[e] ||= []).push(h); }, close: () => {} }) }));

import App from '../src/App.jsx';

const HOSP = { id: 'h1', name: 'Harare Central Hospital', trauma_bays_total: 6, trauma_bays_free: 3, capacity_updated_at: new Date().toISOString() };
const USER = { id: 'u1', name: 'Harare Central ED Desk', role: 'hospital', hospital_id: 'h1' };

function serve({ incidents = [], training = false } = {}) {
  globalThis.fetch = vi.fn(async (url) => {
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url === 'http://localhost:3000/api/v1/status') return ok(training ? { status: 'ok', training: true } : { status: 'ok' });
    const path = url.replace('http://localhost:3000/api/v1', '');
    if (path === '/auth/login') return ok({ token: 'tok', user: USER });
    if (path.startsWith('/incidents?')) return ok({ incidents });
    if (path === '/hospitals') return ok({ hospitals: [HOSP] });
    if (/^\/incidents\/[^/]+\/timeline$/.test(path)) return ok({ timeline: [{ id: 1, event: 'dispatch_note_added', actor_name: 'Dispatcher One', created_at: new Date().toISOString() }] });
    return { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: path } }) };
  });
}

async function signIn(user) {
  render(<App />);
  await user.type(screen.getByLabelText(/email or phone/i), 'hospital2@roadlink.zw');
  await user.type(screen.getByLabelText(/password/i), 'secret');
  await user.click(screen.getByRole('button', { name: /sign in/i }));
}

beforeEach(() => { for (const k of Object.keys(sock.handlers)) delete sock.handlers[k]; sessionStorage.clear(); localStorage.clear(); document.documentElement.removeAttribute('data-theme'); });

describe('round 3 on the hospital board', () => {
  it('shows a training banner on a practice server', async () => {
    serve({ training: true });
    await signIn(userEvent.setup());
    expect(await screen.findByText(/Training mode: new patients are practice only/)).toBeInTheDocument();
  });

  it('follows a switch to live and back without a reload', async () => {
    serve({ training: true });
    await signIn(userEvent.setup());
    expect(await screen.findByText(/Training mode:/)).toBeInTheDocument();
    act(() => sock.fire('mode', { mode: 'live', training: false }));
    await waitFor(() => expect(screen.queryByText(/Training mode:/)).not.toBeInTheDocument());
    expect(screen.getByText('The server is now live: incoming patients are real.')).toBeInTheDocument();
    act(() => sock.fire('mode', { mode: 'training', training: true }));
    expect(await screen.findByText(/Training mode:/)).toBeInTheDocument();
  });

  it('tags a practice patient and drops it when practice incidents are deleted', async () => {
    serve({ training: true, incidents: [incident({ id: 'p1', reference_number: 'RL-2600777', is_practice: true }), incident({ id: 'r1', reference_number: 'RL-2600778' })] });
    await signIn(userEvent.setup());
    const ref = await screen.findByText('RL-2600777');
    expect(ref).toHaveTextContent('practice');
    expect(screen.getByText('RL-2600778')).not.toHaveTextContent('practice');
    act(() => sock.fire('incidents:removed', { ids: ['p1'], reason: 'practice_cleared' }));
    await waitFor(() => expect(screen.queryByText('RL-2600777')).not.toBeInTheDocument());
    expect(screen.getByText('RL-2600778')).toBeInTheDocument();
  });

  it('has no training banner on a real server', async () => {
    serve();
    await signIn(userEvent.setup());
    await screen.findByText('Harare Central Hospital');
    expect(screen.queryByText(/Training mode/)).not.toBeInTheDocument();
  });

  it('switches to the night colours', async () => {
    serve();
    const user = userEvent.setup();
    await signIn(user);
    await user.click(await screen.findByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('roadlink.theme')).toBe('dark');
  });

  it('says when the patient is one of several from the same crash', async () => {
    serve({ incidents: [incident({ hospital: { role: 'additional' } })] });
    await signIn(userEvent.setup());
    expect(await screen.findByTestId('additional-crew')).toHaveTextContent('One of several patients');
    expect(screen.getByText('Hurt at the scene')).toBeInTheDocument();
  });

  it('opens the timeline with focus inside, names note events, and closes on Escape', async () => {
    serve({ incidents: [incident()] });
    const user = userEvent.setup();
    await signIn(user);
    const opener = await screen.findByRole('button', { name: 'Timeline' });
    await user.click(opener);
    const drawer = await screen.findByRole('dialog', { name: /Timeline for/ });
    expect(await screen.findByText('Dispatcher added a note')).toBeInTheDocument();
    expect(drawer.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Timeline for/ })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });
});
