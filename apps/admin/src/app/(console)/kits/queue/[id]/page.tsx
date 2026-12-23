import type { Metadata } from "next";

import { ReviewScreen } from "@/features/kits/queue/review-screen";

export const metadata: Metadata = { title: "Kit review · Xolace Admin" };

export default async function KitReviewPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <ReviewScreen id={id} />;
}
