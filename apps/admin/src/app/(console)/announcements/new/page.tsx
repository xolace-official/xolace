import type { Metadata } from "next";

import { NewAnnouncementScreen } from "@/features/announcements/new-announcement-screen";

export const metadata: Metadata = { title: "New announcement · Xolace Admin" };

export default function NewAnnouncementPage() {
	return <NewAnnouncementScreen />;
}
