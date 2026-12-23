import type { Metadata } from "next";

import { ReportsScreen } from "@/features/kits/reports/reports-screen";

export const metadata: Metadata = { title: "Kit reports · Xolace Admin" };

export default function KitReportsPage() {
	return <ReportsScreen />;
}
