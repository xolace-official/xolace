import { useConversation } from "@elevenlabs/react-native";
import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { stripAudioTags } from "@xolace/backend/convex/ai/talk/audioTags";
import { TALK_CEILING_MS, wrapUpMs } from "@xolace/backend/convex/talk/clock";
import { hasSpokenContent } from "@xolace/backend/shared";
import { useAction, useMutation } from "convex/react";
import { AudioModule } from "expo-audio";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { endWithRetry } from "@/features/talk/end-with-retry";
import { type ThreadLine, useThread } from "@/features/talk/use-thread";
import { TALK_COPY } from "./copy";
import { talkErrorMessage } from "./talk-model";

export type Presence =
	| "Connecting…"
	| "Ending…"
	| "Listening"
	| "Thinking…"
	| "Speaking"
	| "Mic off";

const lift = (v: number) => Math.min(1, Math.sqrt(Math.max(0, v)));

function presenceOf(s: {
	connected: boolean;
	ending: boolean;
	isMuted: boolean;
	isSpeaking: boolean;
	thinking: boolean;
}): Presence {
	if (s.ending) {
		return "Ending…";
	}
	if (!s.connected) {
		return "Connecting…";
	}
	if (s.isSpeaking) {
		return "Speaking";
	}
	if (s.thinking) {
		return "Thinking…";
	}
	return s.isMuted ? "Mic off" : "Listening";
}

/** A reopening carries on its own talk; else a check-in's, else a new one. */
const startArgs = (
	reopen: Id<"sessions"> | undefined,
	checkIn: Id<"follow_up_cards"> | undefined
) => {
	if (reopen) {
		return { reopen };
	}
	return checkIn ? { checkIn } : {};
};

