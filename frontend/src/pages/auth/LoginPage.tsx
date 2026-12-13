import { useEffect, useState, type FormEvent } from 'react';
import { getDemoOptions } from '../../api/auth';
import { Link } from 'react-router';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { errorMessage } from '../../lib/errors';
import { AuthCard, type AuthPitch } from './AuthCard';

const PITCH: AuthPitch = {
  eyebrow: "Members' entrance",
  headline: 'Back for',
  outline: 'the encore?',
};

interface Errors {
  email?: string;
  password?: string;
}

export function LoginPage() {
  const { state, login, demoAdminLogin } = useAuth();
  const [demoOffered, setDemoOffered] = useState(false);
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const notice = state.status === 'anonymous' ? state.notice : undefined;

  // ADR-030: the server says whether to offer the demo admin button; any failure hides it.
  useEffect(() => {
    let active = true;
    getDemoOptions()
      .then((options) => {
        if (active) setDemoOffered(options?.adminLogin === true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handleDemoAdmin() {
    setDemoSubmitting(true);
    setServerError(null);
    try {
      await demoAdminLogin();
    } catch (error) {
      setServerError(errorMessage(error));
      setDemoSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {};
    if (!email.trim()) found.email = 'Enter your email.';
    if (!password) found.password = 'Enter your password.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    setServerError(null);
    try {
      // On success GuestOnly redirects to the page the visitor asked for.
      await login(email.trim(), password);
    } catch (error) {
      setServerError(errorMessage(error));
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title="Log in"
      subtitle="Good to see you again. Sign in and pick up where you left off."
      pitch={PITCH}
      footer={
        <>
          New here?{' '}
          <Link
            to="/register"
            className="font-semibold text-spot-300 underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-6">
        {(serverError ?? notice) && <Alert>{serverError ?? notice}</Alert>}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={submitting}
          loadingLabel="Logging in…"
        >
          Log in
        </Button>
      </form>
      {demoOffered && (
        <div className="mt-6 border-t border-white/10 pt-6">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full"
            onClick={() => void handleDemoAdmin()}
            loading={demoSubmitting}
            loadingLabel="Opening the admin view…"
            disabled={submitting}
          >
            Continue as demo admin
          </Button>
          <p className="mt-2 text-center text-xs text-night-300">
            For evaluators: a shared demo account, so anyone can change its events.
          </p>
        </div>
      )}
    </AuthCard>
  );
}
