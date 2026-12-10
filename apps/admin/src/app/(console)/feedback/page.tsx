import type { Metadata } from "next";
import { Suspense } from "react";

import { FeedbackScreen } from "@/features/feedback/feedback-screen";

export const metadata: Metadata = { title: "Feedback · Xolace Admin" };

export default function FeedbackPage() {
	// The filters live in `?kind=` and `?status=`, read through nuqs (search params).
	return (
		<Suspense>
			<FeedbackScreen />
		</Suspense>
	);
}
