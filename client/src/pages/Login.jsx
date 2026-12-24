import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useLocation, useSearchParams, Navigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getSafeReturnTo, canAccessReturnTo } from '../utils/qrPath';
import { extractErrorMessage } from '../utils/errorMessage';
import Icon from '../components/Icon';

const schema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
});

const ROLE_HOME = {
  EMT: '/scan',
  ADMIN: '/admin/ambulances',
  SUPERVISOR: '/supervisor/actions',
  ASSESSOR_VIEW: '/reports',
};

const FEATURES = [
  { icon: 'shield',   text: 'Role-based access control' },
  { icon: 'clipboard', text: 'Dynamic audit checklists' },
  { icon: 'chart',    text: 'Real-time CQI reporting' },
  { icon: 'alert',    text: 'Corrective action tracking' },
];

export default function Login() {
  const { user, login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const returnTo = getSafeReturnTo(searchParams.get('returnTo'));

  // If already logged in, send straight to the requested page when the user's
  // role can access it (including scanned QR /audit/.../fill links for EMTs).
  // For role mismatches (e.g. ADMIN scanning an EMT checklist), show login so
  // they can switch accounts without creating a redirect loop.
  if (user) {
    if (!returnTo) {
      const redirectTo = ROLE_HOME[user.role] || '/audits';
      return <Navigate to={redirectTo} replace />;
    }
    if (canAccessReturnTo(returnTo, user.role)) {
      return <Navigate to={returnTo} replace />;
    }
  }

  const roleMismatchBanner =
    user && returnTo && !canAccessReturnTo(returnTo, user.role);

  const onSubmit = async (data) => {
    try {
      setLoading(true);
      setError('');
      const loggedInUser = await login(data);
      toast(`Welcome back, ${loggedInUser.name}!`, 'success');
      const from = getSafeReturnTo(location.state?.from?.pathname);
      navigate(returnTo || from || ROLE_HOME[loggedInUser.role] || '/audits', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Login failed. Check your credentials.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      {/* ── Brand panel ── */}
      <div className="login-brand">
        <div className="login-brand-content anim-fade-up">
          <div className="login-logo" aria-hidden>
            <Icon name="ambulance" size={30} strokeWidth={1.8} />
          </div>
          <h1>AmbulanceQR</h1>
          <p>Audit Management System</p>

          <div className="login-features">
            {FEATURES.map((f, i) => (
              <div key={f.text} className={`login-feature anim-fade-up anim-delay-${i + 1}`}>
                <span className="login-feature-icon" aria-hidden>
                  <Icon name={f.icon} size={16} />
                </span>
                <span>{f.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Form panel ── */}
      <div className="login-form-side">
        <div className="anim-slide-right" style={{ width: '100%', maxWidth: 420 }}>
          <div className="login-card">
            <div style={{ marginBottom: '1.6rem' }}>
              <div className="section-label" style={{ marginBottom: '.35rem' }}>Welcome back</div>
              <h2>Sign In</h2>
              <p style={{ color: 'var(--slate-500)', fontSize: '.875rem', margin: 0 }}>
                Enter your credentials to continue
              </p>
            </div>

            {roleMismatchBanner && (
              <div
                role="status"
                style={{
                  display: 'flex', alignItems: 'flex-start', gap: '.5rem',
                  padding: '.65rem .8rem', marginBottom: '1rem', borderRadius: 10,
                  background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e',
                  fontSize: '.8rem', lineHeight: 1.4,
                }}
              >
                <Icon name="alert" size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  You are signed in as <strong>{user.name}</strong> ({user.role.replace('_', ' ')}). Sign in with an authorized account (e.g., EMT for checklists) to continue.
                </span>
              </div>
            )}

            {error && (
              <div className="login-error anim-fade-in" role="alert">
                <Icon name="alert" size={16} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate>
              <div className="login-field">
                <label htmlFor="login-email">Email address</label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className={`login-input ${errors.email ? 'login-input--error' : ''}`}
                  {...register('email')}
                />
                {errors.email && (
                  <p style={{ color: '#be123c', fontSize: '.78rem', marginTop: '.3rem', marginBottom: 0 }}>
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div className="login-field" style={{ marginBottom: '1.4rem' }}>
                <label htmlFor="login-password">Password</label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className={`login-input ${errors.password ? 'login-input--error' : ''}`}
                  {...register('password')}
                />
                {errors.password && (
                  <p style={{ color: '#be123c', fontSize: '.78rem', marginTop: '.3rem', marginBottom: 0 }}>
                    {errors.password.message}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-hero login-submit"
              >
                {loading ? (
                  <>
                    <span className="spinner-border spinner-border-sm" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign In
                    <Icon name="arrowRight" size={17} />
                  </>
                )}
              </button>
            </form>

            <p style={{ textAlign: 'center', color: 'var(--slate-500)', fontSize: '.78rem', marginTop: '1.25rem', marginBottom: 0 }}>
              Contact your administrator to get an account
            </p>
          </div>

          {/* Demo credentials — shown only in development builds */}
          {import.meta.env.DEV && (
            <div className="login-demo">
              <strong style={{ color: 'var(--primary)' }}>Dev demo accounts</strong>
              <div style={{ marginTop: '.35rem' }}>
                <div>Admin: admin@ambuqr.com</div>
                <div>Supervisor: sup.ali@ambuqr.com / sup.nisa@ambuqr.com</div>
                <div>EMT: emt.karim@ambuqr.com / emt.farid@ambuqr.com / emt.layla@ambuqr.com</div>
                <div>Assessor: assessor@ambuqr.com</div>
                <div style={{ color: 'var(--slate-500)', marginTop: '.25rem' }}>
                  See <code>server/src/seed.js</code> for local seeded passwords.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
