import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { toast } from "@/components/shared/toast";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { resolveAvatar } from "@/features/you/avatar-model";
import {
	indexHistory,
	todayIn,
	weekDays,
} from "@/features/you/home/days-model";
import { useHiddenCards } from "@/features/you/home/use-hidden-cards";
import { useYouFollowUps } from "@/features/you/home/use-you-follow-ups";
import { useYouSteadiness } from "@/features/you/home/use-you-steadiness";
import { useYouWeek } from "@/features/you/home/use-you-week";
import type { YouHome } from "@/features/you/home/you-data";
import {
	badgesRowView,
	chipsView,
	heroView,
	patternRows,
	rankView,
	streakView,
} from "@/features/you/home/you-model";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { convexErrorCode } from "@/lib/convex-error-code";
import { playAffirmativePress } from "@/lib/haptics";
import { useProfileSummary } from "@/lib/profile-summary";
import { freezeReason, freezeRefusal } from "@/lib/streak-freeze";
import { useSingleFlight } from "@/lib/use-single-flight";

/** Undefined while still loading, null when hidden, else the value. */
function gated<T>(
	loaded: boolean,
	show: boolean,
	value: T
): T | null | undefined {
	if (!loaded) {
		return undefined;
	}
	return show ? value : null;
}

export function useYou(): YouHome {
	const summary = useProfileSummary();
	const history = useQuery(api.streaks.history.get);
	const now = useQueryNow(HOUR_MS);
	const shelf = useStableQuery(api.achievements.display.shelf, { now });
	const avatars = useQuery(api.avatars.listAvatars);
	const mood = useQuery(api.profile.getMoodDelta);
	const rank = useQuery(api.profile.getReflectionRank);
	const guessesToCheck = useStableQuery(api.memory.remember.waiting, { now });
	const kits = useQuery(api.kits.mine.list);
	const hidden = useHiddenCards();
	const followUps = useYouFollowUps();
	const { status: plus } = usePlusEntitlement();
	const openPaywall = usePaywall((s) => s.open);
	const buyFreeze = useMutation(api.achievements.sparks.buyFreeze);
	const purchase = useSingleFlight();

	const indexed = history
		? indexHistory(history, todayIn(history.timezone))
		: undefined;
	const steadiness = useYouSteadiness();
	const sessionCount = summary?.sessionCount ?? 0;
	const weekHidden = hidden === undefined ? undefined : hidden.includes("week");
	const showWeek = weekHidden === false && sessionCount >= 1;
	const week = useYouWeek(showWeek, sessionCount);
	const hides = (card: "calendar" | "rank") =>
		hidden === undefined ? undefined : hidden.includes(card);

	const buy = async () => {
		if (!shelf || purchase.isBusy()) {
			return;
		}
		const reason = freezeReason(shelf);
		if (reason) {
			toast(reason, { variant: "warning" });
			return;
		}
		await purchase.run(async () => {
			try {
				await buyFreeze();
				playAffirmativePress();
			} catch (error) {
				toast(freezeRefusal(convexErrorCode(error), shelf.freezeCap), {
					variant: "warning",
				});
			}
		});
	};

	const daysHidden = hides("calendar");
	const rankHidden = hides("rank");
	const rankState = () => {
		if (rankHidden === undefined || rank === undefined) {
			return;
		}
		return rankHidden || rank === null ? null : rankView(rank);
	};
	return {
		actions: {
			buyFreeze: () => {
				buy().catch(() => undefined);
			},
			checkIn: followUps.actions.checkIn,
			closeFollowUp: followUps.actions.close,
			loadMoreFollowUps: followUps.actions.loadMore,
			openAvatar: () => router.push("/avatar"),
			openBadges: () => router.push("/achievements"),
			openEarlierWeeks: week.actions.openEarlierWeeks,
			openKits: () => router.push("/kits"),
			openPlus: () => openPaywall("profile_row"),
			openRemember: () => router.push("/remember"),
			openSettings: () => router.push("/settings"),
			openSteadiness: () => router.push("/you/steadiness"),
			pageWeek: week.actions.pageWeek,
			weekSeen: week.actions.weekSeen,
		},
		state: {
			avatar: avatars ? resolveAvatar(avatars, summary?.avatarId) : undefined,
			badges: shelf ? badgesRowView(shelf) : undefined,
			buying: purchase.busy,
			chips: summary ? chipsView(summary) : [],
			days: gated(daysHidden !== undefined, !daysHidden, indexed),
			followUps: followUps.state,
			freeze: shelf
				? {
						price: shelf.freezePrice,
						reason: freezeReason(shelf),
						sparks: shelf.balance,
					}
				: undefined,
			guessesToCheck,
			hero: summary ? heroView(summary, new Date()) : undefined,
			intensity: gated(
				summary !== undefined && weekHidden !== undefined,
				showWeek,
				week.state
			),
			kits: kits ? kits.installed.length : null,
			patterns: summary
				? patternRows(summary.sessionCount, mood, summary.typicalUsagePattern)
				: [],
			plusRow: plus === "free",
			rank: rankState(),
			steadiness,
			streak: summary ? streakView(summary) : undefined,
			week: indexed ? weekDays(indexed) : undefined,
		},
	};
}
