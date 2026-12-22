import type { Metadata } from "next";

import { ShelfScreen } from "@/features/kits/shelf-screen";

export const metadata: Metadata = { title: "Kits shelf · Xolace Admin" };

export default function KitsShelfPage() {
	return <ShelfScreen />;
}
