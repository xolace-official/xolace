import type { Metadata } from "next";

import { EditAnnouncementScreen } from "@/features/announcements/edit-announcement-screen";

export const metadata: Metadata = {
	title: "Edit announcement · Xolace Admin",
};

export default async function EditAnnouncementPage({
	params,
}: {
	params: Promise<{ itemId: string }>;
}) {
	const { itemId } = await params;
	return <EditAnnouncementScreen itemId={itemId} />;
}
