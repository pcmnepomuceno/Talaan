// "Export my data": POST /api/v1/export, no body. Both formats come back as the server's own text,
// so the JSON backup file is byte for byte what the API sent.
import { request } from "./http";
import { toPhtInput } from "./pht";

export type ExportOptions = { activeOnly: boolean; leaveOutSalary: boolean; leaveOutContacts: boolean };

// Safari may start reading the object URL after click() returns (same as components/calendar.tsx).
const REVOKE_MS = 1000;

const TYPES = { markdown: "text/markdown", json: "application/json" };

function post(format: keyof typeof TYPES, o: ExportOptions) {
  const query = new URLSearchParams({
    format,
    active_only: String(o.activeOnly),
    include_salary: String(!o.leaveOutSalary),
    include_contacts: String(!o.leaveOutContacts),
  });
  return request<string>(`/api/v1/export?${query}`, { method: "POST", text: TYPES[format] });
}

export const exportMarkdown = (o: ExportOptions) => post("markdown", o);
export const exportJson = (o: ExportOptions) => post("json", o);

export function downloadJson(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `talaan-export-${toPhtInput(new Date().toISOString())!.slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
}
