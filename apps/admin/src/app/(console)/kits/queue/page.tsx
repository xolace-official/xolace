import type { Metadata } from "next";

import { QueueScreen } from "@/features/kits/queue/queue-screen";

export const metadata: Metadata = { title: "Kits queue · Xolace Admin" };

export default function KitsQueuePage() {
	return <QueueScreen />;
}
