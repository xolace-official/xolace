import type { Metadata } from "next";

import { ReportScreen } from "@/features/kits/reports/report-screen";

export const metadata: Metadata = { title: "Kit report · Xolace Admin" };

export default async function KitReportPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <ReportScreen id={id} />;
}
