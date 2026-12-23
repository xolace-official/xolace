import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { HOUR_MS, MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { useAppStore } from "@/store/store";
import type { Domain, EndLetters, KindlingPitch } from "./session-end-data";
import {
	endLetterOffer,
	type NextInput,
	pitchAllowed,
	type SafeguardFields,
} from "./session-end-model";
import { type ListenerMatch, useListenerMatch } from "./use-listener-match";

export interface EndUpsell {
	domain: Domain;
	stretchStartedAt: number;
}

export interface NextStep {
	listener: ListenerMatch;
	pitch: KindlingPitch | null;
	slot: Omit<NextInput, "late" | "step">;
	unlock: readonly Domain[] | null;
	upsell: EndUpsell | null;
}

const SLOT_WAIT_MS = 2000;

interface SessionUnlock {
	domains: Domain[];
	seenAt?: number;
}

type Week = FunctionReturnType<typeof api.paths.week.get>;

/** Holds the last week that had a pitch, so one on screen keeps its words. */
function usePitch(week: Week | undefined): KindlingPitch | null {
	const [shut, setShut] = useState<Exclude<Week, { status: "open" }>>();
	if (week && week.status !== "open" && week !== shut) {
		setShut(week);
	}
	if (!shut) {
		return null;
	}
	return {
		buyingMakesOne: shut.buyingMakesOne,
		nextFree:
			shut.status === "used" && week?.status !== "open"
				? { at: shut.nextFreeAt, now: shut.now }
				: null,
	};
}

function useHeld<T>(live: T | null | undefined): T | null | undefined {
	const [held, setHeld] = useState<{ value: T | null } | null>(null);
	if (held === null && live !== undefined) {
		setHeld({ value: live });
	}
	return held === null ? live : held.value;
}

export function useNextStep(
	sessionId: Id<"sessions"> | null,
	session:
		| (SafeguardFields & {
				domainUnlock?: SessionUnlock;
				kindlingSettingUpAt?: number;
				state: string;
		  })
		| null
		| undefined,
	letters: EndLetters
): NextStep {
	const listener = useListenerMatch(sessionId);
	const [waitedOut, setWaitedOut] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that stops waiting for the next step.
	useEffect(() => {
		const timer = setTimeout(() => setWaitedOut(true), SLOT_WAIT_MS);
		return () => clearTimeout(timer);
	}, []);
	const { status, isPlus } = usePlusEntitlement();
	const qualifies = useQuery(
		api.paths.isKindlingQualifyingSession,
		sessionId ? { sessionId } : "skip"
	);
	// Make's pause turns over with the UTC month; the offer's cooldowns by the hour.
	const now = useQueryNow(HOUR_MS);
	const active = useStableQuery(
		api.paths.getActive,
		sessionId ? { now, withFree: true, withRead: true, withTry: true } : "skip"
	);
	// By the minute: the pitch may promise a kindling only from the moment buying
	// Plus makes one.
	const minute = useQueryNow(MINUTE_MS);
	const week = useStableQuery(
		api.paths.week.get,
		sessionId && status === "free" ? { now: minute } : "skip"
	);
	const pitch = usePitch(week);
	// The exit doesn't wait for the server to end the session. Past the wait, the
	// rest decides: an unended session must not count as one that doesn't qualify.
	const ending = !waitedOut && !!session && session.state !== "completed";
	// Not held: the mark clearing with no kindling means none is coming. When one
	// is, the server saves it and clears the mark in one transaction, and Convex
	// hands the app both at once, so nothing shows in between.
	const settingUp = session?.kindlingSettingUpAt !== undefined;
	const kindlingReady = !!active && active.sessionId === sessionId;
	const weekUnknown = week === undefined && !(settingUp || kindlingReady);
	// Without Plus, any of these would show as the pitch for a kindling.
	const kindlingUnknown =
		sessionId !== null &&
		status === "free" &&
		(active === undefined || weekUnknown || ending);
	const context = useStableQuery(api.plusOffers.offerContext, { now });
	const lastDismissedAt = useAppStore(
		(s) => s.plusOfferLastDismissedAt.session_close
	);
	const dismissalCount = useAppStore((s) => s.plusOfferDismissalCount);
	const fullStopSince = useAppStore((s) => s.plusOfferFullStopAt);
	const shownSessionId = useAppStore((s) => s.plusOfferShownSessionId);
	const upsellLive = useQuery(
		api.compounding.upsell.get,
		sessionId && status === "free" ? { now, sessionId } : "skip"
	);
	const upsell = useHeld(sessionId === null || isPlus ? null : upsellLive);
	const unseenUnlock =
		session?.domainUnlock && session.domainUnlock.seenAt === undefined
			? session.domainUnlock.domains
			: null;
	const unlock = useHeld(session === undefined ? undefined : unseenUnlock);

	const allowed =
		context !== null &&
		context !== undefined &&
		pitchAllowed({
			dismissalCount,
			fullStopSince,
			giftShownSessionId: context.giftOfferSessionId,
			lastDismissedAt,
			now: context.now,
			previousSessionId: context.previousSessionId,
			safeguardActive: context.safeguardActive,
			sessionId: sessionId ?? context.sessionId,
			shownSessionId,
		});

	return {
		listener,
		pitch,
		slot: {
			kindlingReady,
			letters: endLetterOffer(session, context, letters.offer),
			listen: false,
			listener: listener.status,
			pitchAllowed: allowed,
			plus: isPlus,
			qualifies:
				status === "loading" || kindlingUnknown
					? undefined
					: sessionId !== null && qualifies,
			settingUp,
			unlock: unlock === undefined ? undefined : unlock !== null,
			upsell: upsell === undefined ? undefined : upsell !== null,
			waitedOut,
			weekOpen: week?.status === "open",
		},
		unlock: unlock ?? null,
		upsell: upsell ?? null,
	};
}
