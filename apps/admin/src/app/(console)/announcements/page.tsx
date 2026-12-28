import type { Metadata } from "next";

import { AnnouncementsScreen } from "@/features/announcements/announcements-screen";

export const metadata: Metadata = { title: "Announcements · Xolace Admin" };

export default function AnnouncementsPage() {
	return <AnnouncementsScreen />;
}
