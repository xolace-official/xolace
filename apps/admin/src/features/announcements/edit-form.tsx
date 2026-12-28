"use client";

import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import {
	type Announcement,
	announcementOf,
	type Draft,
	draftOf,
	isSame,
} from "./announcement-draft";
import { AnnouncementForm, type FormWords } from "./announcement-form";
import { ChangedMeanwhile, DeletedMeanwhile } from "./meanwhile";
import { whyNotSent } from "./why-not-sent";

export type Published = NonNullable<
	FunctionReturnType<typeof api.admin.announcements.get>
>;

const WORDS: FormWords = {
	ask: {
		act: "Save changes",
		description:
			"People see the new words, marked as edited. Nobody is told again, and it doesn't come back as unread. This is logged with your name.",
		title: "Save these changes?",
	},
	leave: {
		act: "Leave",
		description: "Your changes will be lost.",
		title: "Leave without saving?",
	},
	send: "Save changes",
};

/** Refusals that the page itself then shows, with what to do about it. */
const isShown = (error: unknown) =>
	error instanceof ConvexError &&
	[ERROR_CODES.announcementChanged, ERROR_CODES.announcementDeleted].includes(
		error.data?.code
	);

/**
 * New words for one that is out. They are written over `base`, the words that were there: once
 * someone else changes those, it says so before anything is saved.
 */
export function EditForm({
	current,
	start,
	whenGone,
}: {
	/** As it is now. Null once it is deleted. */
	current: Published | null;
	/** What to start from. */
	start: Published;
	/** In place of the form when it is deleted and nothing was being written. */
	whenGone: ReactNode;
}) {
	const edit = useMutation(api.admin.announcements.edit);
	const [base, setBase] = useState(start);
	const [draft, setDraft] = useState<Draft>(() => draftOf(start));

	const written = announcementOf(draft);
	const isChanged = !isSame(written, base);
	const isBehind = current !== null && current.version !== base.version;
	if (isBehind && (!isChanged || isSame(written, current))) {
		// Nothing of theirs to lose: it goes on from what is there now.
		setBase(current);
		if (!isChanged) {
			setDraft(draftOf(current));
		}
	}

	async function save({ links, text, title }: Announcement) {
		const titled = title ? { title } : {};
		try {
			await edit({
				expectedVersion: base.version,
				facets: links,
				itemId: base.itemId,
				text,
				...titled,
			});
		} catch (error) {
			if (!isShown(error)) {
				toast.error("Couldn't save it", { description: whyNotSent(error) });
			}
			return;
		}
		toast.success("Changes saved");
	}

	if (!(current || isChanged)) {
		return whenGone;
	}
	return (
		<AnnouncementForm
			canSend={isChanged && current !== null && !isBehind}
			draft={draft}
			isChanged={isChanged}
			onChange={(change) => setDraft((now) => ({ ...now, ...change }))}
			onSend={save}
			words={WORDS}
		>
			{current ? null : <DeletedMeanwhile />}
			{current && isBehind ? (
				<ChangedMeanwhile
					now={current}
					onKeepMine={() => setBase(current)}
					onUseTheirs={() => {
						setBase(current);
						setDraft(draftOf(current));
					}}
				/>
			) : null}
		</AnnouncementForm>
	);
}
