import { useState, type FormEvent } from 'react';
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
  points: [
    'Your tickets are waiting in My bookings.',
    'New dates land on the board all the time. Catch them first.',
    'Plans changed? Cancel straight from your bookings.',
  ],
  stub: 'Welcome back',
};

interface Errors {
  email?: string;
  password?: string;
}

export function LoginPage() {
  const { state, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const notice = state.status === 'anonymous' ? state.notice : undefined;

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
    </AuthCard>
  );
}
