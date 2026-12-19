import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useConvex, useQuery } from "convex/react";
import {
	getRecordingPermissionsAsync,
	requestRecordingPermissionsAsync,
} from "expo-audio";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { useCredits } from "@/lib/credits/use-credits";
import { playAffirmativePress } from "@/lib/haptics";
import { sendRoute } from "@/lib/navigation-gate";
import { talkCredits } from "@/lib/talk/talk-time";
import { useCompanionName } from "@/lib/talk/use-companion-name";
import { useTalkStyle } from "@/lib/talk/use-talk-style";
import { useVoicePreview } from "@/lib/talk/use-voice-preview";
import { useSingleFlight } from "@/lib/use-single-flight";
import { TALK_COPY } from "./copy";
import type { TalkScreen } from "./talk-data";
import { isLow, phaseOf, resourceUrl } from "./talk-model";
import { useTalk } from "./use-talk";
import type { ThreadLine } from "./use-thread";

interface Reopen {
	sessionId: Id<"sessions">;
	thread: ThreadLine[];
}

export function useReopenedThread(): Reopen | "loading" | undefined {
	const { reopen } = useLocalSearchParams<{ reopen?: string }>();
	const sessionId = reopen as Id<"sessions"> | undefined;
	const convex = useConvex();
	// Each read keeps the session it's for, so a reopen of another session never
	// shows the last one's lines, nor a late answer for it.
	const [read, setRead] = useState<{
		sessionId: Id<"sessions">;
		thread: ThreadLine[] | Error;
	} | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the talk's thread from the server (Convex) once there's a session.
	useEffect(() => {
		if (!sessionId) {
			return;
		}
		let cancelled = false;
		const keep = (lines: ThreadLine[] | Error) => {
			if (!cancelled) {
				setRead({ sessionId, thread: lines });
			}
		};
		convex.query(api.talk.turns.thread, { sessionId }).then(keep, keep);
		return () => {
			cancelled = true;
		};
	}, [convex, sessionId]);
	if (!sessionId) {
		return;
	}
	const thread = read?.sessionId === sessionId ? read.thread : undefined;
	if (thread instanceof Error) {
		throw thread;
	}
	return thread ? { sessionId, thread } : "loading";
}

export function useTalkScreenData(reopen?: Reopen): TalkScreen {
	// Talk it through on a check-in (#1108) names the card it came from.
	const { checkIn } = useLocalSearchParams<{ checkIn?: string }>();
	const talk = useTalk(reopen, checkIn as Id<"follow_up_cards"> | undefined);
	const style = useTalkStyle(usePlusEntitlement().status !== "free");
	const credits = talkCredits(useCredits());
	const name = useCompanionName();
	const preview = useVoicePreview();
	const help =
		useQuery(
			api.talk.safety.help,
			talk.sessionId ? { sessionId: talk.sessionId } : "skip"
		) ?? null;
	const [micAsk, setMicAsk] = useState(false);
	const { busy: starting, run: runStart } = useSingleFlight();
	const [startError, setStartError] = useState<string | null>(null);
	const justEnded = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: reads the mic permission (expo-audio) once.
	useEffect(() => {
		getRecordingPermissionsAsync()
			.then((p) => setMicAsk(p.status === "undetermined"))
			.catch(() => setMicAsk(false));
	}, []);
	const startReopened = useEffectEvent(() => {
		if (reopen) {
			talk.start();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: starts the talk (the voice session) on mount when reopened.
	useEffect(() => startReopened(), []);
	// The server's refusal, when the app couldn't tell first (credits still
	// loading, or spent elsewhere): offer the way to more, as a low start does.
	// It can land after the app lock locks, so it waits for unlock (#1140).
	// biome-ignore lint/plugin/no-unreasoned-effect: opens More talk time (the router, after unlock) when the server refuses for time used.
	useEffect(() => {
		if (talk.error === TALK_COPY.start.timeUsed) {
			sendRoute({ action: "push", href: "/more-talk-time" });
		}
	}, [talk.error]);
	// Only an error that arrives after "Just end" cancels the toast: one from earlier in the
	// talk stays set until the next start.
	const errorAtEnd = useRef<string | null>(null);
	const leave = useEffectEvent(() => {
		if (justEnded.current && talk.error === errorAtEnd.current) {
			toast(TALK_COPY.live.ended);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: shows the ended toast on unmount when the talk just ended.
	useEffect(() => () => leave(), []);

	return {
		actions: {
			begin() {
				runStart(async () => {
					justEnded.current = false;
					setStartError(null);
					preview.stop();
					if (talk.started) {
						return;
					}
					if (isLow(credits)) {
						router.push("/more-talk-time");
						return;
					}
					playAffirmativePress();
					const { granted } = await requestRecordingPermissionsAsync();
					setMicAsk(false);
					if (!granted) {
						toast(TALK_COPY.start.micOff, {
							action: {
								label: TALK_COPY.start.openSettings,
								onPress: () => {
									Linking.openSettings();
								},
							},
							variant: "warning",
						});
						return;
					}
					await talk.start();
				}).catch(() => setStartError(TALK_COPY.start.couldNotStart));
			},
			end() {
				justEnded.current = false;
				talk.end();
			},
			justEnd() {
				justEnded.current = true;
				errorAtEnd.current = talk.error;
				talk.endWithoutMirror();
			},
			openHelp: () => router.push("/crisis-resources?from=talk"),
			openKept: () => router.push("/talk-kept"),
			openResource(resource) {
				const url = resourceUrl(resource);
				if (url) {
					Linking.openURL(url).catch(() =>
						toast(TALK_COPY.live.cantOpen(resource.type))
					);
				}
			},
			openStyle: () => router.push("/talk-style"),
			pickVoice(voice) {
				if (voice !== style.voice) {
					style.setVoice(voice);
				}
				preview.toggle(voice);
			},
			send: talk.send,
			setLook: style.setLook,
			setView: style.setView,
			stopSample: preview.stop,
			toggleMic: talk.toggleMic,
		},
		state: {
			clockFromS: talk.clockFromS,
			credits,
			directness: style.directness,
			endsAt: talk.connected ? talk.endsAt : null,
			error: talk.error ?? startError,
			help,
			live: talk.live,
			look: style.look,
			micAsk,
			micLevel: talk.micLevel,
			muted: talk.isMuted,
			name,
			pace: style.pace,
			phase: phaseOf(talk, reopen !== undefined),
			presence: talk.presence,
			reopened: reopen !== undefined,
			sample: preview.playingSlug,
			starting,
			turns: talk.turns,
			view: style.view,
			voice: style.voice,
		},
	};
}
