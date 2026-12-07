import type { Metadata } from "next";
import { listQsFromParams } from "@/lib/api";
import { EditScreen } from "./edit-screen";

export const metadata: Metadata = { title: "Edit application", robots: { index: false } };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // Keep the list filter and sort on the round trip: detail -> Edit -> Back -> Back lands on the same list.
  return <EditScreen id={id} qs={listQsFromParams(await searchParams)} />;
}
