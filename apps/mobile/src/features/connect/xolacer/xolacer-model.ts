import type { api } from "@xolace/backend/api";
import {
	isSpecialty,
	specialtyLabel,
	specialtyListensTo,
} from "@xolace/backend/convex/lib/specialties";
import type { FunctionReturnType } from "convex/server";
import {
	declineCooldownActive,
	declineCooldownNote,
	hasSpoken,
	rateCtaState,
} from "../chat-rules";

import { PROFILE } from "./copy";
import type { XolacerState } from "./xolacer-data";

export type Profile = NonNullable<
	FunctionReturnType<typeof api.xolacerChat.xolacerProfile>
>;

export type ProfileCta =
	| { kind: "self"; note: string }
	| { kind: "open"; label: string; note: string | null }
	| { kind: "cooldown"; label: string; note: string }
	| { kind: "unavailable"; label: string; note: string }
	| { kind: "ask"; label: string; note: string };

export interface ProfileView {
	cta: ProfileCta;
	name: string;
	nameA11y: string;
	note: { title: string; body: string } | null;
	quote: string;
	rate:
		| { kind: "hidden" }
		| { kind: "prompt" }
		| { kind: "rated"; stars: number };
	ratedA11y: string;
	ratedLine: string;
	sinceLine: string;
	tags: string[];
}

function monthYear(timestamp: number, now: number, locale?: string): string {
	const date = new Date(timestamp);
	const sameYear = date.getFullYear() === new Date(now).getFullYear();
	return date.toLocaleDateString(locale, {
		month: "long",
		...(sameYear ? {} : { year: "numeric" }),
	});
}

function ctaOf(p: Profile, now: number): ProfileCta {
	const c = p.conversation;
	if (p.isSelf) {
		return { kind: "self", note: PROFILE.self };
	}
	if (c && c.status !== "closed") {
		const requested = c.status === "requested";
		return {
			kind: "open",
			label: requested ? PROFILE.seeRequest : PROFILE.openChat,
			note: requested ? PROFILE.requestNote(p.displayName) : null,
		};
	}
	const until = c?.retryAvailableAt;
	if (declineCooldownActive(until, now)) {
		return {
			kind: "cooldown",
			label: PROFILE.cooldown,
			note: declineCooldownNote(p.displayName, until, now),
		};
	}
	if (!p.available) {
		return {
			kind: "unavailable",
			label: PROFILE.notTaking,
			note: PROFILE.notTakingNote,
		};
	}
	return { kind: "ask", label: PROFILE.ask, note: PROFILE.askSub };
}

function noteOf(p: Profile, now: number): ProfileView["note"] {
	const c = p.conversation;
	const hasThread = c !== null && c.status !== "closed";
	if (hasThread) {
		return {
			body: c.status === "resting" ? PROFILE.talkedResting : PROFILE.talkedOpen,
			title: PROFILE.talkedBefore,
		};
	}
	if (!(p.available || declineCooldownActive(c?.retryAvailableAt, now))) {
		return {
			body: PROFILE.notRightNow(p.displayName),
			title: PROFILE.notRightNowTitle,
		};
	}
	return null;
}

function rateViewOf(p: Profile): ProfileView["rate"] {
	const rate = rateCtaState(p);
	if (rate === "rated" && p.myRating !== undefined) {
		return { kind: "rated", stars: p.myRating };
	}
	return rate === "prompt" ? { kind: "prompt" } : { kind: "hidden" };
}

export function profileView(
	p: Profile,
	now: number,
	locale?: string
): ProfileView {
	const presence = p.present ? PROFILE.hereNow : PROFILE.repliesInADay;
	const rating =
		p.rating === undefined
			? PROFILE.newXolacer
			: PROFILE.rated(p.rating, p.ratingCount);
	const ratingSpoken =
		p.rating === undefined
			? PROFILE.newXolacer
			: PROFILE.ratingA11y(p.rating, p.ratingCount);
	return {
		cta: ctaOf(p, now),
		name: p.displayName,
		nameA11y: p.present ? PROFILE.nameHereNow(p.displayName) : p.displayName,
		note: noteOf(p, now),
		quote: p.bio,
		rate: rateViewOf(p),
		ratedA11y: `${ratingSpoken}, ${presence}`,
		ratedLine: `${rating} · ${presence}`,
		sinceLine: PROFILE.since(monthYear(p.xolacerSince, now, locale)),
		tags: p.specialties.map(specialtyLabel),
	};
}

export interface XolacerInputs {
	blocking: { open: boolean; pending: boolean };
	locale?: string;
	now: number;
	primer: "gate" | "reference" | null;
	profile: Profile | null | undefined;
	sending: boolean;
	specialty: string | undefined;
}

export function xolacerState(input: XolacerInputs): XolacerState {
	const p = input.profile;
	if (p === undefined) {
		return { phase: "loading" };
	}
	if (p === null) {
		return { phase: "gone" };
	}
	const c = p.conversation;
	return {
		blocking: { ...input.blocking, history: c ? hasSpoken(c) : false },
		id: p.xolacerProfileId,
		isSelf: p.isSelf,
		menu: p.isSelf ? null : { canBlock: c !== null, rate: rateCtaState(p) },
		muted: !p.available,
		others: isSpecialty(input.specialty)
			? specialtyListensTo(input.specialty)
			: null,
		phase: "ready",
		photoUrl: p.photoUrl,
		present: p.present,
		primer: input.primer,
		sending: input.sending,
		view: profileView(p, input.now, input.locale),
	};
}
