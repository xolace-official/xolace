import type { Metadata } from "next";

import { FeedbackDetailScreen } from "@/features/feedback/feedback-detail-screen";

export const metadata: Metadata = { title: "Feedback · Xolace Admin" };

export default async function FeedbackItemPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <FeedbackDetailScreen id={id} />;
}
