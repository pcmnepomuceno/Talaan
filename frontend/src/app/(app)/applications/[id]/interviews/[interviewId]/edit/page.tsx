import type { Metadata } from "next";
import { listQsFromParams } from "@/lib/api";
import { EditInterviewScreen } from "./edit-screen";

export const metadata: Metadata = { title: "Edit interview", robots: { index: false } };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; interviewId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id, interviewId } = await params;
  return <EditInterviewScreen id={id} interviewId={interviewId} qs={listQsFromParams(await searchParams)} />;
}
