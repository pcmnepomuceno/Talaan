import type { Metadata } from "next";
import { RestoreScreen } from "./restore-screen";

export const metadata: Metadata = { title: "Restore from a backup" };

export default function RestorePage() {
  return <RestoreScreen />;
}
