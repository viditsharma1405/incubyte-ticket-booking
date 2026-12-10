import { ButtonLink } from '../components/ui/Button';

export function NotFoundPage() {
  return (
    <section className="py-16 text-center">
      <h1 className="text-2xl font-bold sm:text-3xl">Page not found</h1>
      <p className="mt-2 text-slate-600">The page you are looking for does not exist.</p>
      <ButtonLink to="/" className="mt-6">
        Back to events
      </ButtonLink>
    </section>
  );
}
