import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { errorMessage, fieldErrors, onlyFieldErrors } from '../../lib/errors';
import { AuthCard, type AuthPitch } from './AuthCard';

const FIELDS = ['name', 'email', 'password'] as const;
type Errors = Partial<Record<(typeof FIELDS)[number], string>>;

// Light client-side checks for quick feedback; the server validates everything again.
function validate(name: string, email: string, password: string): Errors {
  const errors: Errors = {};
  if (!name.trim()) errors.name = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (password.length < 8) errors.password = 'Use at least 8 characters.';
  return errors;
}

const PITCH: AuthPitch = {
  eyebrow: 'Guest list',
  headline: 'First time?',
  outline: "Front row's this way.",
  points: [
    "Name, email, password. That's the whole form.",
    'Gigs, match days, opening nights and summits, all on one board.',
    'Pick your seats, hit book, and they are yours.',
  ],
  stub: 'Guest pass',
};

export function RegisterPage() {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validate(name, email, password);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    setServerError(null);
    try {
      // On success GuestOnly redirects to the events page.
      await register(name.trim(), email.trim(), password);
    } catch (error) {
      setErrors(fieldErrors(error));
      setServerError(onlyFieldErrors(error, FIELDS) ? null : errorMessage(error));
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title="Get on the list"
      subtitle="Takes under a minute. Then you're booking, not just scrolling."
      pitch={PITCH}
      footer={
        <>
          Already have an account?{' '}
          <Link
            to="/login"
            className="font-semibold text-spot-300 underline-offset-4 hover:underline"
          >
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-6">
        {serverError && <Alert>{serverError}</Alert>}
        <TextField
          label="Name"
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
        />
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
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          hint="At least 8 characters. Make it one your group chat couldn't guess."
        />
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={submitting}
          loadingLabel="Setting you up…"
        >
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}
