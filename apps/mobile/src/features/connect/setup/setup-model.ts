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

type Words = Pick<SetupDraft, "bio" | "displayName" | "specialties">;

/** What isn't on their saved page yet, each with what the page said when they changed it. */
export type Unsaved = {
	readonly [Field in keyof Words]?: {
		readonly now: Words[Field];
		readonly was: string;
	};
};

/** What the page says there, to compare: it is saved without the spaces around it. */
const saidIn = (page: Partial<Words>, field: keyof Words): string =>
	field === "specialties"
		? [...(page.specialties ?? [])].sort().join()
		: (page[field] ?? "").trim();

export function unsavedIn(
	draft: SetupDraft,
	saved: Partial<Words>
): Unsaved | undefined {
	const changed = (["bio", "displayName", "specialties"] as const).filter(
		(field) => saidIn(draft, field) !== saidIn(saved, field)
	);
	return changed.length > 0
		? Object.fromEntries(
				changed.map((field) => [
					field,
					{ now: draft[field], was: saidIn(saved, field) },
				])
			)
		: undefined;
}

/** What of it to give back. A field saved again since, on another phone say, is newer. */
export function stillUnsaved(
	unsaved: Unsaved | undefined,
	saved: Partial<Words>
): Partial<Words> {
	const { bio, displayName, specialties } = unsaved ?? {};
	return {
		bio: bio?.was === saidIn(saved, "bio") ? bio.now : undefined,
		displayName:
			displayName?.was === saidIn(saved, "displayName")
				? displayName.now
				: undefined,
		specialties:
			specialties?.was === saidIn(saved, "specialties")
				? specialties.now
				: undefined,
	};
}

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
