import { api } from "@xolace/backend/convex/_generated/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { router, useNavigation } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { trackTalkOpened, trackToolOpened } from "@/lib/check-in-analytics";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playErrorNotice } from "@/lib/haptics";
import { offerHref } from "@/lib/kit-offer/kit-offer";
import { useKitOffer } from "@/lib/kit-offer/use-kit-offer";
import { LANDING } from "@/lib/landing";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { NEXT_STEP } from "./copy";

/** What memory adds to the next step (#1108); null keeps today's steps. */
export type NextStep = FunctionReturnType<typeof api.followUps.nextStep.get>;

/** The step under a kit item the server refused as it was shown. */
const withoutKitItem = (step: NextStep): NextStep =>
	step?.tool ? { tool: step.tool } : null;

/**
 * The check-in's next step built from their own memory (#1108), asked as
 * soon as a not-good answer is tapped: their tool, Talk it through and Let
 * it out. `loading` while the server decides, so today's steps never flash
 * first; once Xolace can't be reached, today's steps. `resolved` settles
 * once the answer is saved (false: it failed): Talk's start is an action,
 * which Convex doesn't order after the answer's mutation, and its preload
 * reads that answer. So Talk waits for it (`talking`), and opens without the
 * check-in, saying so, only when this answer wasn't saved. `cancel` drops a Talk still
 * waiting, as leaving the check-in does, and passes on a kit item offered but
 * not taken (#1251).
 */
export function useNextStep(
	card: WaitingCard | null,
	chosen: CheckInAnswer | null,
	{ leave, resolved }: { leave: () => void; resolved: () => Promise<boolean> }
) {
	const posthog = usePostHog();
	const navigation = useNavigation();
	const cantReach = useCantReachXolace();
	const [talking, setTalking] = useState(false);
	const waiting = useRef<symbol | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: drops a Talk still waiting for the answer when the check-in unmounts.
	useEffect(
		() => () => {
			waiting.current = null;
		},
		[]
	);
	const response =
		chosen?.response === "still_here" || chosen?.response === "heavier"
			? chosen.response
			: null;
	const now = useQueryNow(HOUR_MS);
	const asked = useQuery(
		api.followUps.nextStep.get,
		card && chosen && response
			? {
					answer: chosen.answer,
					canShowKitItem: true,
					cardId: card._id,
					now,
				}
			: "skip"
	);
	const answered = cantReach ? null : (asked ?? null);
	const kitItem = answered?.kitItem ?? null;
	const { pass, refused, take } = useKitOffer(
		kitItem,
		card ? { cardId: card._id, moment: "next_step" } : null
	);
	const nextStep = refused ? withoutKitItem(answered) : answered;
	const props = card &&
		response && {
			anchor_kind: card.anchor?.kind ?? "mirror",
			escalation_derived: card.escalationDerived,
			response,
			tier: card.tier,
		};
	return {
		cancel: () => {
			waiting.current = null;
			setTalking(false);
			pass();
		},
		letItOut: () => {
			leave();
			router.replace("/voice-vent");
		},
		loading: response !== null && asked === undefined && !cantReach,
		nextStep,
		openTool: () => {
			if (!(card && chosen && props && nextStep?.tool)) {
				return;
			}
			trackToolOpened(posthog, {
				...props,
				asked_about: nextStep.tool.askedAbout,
			});
			router.push({
				params: { answer: chosen.answer, cardId: card._id },
				pathname: "/check-in-tool",
			});
		},
		talk: async () => {
			if (!(card && props) || waiting.current) {
				return;
			}
			trackTalkOpened(posthog, props);
			const mine = Symbol("talk");
			waiting.current = mine;
			setTalking(true);
			const saved = await resolved();
			if (waiting.current !== mine) {
				return;
			}
			waiting.current = null;
			setTalking(false);
			// A tapped notification has opened a screen over it: Talk is there to tap again.
			if (!navigation.isFocused()) {
				return;
			}
			leave();
			router.dismissTo(LANDING);
			if (saved) {
				router.navigate({ params: { checkIn: card._id }, pathname: "/talk" });
				return;
			}
			// Not this answer on the card: Talk starts without the check-in.
			playErrorNotice();
			toast(NEXT_STEP.talk.unsaved);
			router.navigate("/talk");
		},
		/** Talk tapped, waiting for the answer to be saved. */
		talking,
		tryKitItem: () => {
			if (!(kitItem && take())) {
				return;
			}
			leave();
			router.dismissTo(LANDING);
			router.navigate(offerHref(kitItem));
		},
	};
}
