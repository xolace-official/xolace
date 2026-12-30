import { api } from "@xolace/backend/convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { useFullContext } from "@/lib/convex/use-full-context";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playAffirmativePress, playErrorNotice } from "@/lib/haptics";
import { LANDING } from "@/lib/landing";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useAppStore } from "@/store/store";
import type { CheckIn } from "./check-in-data";
import {
	answersOf,
	type CheckInAnswer,
	type CheckInParams,
	cardFromParams,
	isCareful,
	nodOf,
	questionOf,
} from "./coming-back-model";
import { type Answer, CHECK_IN, PLACES, type Place } from "./copy";
import { useEpisode } from "./episode-store";
import { leaveCheckIn } from "./leave-check-in";
import { useAnsweredCard } from "./use-answered-card";
import { useDeclineMoment } from "./use-decline-moment";
import { useEventMove } from "./use-event-move";
import { useLinkedCard } from "./use-linked-card";
import { useNextStep } from "./use-next-step";
import { useWhatHelped } from "./use-what-helped";

export function useCheckInData(): CheckIn {
	const params = useLocalSearchParams<CheckInParams>();
	const navigation = useNavigation();
	const fromParams = cardFromParams(params);
	// A query can't read the clock: the card's wait moves by the hour, and an
	// event's version turns over at their midnight (useQueryNow does both).
	const now = useQueryNow(HOUR_MS);
	// A card from You's Follow-ups comes in its params, all but its anchor.
	// Not useStableQuery: keyed by the card, it would lay the last card's
	// anchor over a new one opened here.
	const anchor = useQuery(
		api.followUps.waiting.getAnchor,
		fromParams ? { cardId: fromParams._id, now } : "skip"
	);
	// Held back until its anchor settles, so the answers offered can't change
	// under a first tap (null: the card's mirror answers).
	const anchorLoading = Boolean(fromParams) && anchor === undefined;
	const own =
		fromParams && !anchorLoading
			? { ...fromParams, anchor: anchor ?? undefined }
			: null;
	// A card answered elsewhere, opened on its next step (Telegram, #1112).
	const answeredId =
		!fromParams && params.answered === "1" ? params.cardId : undefined;
	const elsewhere = useAnsweredCard(answeredId);
	// A link naming only its card (the widget's Check in) loads it by id.
	const linkedId = fromParams || answeredId ? undefined : params.cardId;
	const linked = useLinkedCard(linkedId, params.from);
	const episodeCard = useEpisode((s) => s.items.card);
	let notOwn = episodeCard;
	if (answeredId) {
		notOwn = elsewhere.card;
	} else if (linkedId) {
		notOwn = linked.card;
	}
	const episode =
		fromParams || linkedId || answeredId ? null : useEpisode.getState;
	// It got moved lays the anchor it returns over the card (#1111). An event
	// check-in's card closes instead: the new day gets its own (#1249).
	const moving = useEventMove(fromParams ? own : notOwn, (cardId, movedTo) => {
		if (moving.card?.origin === "event_check_in") {
			closeIfStillHere();
			return;
		}
		episode?.().moveCard(cardId, movedTo);
	});
	const { card } = moving;
	const reduced = useEffectiveReducedMotion();
	const posthog = usePostHog();
	const resolveCard = useMutation(api.followUps.resolveCard);
	const record = useMutation(api.followUpResponses.record);
	const contributeByDefault =
		useQuery(api.preferences.getContributeByDefault) ?? false;
	const streak = useFullContext()?.streak ?? 0;
	const noteRatingsSignal = useAppStore((s) => s.noteRatingsSignal);

	const [picked, setPicked] = useState<Answer | null>(null);
	const [chosen, setChosen] = useState<CheckInAnswer | null>(null);
	const [note, setNote] = useState("");
	const [shareChoice, setShareChoice] = useState<boolean | null>(null);
	const [saving, setSaving] = useState(false);
	const left = useRef<boolean>(false);
	const answered = useRef<boolean>(false);
	// Answered elsewhere: open on that answer's step, once it has loaded, once
	// per card. A second link while open swaps the card under the same screen.
	const [shownFor, setShownFor] = useState<string | null>(null);
	const elsewhereId = elsewhere.answer ? elsewhere.card?._id : undefined;
	if (elsewhere.answer && elsewhereId && elsewhereId !== shownFor) {
		answered.current = true;
		setShownFor(elsewhereId);
		setPicked(elsewhere.answer.response);
		setChosen(elsewhere.answer);
		setNote("");
		setShareChoice(null);
	}
	// Settles true once this answer is saved, false if it wasn't.
	const resolving = useRef<Promise<boolean>>(Promise.resolve(true));

	const next = useNextStep(card, chosen, {
		leave: () => leave(false),
		resolved: () => resolving.current,
	});
	const helped = useWhatHelped(card, chosen, {
		resolved: () => resolving.current,
	});
	const careful = card ? isCareful(card) : true;
	const share = !careful && (shareChoice ?? contributeByDefault);
	const props: Record<string, string | boolean> = card
		? { escalation_derived: card.escalationDerived, tier: card.tier }
		: {};

	const leave = (later: boolean) => {
		// A Talk still waiting for the answer doesn't open once they've gone.
		next.cancel();
		if (left.current) {
			return;
		}
		left.current = true;
		episode?.().leaveCheckIn(later);
	};
	const close = () => {
		leave(false);
		onceInFront(navigation, leaveCheckIn);
	};
	// A decline or move that settles once they've gone (closed, swiped down or
	// unmounted) navigates nowhere: the screen it would close isn't this one.
	const closeIfStillHere = () => {
		if (!left.current) {
			close();
		}
	};
	const answer = (a: Answer, given?: CheckInAnswer) => {
		if (answered.current || !card) {
			return false;
		}
		answered.current = true;
		setPicked(a);
		setChosen(given ?? null);
		episode?.().answer(a);
		resolving.current = resolveCard({
			anchorAnswer: given?.answer,
			cardId: card._id,
			response: a,
		}).then(
			// Saved only if this answer was the card's first (#1108): one given
			// elsewhere first stands, and Talk mustn't carry it as this one.
			(outcome) => outcome === "accepted",
			() => false
		);
		noteRatingsSignal(a === "heavier" ? "check-in-heavier" : "check-in");
		posthog.capture("follow_up_responded", { ...props, response: a });
		return true;
	};

	// The decline holds the card as an answer does, so neither races the other.
	const decline = useDeclineMoment(
		card,
		{
			claim: () => {
				if (answered.current) {
					return false;
				}
				answered.current = true;
				return true;
			},
			release: () => {
				answered.current = false;
			},
		},
		closeIfStillHere
	);

	const go = (place: Place) => {
		if (card && picked === "heavier") {
			record({
				cardId: card._id,
				heavierChoice: place,
				shareRequested: false,
			}).catch(() => undefined);
			posthog.capture("follow_up_heavier_choice", { choice: place });
		} else {
			posthog.capture("follow_up_still_here_link_tapped", {
				destination: place,
			});
		}
		if (place === "crisis_resources") {
			router.push(PLACES[place].href);
			return;
		}
		leave(false);
		router.dismissTo(LANDING);
		router.navigate(PLACES[place].href);
	};

	const done = async () => {
		// A pick still saving holds Save: their words would be turned away.
		if (saving || helped.busy || !card || !picked) {
			return;
		}
		const text = note.trim();
		const shared = share && text.length > 0;
		const { view } = helped;
		if (helped.told) {
			// Their words already went (#1109): nothing left to save.
			close();
			return;
		}
		if (view && text) {
			setSaving(true);
			const sent = await helped.tell(text, shared);
			setSaving(false);
			if (sent !== "failed") {
				posthog.capture(`follow_up_${picked}_done`, { has_text: true, shared });
			}
			if (sent === "left") {
				close();
			}
			// "stay": I'll remember that… lands here once kept, then Done closes.
			return;
		}
		setSaving(true);
		const saved = await record({
			cardId: card._id,
			reflectionText: text,
			shareRequested: shared,
		}).catch(() => false);
		setSaving(false);
		if (!saved) {
			playErrorNotice();
			toast(CHECK_IN.reflective.saveFailed);
			return;
		}
		posthog.capture(`follow_up_${picked}_done`, {
			has_text: text.length > 0,
			shared,
		});
		if (text) {
			playAffirmativePress();
			toast(
				shared ? CHECK_IN.reflective.savedShared : CHECK_IN.reflective.saved
			);
		}
		close();
	};

	return {
		actions: {
			close,
			decline,
			done: () => {
				done().catch(() => undefined);
			},
			forgetHelped: () => {
				helped.forget().catch(() => undefined);
			},
			go,
			leaving: () => leave(false),
			letItOut: next.letItOut,
			...moving.actions,
			openElse: helped.openElse,
			openTool: next.openTool,
			pick: (a: CheckInAnswer) => {
				answer(a.response, a);
			},
			pickHelped: (toolId) => {
				helped.pick(toolId).catch(() => undefined);
			},
			resources: () => {
				posthog.capture("follow_up_resources_tapped", {
					tier: card?.tier ?? null,
				});
				router.push("/crisis-resources");
			},
			setNote,
			setShare: setShareChoice,
			talk: next.talk,
			tryKitItem: next.tryKitItem,
			undoHelped: () => {
				helped.undo().catch(() => undefined);
			},
			vent: () => {
				if (!answer("vent")) {
					return;
				}
				leave(true);
				router.replace("/voice-vent");
			},
		},
		state: {
			answers: answersOf(card),
			card,
			careful,
			chosen,
			declinable: card?.checkInKind === "moment" && picked === null,
			eyebrow:
				card?.origin === "event_check_in"
					? CHECK_IN.eyebrowEvent
					: CHECK_IN.eyebrow,
			helped: {
				busy: helped.busy,
				elseOpen: helped.elseOpen,
				told: helped.told,
				view: helped.view,
			},
			loading: linked.loading || anchorLoading || elsewhere.loading,
			move: moving.move,
			nextStep: next.nextStep,
			nod: nodOf(streak),
			note,
			picked,
			question: questionOf(card),
			reduced,
			saving,
			share,
			stepLoading: next.loading || helped.loading,
			talking: next.talking,
		},
	};
}
