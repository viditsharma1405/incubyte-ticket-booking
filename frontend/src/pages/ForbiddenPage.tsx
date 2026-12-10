import { ButtonLink } from '../components/ui/Button';

export function ForbiddenPage() {
  return (
    <section className="mx-auto max-w-lg py-16 text-center">
      <p className="text-5xl" aria-hidden="true">
        🔒
      </p>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Not authorised</h1>
      <p className="mt-3 text-slate-600">
        This area is for administrators. If you think you should have access, ask an administrator.
      </p>
      <ButtonLink to="/" className="mt-8">
        Back to events
      </ButtonLink>
    </section>
  );
}
