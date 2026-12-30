interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
  label?: string;
  id?: string;
}

/** Site-wide boolean control. Settings writes stay disabled until the server answers. */
export function Toggle({ checked, onChange, disabled, title, label, id }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40 disabled:pointer-events-none ${
        checked ? 'bg-[var(--accent)] border-[var(--accent)]' : 'bg-[var(--surface-2)] border-[var(--rule)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`block h-3.5 w-3.5 rounded-full shadow-xs transition-transform ${
          checked ? 'bg-[var(--btn-primary-ink)]' : 'bg-[var(--ink)]'
        } ${checked ? 'translate-x-[18px]' : 'translate-x-[3px]'}`}
      />
    </button>
  );
}
