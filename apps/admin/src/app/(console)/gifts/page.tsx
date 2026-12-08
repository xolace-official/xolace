import type { Metadata } from "next";
import { Suspense } from "react";

import { GiftLookupScreen } from "@/features/gifts/gift-lookup-screen";

export const metadata: Metadata = { title: "Gifts · Xolace Admin" };

export default function GiftsPage() {
	// The code lives in `?code=`, read through nuqs (search params).
	return (
		<Suspense>
			<GiftLookupScreen />
		</Suspense>
	);
}
