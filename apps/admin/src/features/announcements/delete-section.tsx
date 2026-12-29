"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/features/credits/section";
import { AskDialog, type Question } from "./ask-dialog";

const ASK: Question = {
	act: "Delete for everyone",
	description:
		"It goes from everyone's Xolace chat at once, with its reactions. This can't be undone. This is logged with your name.",
	title: "Delete this for everyone?",
};

/** Last on the page, away from the form: it takes it from everyone, for good. */
export function DeleteSection({ itemId }: { itemId: string }) {
	const router = useRouter();
	const remove = useMutation(api.admin.announcements.remove);
	const [asking, setAsking] = useState(false);
	const [deleting, setDeleting] = useState(false);

	async function act() {
		const here = window.location.pathname;
		setAsking(false);
		setDeleting(true);
		try {
			await remove({ itemId });
		} catch {
			setDeleting(false);
			toast.error("Couldn't delete it", {
				description: "Check your connection and try again.",
			});
			return;
		}
		toast.success("Announcement deleted");
		if (window.location.pathname === here) {
			router.push("/announcements");
		}
	}

	return (
		<Section title="Delete this announcement">
			<p className="text-ink-muted">
				It goes for everyone at once, with its reactions. This can't be undone.
			</p>
			<Button
				className="self-start"
				disabled={deleting}
				onClick={() => setAsking(true)}
				variant="destructive"
			>
				Delete announcement
			</Button>
			<AskDialog
				cancel="Cancel"
				destructive
				onAct={act}
				onOpenChange={setAsking}
				open={asking}
				question={ASK}
			/>
		</Section>
	);
}
