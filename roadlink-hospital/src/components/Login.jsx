import { useState } from 'react';
import ThemeToggle from './ThemeToggle.jsx';
import Logo from './Logo.jsx';

export default function Login({ onSubmit }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await onSubmit(identifier.trim(), password); } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <main className="login">
      <div className="login__theme"><ThemeToggle /></div>
      <div className="login__brand">
        <Logo part="hospital" className="login__mark" />
        <h1>RoadLink<br />Hospital</h1>
        <p>The emergency department’s arrivals board: who is coming in, how badly hurt, and when.</p>
      </div>
      <form className="login__form ticks" onSubmit={submit}>
        <label>Email or phone
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
        </label>
        <label>Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn--primary btn--wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  );
}
