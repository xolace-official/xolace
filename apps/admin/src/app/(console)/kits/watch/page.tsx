import type { Metadata } from "next";

import { WatchScreen } from "@/features/kits/watch/watch-screen";

export const metadata: Metadata = { title: "Kit watch · Xolace Admin" };

export default function KitWatchPage() {
	return <WatchScreen />;
}
