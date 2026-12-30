"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { isAsleep, subscribeAsleep } from "../lib/http";
import { Icon } from "./icon";
import { WakeLink } from "./wake-link";

export const useAsleep = () => useSyncExternalStore(subscribeAsleep, isAsleep, () => false);

// DESIGN.md 6.10, inline error banner. role="alert" announces it when it appears. While the server
// is known to be asleep (a Render hibernate answer, until our API answers again) it also offers the
// wake link, so any error screen can say how to get the server back.
export function Banner({ title, children }: { title: string; children?: ReactNode }) {
  const asleep = useAsleep();
  return (
    <div role="alert" className="flex gap-3 rounded-sm border border-error-border bg-error-bg p-4 text-error-text">
      <Icon name="error" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-body font-semibold">{title}</p>
        {children && <div className="text-caption">{children}</div>}
        {asleep && <WakeLink className="self-start text-caption focus-visible:outline-error-text" />}
      </div>
    </div>
  );
}
