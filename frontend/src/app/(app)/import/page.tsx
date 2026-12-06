import type { Metadata } from "next";
import { ImportScreen } from "./import-screen";

export const metadata: Metadata = { title: "Import applications" };

export default function ImportPage() {
  return <ImportScreen />;
}
