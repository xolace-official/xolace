import { usePathname } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { useFullContext } from "@/lib/convex/use-full-context";
import { tappedSince } from "@/lib/last-notification-tap";
import { sendRoute } from "@/lib/navigation-gate";
import { LATEST_RELEASE } from "@/lib/release-notes";
import { ratingsOf } from "@/store/ratings-slice";
import { useAppStore } from "@/store/store";
import {
	afterShowing,
	isHelpRoute,
	isLink,
	isPlainOpen,
	planOpen,
	RATING_RULES,
	withBaseline,
} from "./ratings-model";

const TAP_SLACK_MS = 2000;

interface Open {
	at: number;
	firstRun: boolean;
}

export interface OpenAskProps {
	firstRun: boolean;
	/**
	 * Nothing covers the app. While the app lock covers it nothing is asked; the open's
	 * ask waits and runs after unlock, after the usual settle delay.
	 */
	uncovered: boolean;
}

export function useOpenAsk({ firstRun, uncovered }: OpenAskProps): void {
	const pathname = usePathname();
	const ctx = useFullContext();
	const pathnameNow = useEffectEvent(() => pathname);
	const linked = useRef<boolean>(false);
	const [urlRead, setUrlRead] = useState(false);
	const [open, setOpen] = useState<Open | null>(() => ({ at: 0, firstRun }));
	const noteRatingsSignal = useAppStore((s) => s.noteRatingsSignal);

	// biome-ignore lint/plugin/no-unreasoned-effect: notes a help-route visit in the ratings store as navigation reaches one.
	useEffect(() => {
		if (isHelpRoute(pathname)) {
			noteRatingsSignal("help");
		}
	}, [pathname, noteRatingsSignal]);

	// biome-ignore lint/plugin/no-unreasoned-effect: reads the launch URL and listens for links (Linking) and AppState.
	useEffect(() => {
		let alive = true;
		Linking.getInitialURL()
			.then((url) => {
				if (alive && isLink(url)) {
					linked.current = true;
				}
			})
			.catch(() => undefined)
			.finally(() => alive && setUrlRead(true));
		const urlSub = Linking.addEventListener("url", ({ url }) => {
			if (isLink(url)) {
				linked.current = true;
			}
		});
		let last = AppState.currentState;
		const appSub = AppState.addEventListener("change", (next) => {
			if (next === "background") {
				linked.current = false;
			}
			if (last === "background" && next === "active") {
				setOpen({ at: Date.now() - TAP_SLACK_MS, firstRun: false });
			}
			last = next;
		});
		return () => {
			alive = false;
			urlSub.remove();
			appSub.remove();
		};
	}, []);

	const createdAt = ctx?.user.createdAt;
	const cardWaiting = ctx?.hasPendingFollowUp ?? false;
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that decides whether to open the rating ask once the app is uncovered.
	useEffect(() => {
		if (!(open && uncovered && urlRead) || createdAt === undefined) {
			return;
		}
		const timer = setTimeout(() => {
			setOpen(null);
			const store = useAppStore.getState();
			const stored = ratingsOf(store);
			const ran = stored.firstRan;
			if (ran?.id !== LATEST_RELEASE.id) {
				return;
			}
			const record = withBaseline(stored, createdAt, ran);
			const moment = {
				blocked: store.homeSheetBlocking,
				linked: linked.current || tappedSince(open.at),
				pathname: pathnameNow(),
			};
			linked.current = false;
			const now = Date.now();
			const plan = isPlainOpen(moment)
				? planOpen({
						cardWaiting,
						firstRun: open.firstRun,
						now,
						record,
						release: ran,
					})
				: null;
			const patch = {
				...(record === stored ? {} : { seen: record.seen }),
				...(plan ? afterShowing(record, plan, LATEST_RELEASE.id, now) : {}),
			};
			if (Object.keys(patch).length > 0) {
				store.setRatings(patch);
			}
			if (plan?.whatsNew) {
				sendRoute({
					action: "push",
					href: {
						params: { next: plan.rate ? "rate" : "close" },
						pathname: "/ratings/whats-new",
					},
				});
			} else if (plan?.rate) {
				sendRoute({
					action: "push",
					href: { params: { from: "open" }, pathname: "/ratings/rate" },
				});
			}
		}, RATING_RULES.openSettleMs);
		return () => clearTimeout(timer);
	}, [open, uncovered, urlRead, createdAt, cardWaiting]);
}
