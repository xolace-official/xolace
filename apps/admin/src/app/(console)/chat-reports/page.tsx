import type { Metadata } from "next";

import { ChatReportsScreen } from "@/features/chat-reports/chat-reports-screen";

export const metadata: Metadata = { title: "Chat reports · Xolace Admin" };

export default function ChatReportsPage() {
	return <ChatReportsScreen />;
}
