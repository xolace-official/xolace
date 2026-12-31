import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useEffect, useEffectEvent, useRef } from "react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQueryOf } from "@/lib/convex/use-stable-query-of";
import { useAppStore } from "@/store/store";

/**
 * The kept question whose reminder opened Reflect, by its id: asks it once, as if picked
 * on Today, but never over words already written. One that is gone, held back or another
 * account's leaves the question Reflect has.
 */
export function useReminded(keptId: string | undefined): void {
	const { userId } = useAuth();
	const now = useQueryNow(HOUR_MS);
	const kept = useStableQueryOf(
		keptId && userId ? `${userId} ${keptId}` : null,
		api.keptQuestions.keep.get,
		keptId && userId ? { clerkUserId: userId, now } : "skip"
	);
	const asked = useRef<string | null>(null);
	const found = kept?.keptId === keptId ? keptId : undefined;
	const ask = useEffectEvent(() => {
		if (!(kept && userId) || asked.current === kept.keptId) {
			return;
		}
		asked.current = kept.keptId;
		useAppStore.getState().setPendingEventPrompt({
			expiresAt: kept.expiresAt,
			keptId: kept.keptId,
			pickedAt: Date.now(),
			text: kept.text,
			userId,
			yieldsToWords: true,
		});
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: hands the reminded question to the app store once Convex has confirmed it.
	useEffect(() => {
		if (found) {
			ask();
		}
	}, [found]);
}
