import { api } from "@xolace/backend/api";
import {
	REFINEMENT_MAX_TURNS,
	REFLECTION_INPUT_MAX_CHARS,
} from "@xolace/backend/shared";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { Presets } from "react-native-pulsar";
import { toast } from "@/components/shared/toast";
import { useSessionMode } from "@/context/session-mode-context";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { announce } from "@/lib/announce";
import { useReach } from "@/lib/connection/use-connection";
import { playSoftPress } from "@/lib/haptics";
import { isBegun } from "@/lib/reflect-draft";
import { shownOpening } from "@/lib/shown-opening";
import { useAppStore } from "@/store/store";
import { COPY } from "./copy";
import { useMirrorAudio } from "./mirror/use-mirror-audio";
import { useTalkSayMore } from "./mirror/use-talk-say-more";
import { NUDGE } from "./motion";
import type { ReflectUi, Reflect as ReflectValue } from "./reflect-data";
import {
	holdsArrivals,
	mirrorSentences,
	openingFor,
	pairPhrases,
	resourceRows,
	somethingElse,
	stageOf,
	WRITE_SCREENS,
	waitError,
	waitStageOf,
} from "./reflect-model";
import { reportFailure } from "./session/report-failure";
import { useHeldOpening } from "./session/use-held-opening";
import { useLanding } from "./session/use-landing";
import { useMirrorVersions } from "./session/use-mirror-versions";
import {
	useDayPart,
	useLeftToAsk,
	useMarkShown,
} from "./session/use-opening-questions";
import { useReflectBridge } from "./session/use-reflect-bridge";
import { useReflectionMachine } from "./session/use-reflection-machine";
import { useSoloOffer } from "./session/use-solo-offer";
import { useTypingPause } from "./session/use-typing-pause";
import { useWaitClock } from "./session/use-wait-clock";
import { useWhereNext } from "./session/use-where-next";
import { MAX_TEXTURES } from "./texture-sets";
import { useDictationTakes } from "./write/dictation/use-dictation-takes";

type Machine = ReturnType<typeof useReflectionMachine>;

const FRESH_UI: ReflectUi = {
	care: "main",
	nextPick: null,
	nq: false,
	pickMode: false,
	sayMore: false,
	sel: -1,
};

