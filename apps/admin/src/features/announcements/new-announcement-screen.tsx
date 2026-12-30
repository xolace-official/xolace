"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { KitHeader } from "@/features/kits/kit-header";
import type { Announcement, Draft } from "./announcement-draft";
import { AnnouncementForm, type FormWords } from "./announcement-form";
import { PushChoice } from "./push-choice";
import { whyNotSent } from "./why-not-sent";

const WHAT_HAPPENS = {
	alone:
		"Everyone on Xolace will see it in Connect. You can edit or delete it later. This is logged with your name.",
	push: "Everyone on Xolace will see it in Connect and get a notification. You can edit or delete it later, but a notification can't be taken back. This is logged with your name.",
};
const wordsFor = (push: boolean): FormWords => ({
	ask: {
		act: "Publish to everyone",
		description: push ? WHAT_HAPPENS.push : WHAT_HAPPENS.alone,
		title: "Publish this to everyone?",
	},
	leave: {
		act: "Leave",
		description: "What you wrote will be lost.",
		title: "Leave without publishing?",
	},
	send: "Publish",
});

/** `/announcements/new`: writes one and tells everyone (#1320). */
export function NewAnnouncementScreen() {
	const router = useRouter();
	const publish = useMutation(api.admin.announcements.publish);
	const { isAuthenticated } = useConvexAuth();
	const canPush = useQuery(
		api.admin.announcements.canPush,
		isAuthenticated ? {} : "skip"
	);
	const [wantsPush, setWantsPush] = useState(true);
	if (canPush === false && wantsPush) {
		// They were told that nobody gets one: chat switched on meanwhile doesn't change it for them.
		setWantsPush(false);
	}
	const push = canPush === true && wantsPush;
	const [draft, setDraft] = useState<Draft>({ text: "", title: "" });
	// One for as long as the page is open: tried again, it is still published once.
	const [clientId] = useState(() => crypto.randomUUID());

	async function send({ links, text, title }: Announcement) {
		const here = window.location.pathname;
		const titled = title ? { title } : {};
		try {
			await publish({ clientId, facets: links, push, text, ...titled });
		} catch (error) {
			toast.error("Couldn't publish it", { description: whyNotSent(error) });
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
			<AnnouncementForm
				canSend={canPush !== undefined}
				draft={draft}
				isChanged={draft.text !== "" || draft.title !== ""}
				onChange={(change) => setDraft((now) => ({ ...now, ...change }))}
				onSend={send}
				options={
					canPush !== undefined && (
						<PushChoice
							canPush={canPush}
							checked={wantsPush}
							onChange={setWantsPush}
						/>
					)
				}
				words={wordsFor(push)}
			/>
		</>
	);
}
