import type { Metadata } from "next";

import { FlaggedScreen } from "@/features/credits/flagged-screen";

export const metadata: Metadata = {
	title: "Flagged for refunds · Xolace Admin",
};

export default function FlaggedPage() {
	return <FlaggedScreen />;
}
