/**
 * A soft stage-light cone hanging from the top edge, swinging slowly. The blur sits on the
 * wrapper so the clipped cone gets soft edges. Decorative.
 */
export function Beam({
  className,
  colour,
  delay = '0s',
}: {
  className: string;
  colour: string;
  delay?: string;
}) {
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute blur-2xl ${className}`}>
      <div
        className="h-full w-full origin-top animate-beam opacity-30 mix-blend-screen [clip-path:polygon(42%_0,58%_0,100%_100%,0_100%)]"
        style={{
          animationDelay: delay,
          background: `linear-gradient(to bottom, ${colour}, transparent 85%)`,
        }}
      />
    </div>
  );
}
