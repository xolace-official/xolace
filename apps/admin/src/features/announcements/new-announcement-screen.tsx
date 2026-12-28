"use client";

import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/features/content/run-action";
import { KitHeader } from "@/features/kits/kit-header";
import type { Announcement } from "./announcement-draft";
import { AnnouncementForm } from "./announcement-form";

/** `/announcements/new`: writes one and tells everyone (#1320). */
export function NewAnnouncementScreen() {
	const router = useRouter();
	const publish = useMutation(api.admin.announcements.publish);
	// One for as long as the page is open: tried again, it is still published once.
	const [clientId] = useState(() => crypto.randomUUID());

	async function send({ links, text, title }: Announcement) {
		const here = window.location.pathname;
		try {
			await publish({
				clientId,
				facets: links,
				text,
				...(title && { title }),
			});
		} catch (error) {
			toast.error("Couldn't publish it", {
				description:
					error instanceof ConvexError
						? errorMessage(error)
						: "What you wrote is still here. Check your connection and try again.",
			});
			return;
		}
		toast.success("Announcement published");
		if (window.location.pathname === here) {
			router.push("/announcements");
		}
	}

	return (
		<>
			<KitHeader
				from={{ href: "/announcements", label: "Announcements" }}
				title="New announcement"
			/>
			<AnnouncementForm onPublish={send} />
		</>
	);
}
