import { useToast } from "heroui-native";
import { usePostHog } from "posthog-react-native";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import {
	trackAnswerGiven,
	trackCardDone,
	trackFollowUpShown,
	trackHeardConfirmed,
	trackReadFallback,
	trackSafetyLate,
	trackSafetyRouted,
} from "@/features/intake/analytics";
import {
	answered,
	CARDS,
	chipChanges,
	type FollowUp,
	type Reading,
	suggestionCount,
	suggestionsTaken,
} from "@/features/intake/v2/heard";
import type { Intake } from "@/features/intake/v2/intake-data";
import {
	type IntakeV2Action,
	initialIntakeV2State,
	intakeV2Reducer,
	voiceAnswer,
} from "@/features/intake/v2/machine";
import { useIntakeV2Complete } from "@/features/intake/v2/use-intake-v2-complete";
import {
	type ReadOutcome,
	useReadFirstAnswer,
} from "@/features/intake/v2/use-read-first-answer";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";

/** Long enough to see the cards being sorted, even when the read fails at once. */
const MIN_SORT_MS = 1500;

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

const isSafety = (outcome: ReadOutcome) =>
	"reading" in outcome && outcome.reading.route === "safety";

export function useIntakeFlow(initialName: string): Intake {
	const [state, dispatch] = useReducer(
		intakeV2Reducer,
		initialName,
		initialIntakeV2State
	);
	const posthog = usePostHog();
	const complete = useIntakeV2Complete();
	const readAnswer = useReadFirstAnswer();
	const { isPlus } = usePlusEntitlement();
	const { toast } = useToast();

	const followUpSeen = useRef<FollowUp | null>(null);
	/** Dispatches in turn, and counts Flux's follow-up once, when the card it is about comes up. */
	const go = (...actions: IntakeV2Action[]) => {
		const next = actions.reduce(intakeV2Reducer, state);
		const { followUp } = next;
		if (
			next.step === "heard" &&
			followUp &&
			followUp !== followUpSeen.current &&
			CARDS[next.card]?.field === followUp.field
		) {
			followUpSeen.current = followUp;
			trackFollowUpShown(posthog, followUp.field);
		}
		for (const action of actions) {
			dispatch(action);
		}
	};

	const onLateRead = useEffectEvent((reading: Reading | null) => {
		if (reading?.route !== "safety" || state.safetyRouted) {
			return;
		}
		trackSafetyLate(posthog, reading.safeguardLevel, state.step);
		dispatch({ resources: reading.resources, type: "LATE_SAFETY" });
	});

	const startRead = useEffectEvent(async () => {
		const shown = wait(MIN_SORT_MS);
		const outcome = await readAnswer(state.answer);
		if (!isSafety(outcome)) {
			await shown;
		}
		return outcome;
	});
	const onRead = useEffectEvent((outcome: ReadOutcome) => {
		if ("fallback" in outcome) {
			trackReadFallback(posthog, outcome.fallback);
			go({ type: "READ_FAILED" });
			if ("late" in outcome) {
				outcome.late.then((reading) => onLateRead(reading));
			}
			return;
		}
		if (outcome.reading.route === "safety") {
			trackSafetyRouted(posthog, outcome.reading.safeguardLevel);
		}
		go({ reading: outcome.reading, type: "READ_DONE" });
	});
	// Reads the first answer on arrival at `interpret`, from the state it arrived with.
	// biome-ignore lint/plugin/no-unreasoned-effect: starts the async first read when the reducer reaches interpret.
	useEffect(() => {
		if (state.step !== "interpret") {
			return;
		}
		let live = true;
		startRead().then((outcome) => {
			if (live) {
				onRead(outcome);
			}
		});
		return () => {
			live = false;
		};
	}, [state.step]);

	const writing = useRef(false);
	const write = useEffectEvent(async () => {
		const written = await complete(state);
		writing.current = false;
		if (!written) {
			dispatch({ type: "COMPLETE_FAILED" });
		}
	});
	// Saves on arrival at `done`; `writing` keeps a re-render from saving twice.
	// biome-ignore lint/plugin/no-unreasoned-effect: starts the async save when the reducer reaches done.
	useEffect(() => {
		if (state.step !== "done" || writing.current) {
			return;
		}
		writing.current = true;
		write();
	}, [state.step]);

	const finishCard = (...actions: IntakeV2Action[]) => {
		const card = CARDS[state.card];
		if (state.step !== "heard" || !card) {
			return;
		}
		const next = actions.reduce(intakeV2Reducer, state);
		trackCardDone(posthog, card.field, answered(next.heard, card));
		if (next.step === "name") {
			trackHeardConfirmed(
				posthog,
				state.read ?? "pick_list",
				chipChanges(state.readAs, next.heard),
				{
					shown: suggestionCount(state.suggested),
					taken: suggestionsTaken(state.suggested, next.heard),
				}
			);
		}
		go(...actions);
	};

	return {
		actions: {
			answerCard: (chip) =>
				finishCard({ chip, type: "PICK" }, { type: "NEXT_CARD" }),
			back: () => dispatch({ type: "BACK" }),
			continueFromSafety: () => dispatch({ type: "SAFETY_CONTINUE" }),
			draft: (text) => dispatch({ text, type: "DRAFT_CHANGE" }),
			exitPlus: (outcome) => dispatch({ outcome, type: "PLUS_EXIT" }),
			exitPlusToSafety: (outcome) =>
				dispatch({ outcome, type: "PLUS_SAFETY_EXIT" }),
			keepName: () => dispatch({ entitled: isPlus, type: "KEEP_NAME" }),
			listened: (transcript) => {
				const answer = voiceAnswer(transcript);
				if (answer) {
					trackAnswerGiven(posthog, "voice", answer);
				}
				dispatch({ transcript, type: "LISTEN_DONE" });
			},
			micFailed: (reason) => dispatch({ reason, type: "MIC_UNAVAILABLE" }),
			nextCard: () => finishCard({ type: "NEXT_CARD" }),
			openFailed: (label) => toast.show({ label, variant: "default" }),
			pick: (chip) => dispatch({ chip, type: "PICK" }),
			rename: (name) => dispatch({ name, type: "NAME_CHANGE" }),
			reply: (text) => {
				trackAnswerGiven(posthog, "quick_reply", text);
				dispatch({ text, type: "QUICK_REPLY" });
			},
			send: () => {
				const send = { type: "SEND" } as const;
				if (intakeV2Reducer(state, send).step === "interpret") {
					trackAnswerGiven(posthog, "typed", state.draft.trim());
				}
				dispatch(send);
			},
			skip: () => {
				trackAnswerGiven(posthog, "skipped", "");
				dispatch({ type: "SKIP" });
			},
			skipCard: () => finishCard({ type: "SKIP_CARD" }),
			storeCall: (active) => dispatch({ active, type: "STORE_CALL" }),
			talk: () => dispatch({ type: "START_LISTENING" }),
			type: () => dispatch({ type: "START_TYPING" }),
		},
		state,
	};
}