export function useTalk(
	reopen?: {
		sessionId: Id<"sessions">;
		thread: ThreadLine[];
	},
	/** The check-in this talk was opened from (#1108): it starts knowing it. */
	checkIn?: Id<"follow_up_cards">
) {
	const startTalk = useAction(api.talk.live.start);
	const attachConversation = useMutation(api.talk.session.attachConversation);
	const endTalk = useMutation(api.talk.session.end);
	const markMirrorLater = useMutation(api.talk.session.markMirrorLater);
	const thread = useThread(reopen?.thread);
	const sessionRef = useRef<Id<"sessions"> | null>(null);
	const lastTyped = useRef<string | null>(null);
	const [sessionId, setSessionId] = useState<Id<"sessions"> | null>(null);
	const [started, setStarted] = useState(false);
	const [wasLive, setWasLive] = useState(false);
	const [endsAt, setEndsAt] = useState<number | null>(null);
	const [clockFromS, setClockFromS] = useState(
		wrapUpMs(TALK_CEILING_MS) / 1000
	);
	const [thinking, setThinking] = useState(false);
	const [ending, setEnding] = useState(false);
	const mirrorLater = useRef<boolean>(false);
	const mounted = useRef<boolean>(true);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the voice session's async callbacks whether the hook is still mounted.
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const [error, setError] = useState<string | null>(null);
	const level = useSharedValue(0);
	const micLevel = useSharedValue(0);

	const finish = async () => {
		const liveId = sessionRef.current;
		sessionRef.current = null;
		if (!liveId) {
			return;
		}
		setEnding(true);
		const later = mirrorLater.current;
		try {
			if (
				(await endWithRetry(() =>
					endTalk(
						later
							? { mirrorLater: true, sessionId: liveId }
							: { sessionId: liveId }
					)
				)) ||
				later
			) {
				if (mounted.current) {
					router.dismissTo("/reflect");
				}
			} else {
				setEnding(false);
				setStarted(false);
				setWasLive(false);
				setError("Nothing was said, so there's no mirror.");
			}
		} catch (e) {
			setEnding(false);
			setError(talkErrorMessage(e, TALK_COPY.live.endFailed));
		}
	};

	const convo = useConversation({
		onAudioAlignment: (a) => {
			setThinking(false);
			thread.spoken(a);
		},
		onConnect: ({ conversationId }) => {
			setWasLive(true);
			if (sessionRef.current) {
				attachConversation({
					conversationId,
					sessionId: sessionRef.current,
				}).catch(console.warn);
			}
		},
		onDisconnect: () => {
			finish();
		},
		onError: (message) => {
			if (!sessionRef.current) {
				return;
			}
			setError(message);
			if (status !== "connected") {
				setStarted(false);
				const liveId = sessionRef.current;
				sessionRef.current = null;
				if (liveId) {
					endTalk({ sessionId: liveId }).catch(console.warn);
				}
			}
		},
		onInterruption: () => thread.interrupted(),
		onMessage: ({ message, role }) => {
			if (role === "user") {
				if (message === lastTyped.current) {
					lastTyped.current = null;
					return;
				}
				if (!hasSpokenContent(message)) {
					return;
				}
				setThinking(true);
				thread.heard(message);
			} else {
				lastTyped.current = null;
				setThinking(false);
				thread.said(stripAudioTags(message));
			}
		},
	});
	const {
		status,
		isSpeaking,
		isMuted,
		setMuted,
		getInputVolume,
		getOutputVolume,
	} = convo;
	const connected = status === "connected";

	// biome-ignore lint/plugin/no-unreasoned-effect: polls the voice session's mic and speaker volume into the levels (Reanimated shared values) while connected.
	useEffect(() => {
		if (!connected) {
			return;
		}
		const id = setInterval(() => {
			const mic = isMuted ? 0 : lift(getInputVolume());
			micLevel.set(withTiming(mic, { duration: 80 }));
			level.set(
				withTiming(Math.max(mic, lift(getOutputVolume())), { duration: 80 })
			);
		}, 80);
		return () => {
			clearInterval(id);
			micLevel.set(withTiming(0, { duration: 80 }));
			level.set(withTiming(0, { duration: 80 }));
		};
	}, [connected, isMuted, getInputVolume, getOutputVolume, level, micLevel]);

	const presence = presenceOf({
		connected,
		ending,
		isMuted,
		isSpeaking,
		thinking,
	});

	return {
		clockFromS,
		connected,
		end() {
			mirrorLater.current = false;
			setEnding(true);
			convo.endSession();
		},
		endsAt,
		endWithoutMirror() {
			mirrorLater.current = true;
			setEnding(true);
			const liveId = sessionRef.current;
			if (liveId) {
				endWithRetry(() => markMirrorLater({ sessionId: liveId })).catch(
					console.warn
				);
			}
			convo.endSession();
		},
		error,
		isMuted,
		level,
		live: connected && !ending,
		micLevel,
		presence,
		send(text: string) {
			const line = text.trim();
			if (!(line && connected) || ending) {
				return;
			}
			lastTyped.current = line;
			thread.typed(line);
			setThinking(true);
			convo.sendUserMessage(line);
		},
		sessionId,
		async start() {
			setError(null);
			mirrorLater.current = false;
			setEnding(false);
			const { granted } = await AudioModule.requestRecordingPermissionsAsync();
			if (!granted) {
				return setError(
					"A talk needs the microphone. You can allow it in Settings."
				);
			}
			if (!mounted.current) {
				return;
			}
			setStarted(true);
			try {
				const {
					token,
					sessionId: startedId,
					talkKey,
					msLeft,
					ceilingS,
					voiceId,
					speed,
					firstMessage,
				} = await startTalk(startArgs(reopen?.sessionId, checkIn));
				if (!mounted.current) {
					endTalk({ sessionId: startedId }).catch(console.warn);
					return;
				}
				sessionRef.current = startedId;
				setSessionId(startedId);
				setEndsAt(Date.now() + msLeft);
				setClockFromS(wrapUpMs(ceilingS * 1000) / 1000);
				convo.startSession({
					conversationToken: token,
					customLlmExtraBody: { sessionId: startedId, talkKey },
					// Voice and pace fixed until the talk ends (#603); the greeting names
					// the companion (#583). Needs the voice, speed and first message overrides on.
					overrides: { agent: { firstMessage }, tts: { speed, voiceId } },
				});
			} catch (e) {
				setStarted(false);
				setError(talkErrorMessage(e, TALK_COPY.start.couldNotStart));
			}
		},
		started,
		toggleMic() {
			// Once the room drops or End is tapped the SDK has released its
			// conversation, and setMuted throws (REACT-NATIVE-7C).
			if (connected && !ending) {
				setMuted(!isMuted);
			}
		},
		turns: thread.turns,
		wasLive,
	};
}
