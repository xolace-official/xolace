import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/convex/_generated/api";
import { EVENT_PROMPT_CARRY_MS } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
import { useIsFocused } from "expo-router/react-navigation";
import { openBrowserAsync } from "expo-web-browser";
import { usePostHog } from "posthog-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFullContext } from "@/lib/convex/use-full-context";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { localDay } from "@/lib/date";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { sendRoute, useNavigationHeld } from "@/lib/navigation-gate";
import { useAppStore } from "@/store/store";
import {
	awayOf,
	dayLabel,
	episodeKey,
	type Items,
	NO_OUTCOMES,
	pillLabelOf,
	shouldGreet,
	waitingOf,
} from "./coming-back-model";
import { useEpisode } from "./episode-store";
import type { ReturnPill } from "./return-pill-data";
import type { WelcomeBack } from "./welcome-back-data";

const GREET_AFTER_MS = 700;
const OPEN_AFTER_MS = 130;

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function useFrozenDays(active: boolean): number | null {
	const settle = useMutation(api.streaks.state.settle);
	const [days, setDays] = useState<number | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: settles the days away on the server (Convex) now and each time the app comes back (AppState).
	useEffect(() => {
		if (!active) {
			return;
		}
		let live = true;
		const run = () =>
			settle({ timezone: timezone() }).then(
				(n) => live && setDays(n),
				() => live && setDays((d) => d ?? 0)
			);
		run();
		const sub = AppState.addEventListener("change", (s) => {
			if (s === "active") {
				run();
			}
		});
		return () => {
			live = false;
			sub.remove();
		};
	}, [active, settle]);
	return days;
}

function useMonthEvent(active: boolean) {
	const event = useQuery(
		api.monthlyEvents.prompt.getWaiting,
		active ? { today: localDay() } : "skip"
	);
	const seen = useAppStore((s) => s.seenEventIds);
	const choose = useMutation(api.monthlyEvents.prompt.choose);
	const v1Seen = !!event && seen.some((e) => e.slug === event.slug);
	const migrated = useRef<string | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: carries a month event seen in the old app over to the server (Convex) once.
	useEffect(() => {
		if (!(event && v1Seen) || migrated.current === event._id) {
			return;
		}
		migrated.current = event._id;
		choose({ choice: "passed", eventId: event._id }).catch(() => undefined);
	}, [event, v1Seen, choose]);
	return v1Seen ? null : event;
}

