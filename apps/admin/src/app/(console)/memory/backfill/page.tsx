import type { Metadata } from "next";

import { MemoryBackfillScreen } from "@/features/memory/backfill/memory-backfill-screen";

export const metadata: Metadata = { title: "Memory backfill · Xolace Admin" };

export default function MemoryBackfillPage() {
	return <MemoryBackfillScreen />;
}
