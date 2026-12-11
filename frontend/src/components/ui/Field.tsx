import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

const control =
  'block w-full rounded-xl border-0 bg-night-900/80 px-3.5 py-2.5 text-night-100 ring-1 ring-inset ' +
  'transition placeholder:text-night-500 focus:bg-night-900 focus:ring-2 focus:ring-inset focus:outline-none ' +
  'disabled:opacity-60 read-only:text-night-300 read-only:focus:ring-1 sm:text-sm';

interface FieldShellProps {
  id: string;
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
  children: (aria: {
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
    className: string;
  }) => ReactNode;
}

export function FieldShell({ id, label, error, hint, children }: FieldShellProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  const ring = error ? 'ring-rose-400/80 focus:ring-rose-400' : 'ring-white/12 focus:ring-spot-400';
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-night-200">
        {label}
      </label>
      {children({
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy,
        className: `${control} ${ring}`,
      })}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-rose-300">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-sm text-night-400">
          {hint}
        </p>
      )}
    </div>
  );
}

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
};

export function TextField({ label, error, hint, id, ...props }: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint}>
      {(aria) => <input id={fieldId} {...aria} {...props} />}
    </FieldShell>
  );
}

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  error?: string | undefined;
  hint?: ReactNode;
};

export function SelectField({ label, error, hint, id, children, ...props }: SelectFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint}>
      {(aria) => (
        <select id={fieldId} {...aria} {...props}>
          {children}
        </select>
      )}
    </FieldShell>
  );
}