export function useComingBackHost(): {
	banner: { content: string; key: string } | null;
	dismissBanner: () => void;
} {
	const focused = useIsFocused();
	const { userId } = useAuth();
	const posthog = usePostHog();
	const ctx = useFullContext();
	const profile = ctx?.profile;
	const active = focused && !!profile;

	const markReturn = useMutation(api.followUps.markReturn);
	const pending = ctx?.hasPendingFollowUp ?? false;
	const returned = useRef<boolean>(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: marks the return on the server (Convex) once a pending one is in front.
	useEffect(() => {
		if (!(active && pending)) {
			returned.current = false;
			return;
		}
		if (!returned.current) {
			returned.current = true;
			markReturn({}).catch(() => undefined);
		}
	}, [active, pending, markReturn]);

	const frozen = useFrozenDays(active);
	// A query can't read the clock: the card's wait moves by the hour, and an
	// event's version turns over at their midnight (useQueryNow does both).
	const queryNow = useQueryNow(HOUR_MS);
	const card = useStableQuery(
		api.followUps.waiting.getWaitingCard,
		profile ? { now: queryNow } : "skip"
	);
	const event = useMonthEvent(!!profile);

	const ep = useEpisode();
	const now = Date.now();
	const loaded =
		!!profile && frozen !== null && card !== undefined && event !== undefined;
	const away = profile ? awayOf(profile, now) : "next";
	const day = card ? dayLabel(card.createdAt, now) : "";
	const items: Items = {
		card: card ?? null,
		day,
		event: event ?? null,
		freeze:
			frozen && frozen > 0 ? { days: frozen, streak: ctx?.streak ?? 0 } : null,
	};
	const key = `${userId ?? ""}|${episodeKey(away, profile?.lastSessionAt, items)}`;
	const due =
		loaded && !ep.open && ep.greeted !== key && shouldGreet(away, items);

	const name = ctx?.preferences?.displayName ?? null;
	const { setLive } = ep;
	// biome-ignore lint/plugin/no-unreasoned-effect: hands the greeting's live content to the episode store.
	useEffect(() => {
		setLive({
			away,
			due,
			items: { card: card ?? null, day, event: event ?? null, freeze: null },
			name,
		});
	}, [away, card, day, due, event, name, setLive]);

	// The episode says greeted and open only once the greeting really opens: a lock can
	// land after this fires, and a later route can replace it while held (#1140).
	const greet = useEffectEvent((greetedKey: string) => {
		sendRoute({
			action: "push",
			href: "/welcome-back",
			onOpen: () => {
				useEpisode.getState().markGreeted(greetedKey);
				useEpisode.getState().openGreeting("greet", { away, items, name });
				posthog.capture("welcome_back_shown", {
					away,
					check_in: items.card !== null,
					freeze: items.freeze !== null,
					prompt: items.event !== null,
				});
			},
		});
	});
	// `due` turns true on a cold start or a return, just when the app lock may be up: the
	// greeting waits for unlock, and opens through the gate in case it locks meanwhile (#1140).
	const held = useNavigationHeld();
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that opens the greeting once it's due and nothing holds it.
	useEffect(() => {
		if (!(focused && due) || held) {
			return;
		}
		const id = setTimeout(() => greet(key), GREET_AFTER_MS);
		return () => clearTimeout(id);
	}, [focused, due, held, key]);

	const setBlocking = useAppStore((s) => s.setHomeSheetBlocking);
	const setOpen = useAppStore((s) => s.setHomeSheetOpen);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the app store a home sheet is blocking while the greeting is due or open.
	useEffect(() => {
		setBlocking(due || ep.open);
	}, [due, ep.open, setBlocking]);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the app store whether the greeting (a home sheet) is open, and closed on unmount.
	useEffect(() => {
		setOpen(ep.open);
		return () => setOpen(false);
	}, [ep.open, setOpen]);

	const last = useAppStore((s) => s.lastNotification);
	const dismissBanner = useAppStore((s) => s.clearLastNotification);
	const banner =
		focused && last
			? { content: last.content, key: last.notificationId }
			: null;
	return { banner, dismissBanner };
}

export function useWelcomeBack(): WelcomeBack {
	const ep = useEpisode();
	const { userId } = useAuth();
	const reduced = useEffectiveReducedMotion();
	const posthog = usePostHog();
	const markShown = useMutation(api.followUps.markShown);
	const acknowledgeFreezes = useMutation(api.streaks.state.acknowledgeFreezes);
	const choose = useMutation(api.monthlyEvents.prompt.choose);
	const setPending = useAppStore((s) => s.setPendingEventPrompt);
	const { card, event, freeze } = ep.items;

	const cardId = card?._id;
	// biome-ignore lint/plugin/no-unreasoned-effect: marks the card shown (Convex, PostHog) once it's shown.
	useEffect(() => {
		if (!cardId) {
			return;
		}
		markShown({ cardId }).catch(() => undefined);
		posthog.capture("follow_up_shown", {
			escalation_derived: card?.escalationDerived ?? false,
			tier: card?.tier,
		});
	}, [cardId, markShown, posthog, card?.escalationDerived, card?.tier]);

	const carry = (choice: "read" | "written") => {
		if (!event) {
			return;
		}
		choose({ choice, eventId: event._id }).catch(() => undefined);
		posthog.capture("monthly_prompt_chosen", { choice, slug: event.slug });
		if (event.sessionPrompt) {
			setPending({
				eventId: event._id,
				expiresAt: Date.now() + EVENT_PROMPT_CARRY_MS,
				label: event.title,
				...(choice === "written" ? { pickedAt: Date.now() } : {}),
				text: event.sessionPrompt,
				userId: userId ?? undefined,
			});
		}
	};

	return {
		actions: {
			article: () => {
				if (event?.linkUrl) {
					openBrowserAsync(event.linkUrl).catch(() => undefined);
				}
			},
			back: () => {
				carry("read");
				ep.leavePrompt("read");
			},
			closed: () => {
				if (freeze && ep.mode === "greet") {
					acknowledgeFreezes({}).catch(() => undefined);
				}
				ep.closeGreeting();
			},
			landDeferred: ep.landDeferred,
			openCheckIn: () => {
				setTimeout(() => {
					sendRoute({
						action: "push",
						href: "/check-in",
						onOpen: () => useEpisode.getState().setCheckInOpen(true),
					});
				}, OPEN_AFTER_MS);
			},
			openPrompt: () => {
				setTimeout(
					() => useEpisode.getState().setPage("prompt"),
					OPEN_AFTER_MS
				);
			},
			pass: () => {
				if (event) {
					choose({ choice: "passed", eventId: event._id }).catch(
						() => undefined
					);
					posthog.capture("monthly_prompt_chosen", {
						choice: "passed",
						slug: event.slug,
					});
				}
				ep.leavePrompt("passed");
			},
			write: () => {
				carry("written");
				ep.writePrompt();
			},
		},
		state: {
			away: ep.away,
			ciOpen: ep.ciOpen,
			enter: ep.enter,
			items: ep.items,
			just: ep.just,
			mode: ep.mode,
			name: ep.name,
			outcomes: ep.outcomes,
			page: ep.page,
			reduced,
			tickKey: ep.tickKey,
		},
	};
}

export function useReturnPill(): ReturnPill {
	const ep = useEpisode();
	const reduced = useEffectiveReducedMotion();
	const { away, due, items, name } = ep.live;
	const { ck, pm } = waitingOf(items, NO_OUTCOMES);
	const label = pillLabelOf({ ck, pm }, items.day);
	return {
		actions: {
			open: () => {
				sendRoute({
					action: "push",
					href: "/welcome-back",
					onOpen: () =>
						useEpisode.getState().openGreeting("left", { away, items, name }),
				});
			},
		},
		state: {
			ck,
			closeKey: ep.closeKey,
			label: due || ep.open ? null : label,
			pm,
			reduced,
		},
	};
}
