import { ButtonLink } from '../components/ui/Button';

export function NotFoundPage() {
  return (
    <section className="py-16 text-center">
      <p
        aria-hidden="true"
        className="text-outline font-display text-[10rem] leading-none font-black tracking-tight"
      >
        404
      </p>
      <h1 className="font-display text-5xl font-black tracking-tight uppercase">Page not found</h1>
      <p className="mt-3 text-night-300">
        Wrong door. This page doesn't exist, but the show goes on.
      </p>
      <ButtonLink to="/" className="mt-8">
        Back to events
      </ButtonLink>
    </section>
  );
}
