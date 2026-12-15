import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { toast } from "@/components/shared/toast";
import type { Badges } from "@/features/achievements/badges/badges-data";
import {
	type BadgeView,
	badgesView,
	freezeView,
	pinRefusal,
	pinRefused,
} from "@/features/achievements/badges/badges-model";
import { COPY } from "@/features/achievements/copy";
import { canShareBadge } from "@/features/achievements/share/badge-card-model";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { convexErrorCode } from "@/lib/convex-error-code";
import {
	playAffirmativePress,
	playErrorNotice,
	playSoftPress,
} from "@/lib/haptics";
import { freezeRefusal } from "@/lib/streak-freeze";
import { useSingleFlight } from "@/lib/use-single-flight";

const WARN_AFTER_MS = 120;

export function useBadges(): Badges {
	const now = useQueryNow(HOUR_MS);
	const overview = useStableQuery(api.achievements.display.overview, { now });
	const shelf = useStableQuery(api.achievements.display.shelf, { now });
	const setPinned = useMutation(
		api.achievements.pins.setPinned
	).withOptimisticUpdate((store, { achievementId, pinned }) => {
		// Every `now` it is open under: the hour may have moved since.
		for (const { args, value } of store.getAllQueries(
			api.achievements.display.overview
		)) {
			if (value === undefined) {
				continue;
			}
			store.setQuery(api.achievements.display.overview, args, {
				...value,
				categories: value.categories.map((c) => ({
					...c,
					achievements: c.achievements.map((a) =>
						a.achievementId === achievementId ? { ...a, pinned } : a
					),
				})),
			});
		}
	});
	const buyFreeze = useMutation(api.achievements.sparks.buyFreeze);
	const purchase = useSingleFlight();
	const view = overview ? badgesView(overview) : undefined;

	const togglePin = (b: BadgeView) => {
		if (b.earnedAt === undefined || !view) {
			return;
		}
		playSoftPress();
		if (pinRefused(b, view.pinnedCount)) {
			toast(COPY.pins.limit, {
				haptic: () => setTimeout(playErrorNotice, WARN_AFTER_MS),
				variant: "warning",
			});
			return;
		}
		const pinning = !b.pinned;
		setPinned({ achievementId: b.id, pinned: pinning }).catch((error) => {
			toast(pinRefusal(convexErrorCode(error), pinning), {
				variant: "warning",
			});
		});
	};

	// Opens the card's preview; the image (or, failing that, the old text) goes from there.
	const share = (b: BadgeView) => {
		if (!canShareBadge(b)) {
			return;
		}
		router.push({ params: { id: b.id }, pathname: "/badge-share" });
	};

	const freeze = shelf ? freezeView(shelf) : undefined;
	const buy = async () => {
		if (!(shelf && freeze) || purchase.isBusy()) {
			return;
		}
		if (freeze.reason) {
			toast(freeze.reason, { variant: "warning" });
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

	const missing = () => toast(COPY.badge.gone);

	return {
		actions: {
			addWidget: () => router.push("/settings/widget"),
			buyFreeze: buy,
			missing,
			share,
			togglePin,
		},
		state: { buying: purchase.busy, freeze, view },
	};
}
