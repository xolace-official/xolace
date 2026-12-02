import type { Metadata } from "next";
import { Suspense } from "react";

import { UserCreditsScreen } from "@/features/credits/user-credits-screen";

export const metadata: Metadata = { title: "User credits · Xolace Admin" };

export default function UserCreditsPage() {
	// The lookup lives in `?user=`, read through nuqs (search params).
	return (
		<Suspense>
			<UserCreditsScreen />
		</Suspense>
	);
}
