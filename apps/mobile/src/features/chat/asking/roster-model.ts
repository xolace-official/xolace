import {
	SPECIALTIES,
	specialtyLabel,
} from "@xolace/backend/convex/lib/specialties";
import {
	captionOf,
	type Directory,
	type Refusal,
	staying,
	stoppedBy,
} from "./ask-model";
import { ASKING } from "./copy";

const TEXT = ASKING.roster;
/** With one there is nothing to choose between. */
const LEAST_CHIPS = 2;

type Listed = Directory["xolacers"][number];

export interface RosterCard {
	bio: string;
	caption?: string;
	here: boolean;
	id: Listed["xolacerProfileId"];
	/** Nobody can ask them now, whoever they are. */
	muted: boolean;
	name: string;
	photoUrl?: string;
	/** Absent while it can't be known. */
	presence?: string;
	rating: string;
	/** The whole card, as a screen reader says it. */
	spoken: string;
	tags: string;
}

export interface Chip {
	label: string;
	on: boolean;
	/** Null for everyone. */
	slug: string | null;
}

export interface Roster {
	cards: RosterCard[];
	chips: Chip[];
	/** Why they can't ask anyone now. */
	refusal?: Refusal;
}

export interface RosterInput {
	directory: Directory;
	/** What they chose to talk about. */
	filter: string | null;
	now: number;
	offline: boolean;
	/** Who was in the app as the roster opened. They stay first, or cards would move under a thumb. */
	wereHere: ReadonlySet<string>;
	/** They are writing something under the roster. */
	writing?: boolean;
}

export const hereNow = ({ xolacers }: Directory): ReadonlySet<string> =>
	new Set(
		xolacers.filter((x) => x.present).map(({ xolacerProfileId: id }) => id)
	);

export function presenceOf({
	atCapacity = false,
	present,
}: {
	atCapacity?: boolean;
	present: boolean;
}): string {
	if (atCapacity) {
		return TEXT.full;
	}
	return present ? TEXT.hereNow : TEXT.repliesInADay;
}

function chipsOf(xolacers: Listed[], filter: string | null): Chip[] {
	const offered = new Set<string>(xolacers.flatMap((x) => x.specialties));
	if (filter !== null) {
		offered.add(filter);
	}
	if (offered.size < LEAST_CHIPS && filter === null) {
		return [];
	}
	return [
		{ label: TEXT.everyone, on: filter === null, slug: null },
		...SPECIALTIES.filter(({ slug }) => offered.has(slug)).map(
			({ label, slug }) => ({ label, on: filter === slug, slug })
		),
	];
}

function cardOf(x: Listed, { now, offline }: RosterInput): RosterCard {
	const caption = offline ? undefined : captionOf(x.ask, now);
	const presence = offline ? undefined : presenceOf(x);
	const { rating: rated } = x;
	const listensTo = x.specialties.map(specialtyLabel);
	const ratingSpoken =
		rated === undefined
			? TEXT.newXolacer
			: ASKING.page.ratedSpoken(rated, x.ratingCount);
	const who = [x.displayName, presence, ratingSpoken]
		.filter(Boolean)
		.join(", ");
	return {
		bio: x.bio,
		caption: caption?.text,
		here: !offline && x.present,
		id: x.xolacerProfileId,
		muted: !offline && x.atCapacity && x.ask.state === "not_taking",
		name: x.displayName,
		photoUrl: x.photoUrl,
		presence,
		rating: rated === undefined ? TEXT.newXolacer : TEXT.rating(rated),
		spoken: [who, caption?.spoken ?? caption?.text, listensTo.join(", "), x.bio]
			.filter(Boolean)
			.join(". "),
		tags: listensTo.join(" · "),
	};
}

export function rosterOf(input: RosterInput): Roster {
	const { directory, filter, offline, wereHere, writing } = input;
	const { askAnyone, xolacers } = directory;
	const shown = xolacers.filter(
		({ specialties }) =>
			filter === null || (specialties as string[]).includes(filter)
	);
	const first = (x: Listed) => Number(wereHere.has(x.xolacerProfileId));
	const refusal = askAnyone && !offline ? stoppedBy(askAnyone) : undefined;
	return {
		cards: shown
			.sort((a, b) => first(b) - first(a))
			.map((x) => cardOf(x, input)),
		chips: chipsOf(xolacers, filter),
		refusal: refusal && writing ? staying(refusal) : refusal,
	};
}
