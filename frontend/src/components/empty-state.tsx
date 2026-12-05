import type { ReactNode, Ref } from "react";
import { Icon } from "./icon";

// DESIGN.md 6.11. `action` is a Button supplied by the caller. `headingRef` makes the heading a focus target.
export function EmptyState({
  title,
  message,
  action,
  headingRef,
}: {
  title: string;
  message: string;
  action?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="text-text-muted">
        <Icon name="description" size={48} />
      </span>
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-section-title text-text-primary outline-none">
        {title}
      </h2>
      <p className="text-caption text-text-muted">{message}</p>
      {action}
    </div>
  );
}