export function useReflectData(): ReflectValue {
	const m = useReflectionMachine();
	const { state: s, dispatch } = m;
	const { isNight: late } = useSessionMode();
	const reach = useReach();
	const set = useAppStore((st) => st.textureSetId);
	const setTextureSet = useAppStore((st) => st.setTextureSetId);
	const posthog = usePostHog();
	const replySeed = useAppStore((st) => st.replySeed);
	const pending = useAppStore((st) => st.pendingEventPrompt);
	const sheetOpen = useAppStore((st) => st.homeSheetOpen);
	const submitFeedback = useMutation(api.feedback.submit);
	const audio = useMirrorAudio(m.sessionId);
	const talk = useTalkSayMore(m.sessionId);
	const versions = useMirrorVersions(m.sessionId, m.mirrorText, m.turnsCount);

	const [ui, setUi] = useState<ReflectUi>(FRESH_UI);
	const [flash, setFlash] = useState({ line: -1, n: 0 });
	const [liftN, setLiftN] = useState(0);
	const [missTurn, setMissTurn] = useState(-1);
	const [asked, setAsked] = useState<"asking" | "answered" | null>(null);

	const [heard, setHeard] = useState<Machine["sessionId"]>(null);
	const refining = s.screen === "processing" && s.lastFeedbackType !== null;
	const stage = useLanding(
		stageOf(s.screen, { heard: heard !== null, refining })
	);
	const solo = useSoloOffer(m, stage, asked !== null);
	const next = useWhereNext(m, { heard, setHeard, solo });
	const { status: plusStatus } = usePlusEntitlement();
	const openPaywall = usePaywall((p) => p.open);
	const error =
		s.screen === "error"
			? waitError(s.errorMessage, plusStatus, s.errorCode)
			: null;
	const slow = useWaitClock(stage === "wait" && !error);

	const [shown, setShown] = useState(stage);
	if (stage !== shown) {
		setShown(stage);
		if (stage === "write") {
			setUi(FRESH_UI);
		}
	}

	const typingPause = useTypingPause(
		() => dispatch({ type: "PAUSE_TIMEOUT" }),
		late ? NUDGE.nightMs : NUDGE.dayMs
	);
	const takes = useDictationTakes(m, s.entryText);
	const plus = m.plusDictation;

	const draft = { picks: s.selectedTextures, text: s.entryText };
	useReflectBridge(s.screen, holdsArrivals(stage), isBegun(draft), s.unsent);

	const scaffold = s.entryType === "scaffold";
	/** Words that aren't the open session's. With none open, a send failed: they are still theirs. */
	const apart = s.unsent && m.sessionId !== null;
	const sent = m.rawInput || (apart ? "" : s.entryText);
	const first = mirrorSentences(versions.firstText);
	const revised = versions.revisedText
		? mirrorSentences(versions.revisedText)
		: null;
	const shownLines = versions.mv === 2 && revised ? revised : first;
	const paired = pairPhrases(scaffold ? "" : sent, shownLines);
	const chosen = pending && pending.expiresAt > Date.now() ? pending : null;
	const left = useLeftToAsk(chosen, late);
	const looking = stage === "write";
	const part = useDayPart(late);
	const current = openingFor({
		chosen: left.chosen,
		late: left.late,
		line: replySeed,
		picked: left.questions?.[0],
	});
	const { ask, opening } = useHeldOpening({
		asked: openingFor({ chosen: left.chosen, late: left.late, line: null }),
		current,
		draft,
		looking,
		nothingNew: left.noDefault && current.source === "default",
		part,
		pickedAt: chosen?.pickedAt,
		unsent: s.unsent || s.heldSend !== null || WRITE_SCREENS.has(s.screen),
	});
	// A session being picked up again passes through "write" before its own screen.
	// A held send is off the write screen by the time that's known: it counts as it goes.
	useMarkShown(
		(looking || s.heldSend) && m.mayWrite ? opening : null,
		left.swappedAway
	);
	const another = somethingElse(opening, left.questions);
	const nq = s.screen === "clarify" && s.lastFeedbackType === "not_quite";
	const sayMore = s.screen === "clarify" && s.lastFeedbackType === "say_more";

	return {
		actions: {
			answerWhatHappened: (option) => {
				setAsked("answered");
				if (!m.sessionId) {
					return;
				}
				submitFeedback({
					selectedOption: option,
					sessionId: m.sessionId,
					type: "gave_up",
				})
					.then(() =>
						posthog.capture("feedback_submitted", {
							has_option: true,
							has_text: false,
							type: "gave_up",
						})
					)
					.catch(reportFailure);
			},
			askSomethingElse: () => {
				if (another) {
					left.swapAway(opening);
					ask(another);
					announce(another.text, { queue: true });
				}
			},
			cancelSpeaking: takes.cancel,
			choosePath: (path) => {
				setUi((u) => ({ ...u, nextPick: path }));
				if (path !== "solo") {
					solo.pass();
				}
			},
			close: next.close,
			closeNotQuite: () => {
				dispatch({ type: "BACK_TO_MIRROR" });
				setUi((u) => ({ ...u, pickMode: false, sel: -1 }));
			},
			dismissSpaceName: next.dismissSpaceName,
			dismissUpsell: m.dictationUpsell.onNotNow,
			finish: next.finish,
			goPath: next.goPath,
			leaveIt: () => {
				setAsked(asked ?? "asking");
				m.handleGaveUpPathSelection();
			},
			moreTalkTime: () => talk?.openMore(),
			notNow: () => {
				m.handleEscalationDismiss();
			},
			notQuite: (line) => {
				if (line === undefined) {
					setUi((u) => ({ ...u, pickMode: true }));
					toast(COPY.mirror.tapLine);
					return;
				}
				setUi((u) => ({ ...u, pickMode: false, sel: line }));
				if (m.handleNotQuite()) {
					Presets.wobble();
				}
			},
			openHelp: next.openHelp,
			openResource: next.openResource,
			patch: (p) => setUi((u) => ({ ...u, ...p })),
			pickReason: (reason) => {
				dispatch({ reason, type: "MISS_REASON" });
				if (!m.sessionId || missTurn === m.turnsCount) {
					return;
				}
				setMissTurn(m.turnsCount);
				submitFeedback({
					selectedOption: reason,
					sessionId: m.sessionId,
					turnIndex: m.turnsCount,
					type: "mirror_miss",
				}).catch(reportFailure);
			},
			resourcesSeen: () => {
				m.handleEscalationContinue();
			},
			retry: () => {
				m.handleRetry();
			},
			saveSpaceName: next.saveSpaceName,
			sayMore: () => {
				if (talk) {
					talk.open();
				} else if (m.handleSayMore()) {
					Presets.wobble();
				}
			},
			seePlus: () => openPaywall("rate_limit"),
			send: () => {
				const words = s.entryText.trim();
				const taking = plus !== null && plus.phase !== "idle";
				if (taking || !(words || s.selectedTextures.length > 0)) {
					return false;
				}
				typingPause.clearTimer();
				setLiftN((n) => n + 1);
				if (words) {
					m.submitReflection(opening);
				} else {
					m.submitScaffold(opening);
				}
				return true;
			},
			setNqText: (text) => dispatch({ text, type: "CLARIFY_TEXT_CHANGE" }),
			setSet: (to) => {
				if (to === set) {
					return;
				}
				setTextureSet(to);
				playSoftPress();
				posthog.capture("texture_set_changed", { from: set, to });
			},
			setText: (text) => {
				dispatch({
					text: text.slice(0, REFLECTION_INPUT_MAX_CHARS),
					type: "TEXT_CHANGE",
				});
				typingPause.resetTimer();
			},
			setVersion: versions.setVersion,
			showResources: () => {
				setUi((u) => ({ ...u, care: "res" }));
				m.handleEscalationEngage();
			},
			startOver: () => {
				m.handleReset();
			},
			startSpeaking: takes.start,
			stepAway: next.stepAway,
			stopSpeaking: takes.stop,
			submitNotQuite: () => {
				if (!s.clarifyText.trim()) {
					return;
				}
				setUi((u) => ({ ...u, sel: -1 }));
				m.submitClarification();
			},
			tapLine: (line) => setFlash((f) => ({ line, n: f.n + 1 })),
			thatsIt: () => {
				m.handleThatsIt();
			},
			toggleAudio: audio.toggle,
			togglePick: (word) => {
				const picked = s.selectedTextures.includes(word);
				if (!picked && s.selectedTextures.length >= MAX_TEXTURES) {
					toast(COPY.write.fourIsPlenty);
					return;
				}
				dispatch({ type: "TOGGLE_TEXTURE", word });
			},
			upgradeDictation: m.dictationUpsell.onUpgrade,
		},
		state: {
			atCap: m.turnsCount >= REFINEMENT_MAX_TURNS || s.screen === "gave-up",
			audio: { playing: audio.isPlaying, ready: audio.isReady },
			canAskElse: another !== null,
			canSayMore: talk ? talk.offered : true,
			care: ui.care,
			companionName: m.companionName,
			error,
			flash,
			heavy: s.screen === "escalation",
			held: s.heldSend !== null,
			kitOffer: solo.offer,
			landN: versions.landN,
			late,
			liftN,
			listening: m.isRecording,
			mirror: {
				first: pairPhrases(scaffold ? "" : sent, first).mirror,
				revised: revised
					? pairPhrases(scaffold ? "" : sent, revised).mirror
					: null,
			},
			mv: versions.mv,
			nextPick: ui.nextPick,
			nq,
			nqReason: s.missReason,
			nqText: s.clarifyText,
			nudge: s.screen === "typing-nudge",
			outOfTalkTime: talk?.out ?? false,
			pickMode: ui.pickMode,
			picks: s.selectedTextures,
			prompt: shownOpening(opening),
			reach,
			resources: resourceRows(m.escalationResources),
			rewriting: refining,
			sayMore,
			sayMoreHelps:
				m.claimStrength === "reaching" || m.claimStrength === "holding",
			sel: ui.sel,
			sentPicks: apart ? [] : s.selectedTextures,
			set,
			sheetOpen,
			slow,
			spaceNameOpen: next.spaceNameOpen,
			stage,
			streak: next.streak,
			take: {
				note: plus?.phase === "idle" ? plus.note : null,
				remainingMs: plus?.phase === "listening" ? plus.remainingMs : null,
				scribe: plus?.phase === "listening",
				writing: plus?.phase === "writing",
			},
			takeN: takes.takeN,
			text: s.entryText,
			turns: m.turnsCount,
			upsellOpen: m.dictationUpsell.isOpen,
			waitStage: waitStageOf(m.processingStage),
			whatHappened: asked === "asking" && stage === "next",
			yourWords: paired.words,
		},
	};
}
