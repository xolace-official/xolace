import type { Metadata } from "next";

import { PieceUsageScreen } from "@/features/credits/piece-usage-screen";

export const metadata: Metadata = { title: "Piece usage · Xolace Admin" };

export default function PieceUsagePage() {
	return <PieceUsageScreen />;
}
