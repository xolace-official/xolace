import type { Metadata } from "next";

import { MemoryCostScreen } from "@/features/credits/memory-cost-screen";

export const metadata: Metadata = { title: "Memory cost · Xolace Admin" };

export default function MemoryCostPage() {
	return <MemoryCostScreen />;
}
