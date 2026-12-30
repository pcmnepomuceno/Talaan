"use client";

import { Banner, useAsleep } from "./banner";
import { Button } from "./button";

// A failed fetch: announced banner plus a Retry button (48px tall, so over the 44px minimum).
// While the server is asleep the banner adds the wake link and this line says why.
export function LoadError({ title, onRetry }: { title: string; onRetry: () => void }) {
  const asleep = useAsleep();
  return (
    <Banner title={title}>
      {asleep && <p>The server went to sleep. Wake it, then choose Retry.</p>}
      <Button variant="secondary" onClick={onRetry} className="mt-2">
        Retry
      </Button>
    </Banner>
  );
}
