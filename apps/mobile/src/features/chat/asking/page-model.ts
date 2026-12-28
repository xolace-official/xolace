import { specialtyLabel } from "@xolace/backend/convex/lib/specialties";
import type { Page } from "./ask-model";
import { ASKING } from "./copy";
import { presenceOf } from "./roster-model";

export interface PageView {
	bio: string;
	/** In the app right now. */
	here: boolean;
	id: Page["xolacerProfileId"];
	/** Rating and presence. */
	line: string;
	name: string;
	photoUrl?: string;
	since: string;
	spokenLine: string;
	tags: string[];
	who: string;
}

function monthOf(time: number, now: number): string {
	const date = new Date(time);
	const thisYear = date.getFullYear() === new Date(now).getFullYear();
	return date.toLocaleDateString(undefined, {
		month: "long",
		...(thisYear ? {} : { year: "numeric" }),
	});
}

export function pageView(
	page: Page,
	{ now, offline }: { now: number; offline: boolean }
): PageView {
	const { displayName: name, rating, ratingCount } = page;
	const text = ASKING.page;
	const isNew = ASKING.roster.newXolacer;
	// Who is in the app is for others: nobody is told it of themself.
	const presence = offline || page.isSelf ? [] : [presenceOf(page)];
	const rated = rating === undefined ? isNew : text.rated(rating, ratingCount);
	const spoken =
		rating === undefined ? isNew : text.ratedSpoken(rating, ratingCount);
	return {
		bio: page.bio,
		here: !offline && page.present,
		id: page.xolacerProfileId,
		line: [rated, ...presence].join(" · "),
		name,
		photoUrl: page.photoUrl,
		since: text.since(monthOf(page.xolacerSince, now)),
		spokenLine: [spoken, ...presence].join(", "),
		tags: page.specialties.map(specialtyLabel),
		who: text.who(name),
	};
}
