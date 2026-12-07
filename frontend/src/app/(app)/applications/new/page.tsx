import type { Metadata } from "next";
import { ApplicationForm } from "@/components/application-form";
import { listQsFromParams } from "@/lib/api";

export const metadata: Metadata = { title: "Add application", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Keep the list filter and sort on the round trip: list -> Add -> Save/Cancel lands on the same list.
  return <ApplicationForm qs={listQsFromParams(await searchParams)} />;
}
