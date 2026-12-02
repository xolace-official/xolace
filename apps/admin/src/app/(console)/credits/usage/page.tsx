import type { Metadata } from "next";

import { UsageScreen } from "@/features/credits/usage-screen";

export const metadata: Metadata = { title: "Talk usage · Xolace Admin" };

export default function UsagePage() {
	return <UsageScreen />;
}
