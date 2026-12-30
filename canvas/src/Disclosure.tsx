// Something that is folded away behind its name.
import { useId, type ReactNode } from 'react';
import { ChevronRight } from './icons';

export function Disclosure({
  name,
  open,
  onOpenChange,
  className,
  children,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={className}>
      <button
        type="button"
        className="dz-disclosure"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <ChevronRight size={14} aria-hidden="true" />
        {name}
      </button>
      {open && <div id={id}>{children}</div>}
    </section>
  );
}
