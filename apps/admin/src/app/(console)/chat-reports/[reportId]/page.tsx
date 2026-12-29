import type { Metadata } from "next";

import { ReportScreen } from "@/features/chat-reports/report-screen";

export const metadata: Metadata = { title: "Chat report · Xolace Admin" };

export default async function ChatReportPage({
	params,
}: {
	params: Promise<{ reportId: string }>;
}) {
	const { reportId } = await params;
	// Each report opened is a visit of its own, which is logged.
	return <ReportScreen key={reportId} reportId={reportId} />;
}
