import type { Metadata } from "next";

import { EscalationDetailScreen } from "@/features/escalations/escalation-detail-screen";

export const metadata: Metadata = { title: "Escalations · Xolace Admin" };

export default async function EscalationPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <EscalationDetailScreen id={id} />;
}
