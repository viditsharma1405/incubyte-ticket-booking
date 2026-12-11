import { ButtonLink } from '../components/ui/Button';

export function ForbiddenPage() {
  return (
    <section className="mx-auto max-w-lg py-16 text-center">
      <p
        aria-hidden="true"
        className="text-outline font-display text-[10rem] leading-none font-black tracking-tight"
      >
        403
      </p>
      <h1 className="font-display text-5xl font-black tracking-tight uppercase">Not authorised</h1>
      <p className="mt-3 text-night-300">
        Staff only. This area is for administrators; if you should be backstage, ask one to let you
        in.
      </p>
      <ButtonLink to="/" className="mt-8">
        Back to events
      </ButtonLink>
    </section>
  );
}
