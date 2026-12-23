import type { Metadata } from "next";

import { KitsScreen } from "@/features/kits/all/kits-screen";

export const metadata: Metadata = { title: "Kits · Xolace Admin" };

export default function KitsPage() {
	return <KitsScreen />;
}
