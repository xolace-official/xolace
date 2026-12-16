import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { trackWhatHelped } from "@/lib/check-in-analytics";
import {
	useCantReachXolace,
	useOffline,
} from "@/lib/connection/use-connection";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playAffirmativePress, playErrorNotice } from "@/lib/haptics";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import { CHECK_IN } from "./copy";

/** What memory adds to What helped? (#1109); null keeps today's. */
export type WhatHelped = FunctionReturnType<
	typeof api.followUps.whatHelped.get
>;

/** Their own words, at most, once memory may read them (the server's cap). */
export const HELPED_NOTE_MAX = 500;

const H = CHECK_IN.helped;

/** How sending their words went: `left` closes the check-in, `stay` doesn't. */
export type TellResult = "left" | "stay" | "failed";

/**
 * What helped? from their own memory (#1109), asked as soon as a good
 * answer is tapped: their tools as choices and Something else… for their
 * words. `loading` while the server decides, so today's step never flashes
 * first; once Xolace can't be reached, today's. What a pick or their words
 * kept shows only once the server has it (`view.picked`, `view.kept`), never
 * guessed here. Every write waits for the answer to land (`resolved`): the
 * server takes them only on an answered check-in.
 */
export function useWhatHelped(
	card: WaitingCard | null,
	chosen: CheckInAnswer | null,
	{ resolved }: { resolved: () => Promise<unknown> }
) {
	const posthog = usePostHog();
	const offline = useOffline();
	const cantReach = useCantReachXolace();
	const pickTool = useMutation(api.followUps.whatHelped.pick);
	const undoPick = useMutation(api.followUps.whatHelped.undoPick);
	const tellNote = useMutation(api.followUps.whatHelped.tell);
	const forgetTold = useMutation(api.followUps.whatHelped.forgetTold);
	const [busy, setBusy] = useState(false);
	const [elseOpen, setElseOpen] = useState(false);
	// The card whose words went, kept here too: a dropped connection (view
	// null) mustn't reopen the note for edits Done would then never send.
	const [toldFor, setToldFor] = useState<string | null>(null);
	const response =
		chosen?.response === "lighter" || chosen?.response === "processed"
			? chosen.response
			: null;
	const now = useQueryNow(HOUR_MS);
	const asked = useQuery(
		api.followUps.whatHelped.get,
		card && chosen && response
			? { answer: chosen.answer, cardId: card._id, now }
			: "skip"
	);
	const view = cantReach ? null : (asked ?? null);
	if (card && view?.told && toldFor !== card._id) {
		setToldFor(card._id);
	}
	const props = card &&
		response && {
			anchor_kind: card.anchor?.kind ?? "mirror",
			escalation_derived: card.escalationDerived,
			response,
			tier: card.tier,
		};

	/** One write at a time, after the answer; false when it can't go. */
	const send = async (write: () => Promise<boolean>) => {
		if (busy || !card) {
			return false;
		}
		if (offline || cantReach) {
			playErrorNotice();
			toast(H.offline);
			return false;
		}
		setBusy(true);
		try {
			await resolved();
			const ok = await write();
			if (!ok) {
				playErrorNotice();
				toast(H.failed);
			}
			return ok;
		} catch {
			playErrorNotice();
			toast(H.failed);
			return false;
		} finally {
			setBusy(false);
		}
	};

	return {
		busy,
		elseOpen,
		forget: () =>
			send(async () => {
				if (!card) {
					return false;
				}
				await forgetTold({ cardId: card._id });
				toast(H.forgotten);
				return true;
			}),
		loading: response !== null && asked === undefined && !cantReach,
		openElse: () => setElseOpen(true),
		pick: (toolId: Id<"memory_items">) =>
			send(async () => {
				if (!(card && props)) {
					return false;
				}
				const picked = await pickTool({ cardId: card._id, toolId });
				if (picked === "picked") {
					playAffirmativePress();
					trackWhatHelped(posthog, { ...props, choice: "picked" });
				}
				return picked === "picked";
			}),
		/**
		 * Send their words. `stay` once memory reads them, so "I'll remember
		 * that…" can land here; `left` once only saved (the check-in closes as
		 * today's Done does).
		 */
		tell: async (text: string, shared: boolean): Promise<TellResult> => {
			let result: TellResult = "failed";
			await send(async () => {
				if (!(card && props)) {
					return false;
				}
				const sent = await tellNote({
					cardId: card._id,
					shareRequested: shared,
					text,
				});
				if (sent === "refused") {
					return false;
				}
				setToldFor(card._id);
				trackWhatHelped(posthog, { ...props, choice: "typed" });
				playAffirmativePress();
				toast(
					shared ? CHECK_IN.reflective.savedShared : CHECK_IN.reflective.saved
				);
				result = sent === "learning" ? "stay" : "left";
				return true;
			});
			return result;
		},
		/** Their words went, from this screen or before it (`view.told`). */
		told: (card !== null && toldFor === card._id) || (view?.told ?? false),
		undo: () =>
			send(async () => {
				if (!card) {
					return false;
				}
				await undoPick({ cardId: card._id });
				return true;
			}),
		view,
	};
}
