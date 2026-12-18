import type { Metadata } from "next";
import { Suspense } from "react";

import { EscalationsScreen } from "@/features/escalations/escalations-screen";

export const metadata: Metadata = { title: "Escalations · Xolace Admin" };

export default function EscalationsPage() {
	// The filter lives in `?review=`, read through nuqs (search params).
	return (
		<Suspense>
			<EscalationsScreen />
		</Suspense>
	);
}
