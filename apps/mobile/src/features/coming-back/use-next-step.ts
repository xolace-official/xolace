import { api } from "@xolace/backend/convex/_generated/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { trackTalkOpened, trackToolOpened } from "@/lib/check-in-analytics";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { LANDING } from "@/lib/landing";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";

/** What memory adds to the next step (#1108); null keeps today's steps. */
export type NextStep = FunctionReturnType<typeof api.followUps.nextStep.get>;

/** How long Talk waits for the answer to land before opening anyway. */
const RESOLVE_WAIT_MS = 3000;

/**
 * The check-in's next step built from their own memory (#1108), asked as
 * soon as a not-good answer is tapped: their tool, Talk it through and Let
 * it out. `loading` while the server decides, so today's steps never flash
 * first; once Xolace can't be reached, today's steps. `resolved` settles
 * once the answer is saved: Talk's start is an action, which Convex doesn't
 * order after the answer's mutation, and its preload reads that answer.
 */
export function useNextStep(
	card: WaitingCard | null,
	chosen: CheckInAnswer | null,
	{ leave, resolved }: { leave: () => void; resolved: () => Promise<unknown> }
) {
	const posthog = usePostHog();
	const cantReach = useCantReachXolace();
	const response =
		chosen?.response === "still_here" || chosen?.response === "heavier"
			? chosen.response
			: null;
	const asked = useQuery(
		api.followUps.nextStep.get,
		card && chosen && response
			? { answer: chosen.answer, cardId: card._id }
			: "skip"
	);
	const nextStep = cantReach ? null : (asked ?? null);
	const props = card &&
		response && {
			anchor_kind: card.anchor?.kind ?? "mirror",
			escalation_derived: card.escalationDerived,
			response,
			tier: card.tier,
		};
	return {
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
			if (!(card && props)) {
				return;
			}
			trackTalkOpened(posthog, props);
			await Promise.race([
				resolved(),
				new Promise((done) => setTimeout(done, RESOLVE_WAIT_MS)),
			]);
			leave();
			router.dismissTo(LANDING);
			router.navigate({ params: { checkIn: card._id }, pathname: "/talk" });
		},
	};
}
