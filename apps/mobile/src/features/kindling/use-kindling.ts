import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useNavigation, useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useOffline } from "@/lib/connection/use-connection";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import {
	trackKindlingOpened,
	trackTwigStarted,
} from "@/lib/kindling-analytics";
import { goHome } from "@/lib/landing";
import { trackLibrary } from "@/lib/library-analytics";
import { trackOfferShown, trackOfferTapped } from "@/lib/piece-analytics";
import { COPY } from "./copy";
import type { Kindling } from "./kindling-data";
import {
	type ActiveKindling,
	heldOn,
	keptView,
	trailView,
} from "./kindling-model";
import { firstOfferShown } from "./offers-shown";
import { twigBrowseHref, twigHref, twigSlug } from "./twig-links";
import { useXolacerMatch } from "./use-xolacer-match";

const report = (error: unknown) => captureException(error);
const tryAgain = (label: string) =>
	toast(label, { description: COPY.toast.again, variant: "danger" });

export function useKindlingData(): Kindling {
	const router = useRouter();
	const navigation = useNavigation();
	const posthog = usePostHog();
	const { status: plan } = usePlusEntitlement();
	const offline = useOffline();
	const now = useQueryNow(HOUR_MS);
	const active = useStableQuery(api.paths.getActive, {
		now,
		withFree: true,
		withRead: true,
		withTry: true,
	});
	const [last, setLast] = useState<ActiveKindling | null>(null);
	if (active && active !== last) {
		setLast(active);
	}
	const latest = useQuery(
		api.paths.getLatest,
		active === null && last ? { withFree: true } : "skip"
	);
	const view = keptView(active, last ? trailView(last) : null, latest);
	const completeStep = useMutation(api.paths.completeStep);
	const skipStep = useMutation(api.paths.skipStep);
	const dismiss = useMutation(api.paths.dismiss);
	const xolacer = useXolacerMatch();

	const opened = useRef<string | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the path opened and which library twigs it shows, once per path.
	useEffect(() => {
		if (!last || opened.current === last._id) {
			return;
		}
		opened.current = last._id;
		trackKindlingOpened(posthog, last._id, plan);
		for (const twig of last.twigs) {
			const slug = twigSlug(twig);
			if (twig.kind === "read" && slug) {
				trackLibrary(posthog, "library_twig_shown", {
					slug,
					state: twig.state,
				});
			}
		}
	}, [last, plan, posthog]);

	const twigOf = (id: string) => last?.twigs.find((t) => t._id === id);

	const started = (pathId: string, actionType: string) =>
		trackTwigStarted(posthog, { actionType, pathId }, plan);

	const open = async (id: string, again: boolean) => {
		const twig = twigOf(id);
		if (!(last && twig) || xolacer.pendingId) {
			return;
		}
		const href =
			twig.kind === "xolacer"
				? await xolacer.resolve(twig, last.sessionId)
				: twigHref(twig, last.sessionId);
		if (!navigation.isFocused()) {
			return;
		}
		if (!href) {
			toast(COPY.toast.notReady, { description: COPY.toast.notReadyBody });
			return;
		}
		if (!again) {
			started(last._id, twig.actionType);
		}
		router.push(href);
	};

	const send = async (
		id: string,
		run: (stepId: ActiveKindling["twigs"][number]["_id"]) => Promise<unknown>,
		label: string
	): Promise<boolean> => {
		const twig = twigOf(id);
		if (!twig) {
			return false;
		}
		try {
			await run(twig._id);
			return true;
		} catch (error) {
			report(error);
			tryAgain(label);
			return false;
		}
	};

	let status: Kindling["state"]["status"] = "ready";
	if (view === undefined) {
		status = offline ? "offline" : "loading";
	} else if (view === null) {
		status = "none";
	}

	return {
		actions: {
			back: goHome,
			browse: (id) => {
				const twig = twigOf(id);
				const href = twig ? twigBrowseHref(twig) : null;
				if (href) {
					router.push(href, { withAnchor: true });
				}
			},
			make: (id) => {
				const twig = twigOf(id);
				if (last && twig?.offer) {
					trackOfferTapped(posthog, offerOf(last._id, twig));
					router.push({
						params: { twig: twig._id },
						pathname: "/pieces/compose",
					});
				}
			},
			// The card first offers Make (#1011): once per twig on this device.
			offerShown: (id) => {
				const twig = twigOf(id);
				if (last && twig?.offer && firstOfferShown(twig._id)) {
					trackOfferShown(posthog, offerOf(last._id, twig));
				}
			},
			open: (id, again) => {
				open(id, again).catch(report);
			},
			playPiece: (id, again) => {
				const twig = twigOf(id);
				if (!(last && twig) || twig.piece?.state !== "ready") {
					return;
				}
				if (!again) {
					started(last._id, twig.actionType);
				}
				router.push({
					params: { id: twig.piece._id, stepId: twig._id },
					pathname: "/pieces/[id]",
				});
			},
			putOut: () => {
				if (!last) {
					return;
				}
				goHome();
				dismiss({ pathId: last._id }).catch((error: unknown) => {
					report(error);
					tryAgain(COPY.toast.putOut);
				});
			},
			skip: (id) => send(id, (stepId) => skipStep({ stepId }), COPY.toast.skip),
			tend: (id) =>
				send(id, (stepId) => completeStep({ stepId }), COPY.toast.mark),
		},
		state: {
			held: view ? heldOn(view.generatedAt, Date.now()) : COPY.lastSession,
			matching: xolacer.pendingId,
			status,
			view: view ?? null,
		},
	};
}

/** What Make's offer events say of a twig (#1011): never its words. */
const offerOf = (
	pathId: string,
	twig: { order: number; topScore?: number }
) => ({
	order: twig.order,
	pathId,
	...(twig.topScore !== undefined && { topScore: twig.topScore }),
});
