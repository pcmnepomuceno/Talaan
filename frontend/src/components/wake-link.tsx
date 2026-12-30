// Opens the backend's health page in a new tab so the visitor's own browser wakes the sleeping
// server. /wake is answered by proxy.ts with a redirect to BACKEND_URL; the target is fixed.
export function WakeLink({ className = "" }: { className?: string }) {
  return (
    <a
      href="/wake"
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 min-w-11 items-center text-body-medium underline ${className}`}
    >
      Wake the server<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
