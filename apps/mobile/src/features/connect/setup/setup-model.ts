import {
	MAX_SPECIALTIES,
	SPECIALTIES,
} from "@xolace/backend/convex/lib/specialties";
import { XOLACER_BIO_MAX_CHARS } from "@xolace/backend/shared";
import { SETUP } from "./copy";

export const BIO_WARN_AT = 20;

export interface SetupDraft {
	bio: string;
	displayName: string;
	photoUrl?: string;
	specialties: readonly string[];
}

export type StepId = "photo" | "name" | "bio" | "specialties" | "review";

interface Step {
	description: string;
	id: StepId;
	missing: string;
	title: string;
}

export const SETUP_STEPS: readonly Step[] = [
	{
		description: "A face makes it easier for someone to reach out.",
		id: "photo",
		missing: "add a photo",
		title: "Add a photo",
	},
	{
		description: "First name or a nickname: whatever you answer to.",
		id: "name",
		missing: "add a name",
		title: "What should people call you?",
	},
	{
		description: "A line or two. What you’re here for, not a résumé.",
		id: "bio",
		missing: "write a short bio",
		title: "Say a little about you",
	},
	{
		description: "Pick up to four. People can filter the roster by these.",
		id: "specialties",
		missing: "pick what you’re here for",
		title: "What you’re here for",
	},
	{
		description: "Your real name and contact details are never shown.",
		id: "review",
		missing: "finish the steps above",
		title: "This is what people see",
	},
];

export const LAST_STEP = SETUP_STEPS.length - 1;

export function isStepComplete(id: StepId, draft: SetupDraft): boolean {
	switch (id) {
		case "photo":
			return Boolean(draft.photoUrl);
		case "name":
			return draft.displayName.trim().length > 0;
		case "bio":
			return (
				draft.bio.trim().length > 0 && draft.bio.length <= XOLACER_BIO_MAX_CHARS
			);
		case "specialties":
			return draft.specialties.length > 0;
		default:
			return true;
	}
}

export function blockingStep(draft: SetupDraft): Step | null {
	return SETUP_STEPS.find((s) => !isStepComplete(s.id, draft)) ?? null;
}

export function progressLine(draft: SetupDraft): {
	text: string;
	ready: boolean;
} {
	const blocking = blockingStep(draft);
	if (!blocking) {
		return { ready: true, text: SETUP.ready };
	}
	const done = SETUP_STEPS.filter((s) => isStepComplete(s.id, draft)).length;
	return {
		ready: false,
		text: SETUP.progress(done, SETUP_STEPS.length, blocking.missing),
	};
}

export function resumeStep(draft: SetupDraft): number {
	const blocking = blockingStep(draft);
	return blocking ? SETUP_STEPS.indexOf(blocking) : LAST_STEP;
}

/** Something here isn't on their saved page yet. */
export const isChanged = (
	draft: SetupDraft,
	saved: Partial<Pick<SetupDraft, "bio" | "displayName" | "specialties">>
): boolean =>
	draft.bio !== (saved.bio ?? "") ||
	draft.displayName !== (saved.displayName ?? "") ||
	[...draft.specialties].sort().join() !==
		[...(saved.specialties ?? [])].sort().join();

export function toggleSpecialty(
	picked: readonly string[],
	slug: string
): readonly string[] {
	if (picked.includes(slug)) {
		return picked.filter((s) => s !== slug);
	}
	return picked.length >= MAX_SPECIALTIES ? picked : [...picked, slug];
}

export function chipLabel(slug: string): string {
	return SPECIALTIES.find((s) => s.slug === slug)?.label ?? slug;
}
