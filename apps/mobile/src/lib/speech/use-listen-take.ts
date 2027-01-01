import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useVoiceInput, type VoiceStart } from "@/lib/speech/use-voice-input";

export type MicFailure = "denied" | "unavailable";

const MAX_TAKE_SECONDS = 120;
const STOP_GRACE_MS = 2000;
const SECOND_MS = 1000;

interface Handlers {
	/** Send mic levels too, for `useVoiceLevels`. */
	levels?: boolean;
	maxSeconds?: number;
	onDone: (transcript: string) => void;
	onUnavailable: (reason: MicFailure) => void;
}

export function useListenTake({
	onDone,
	onUnavailable,
	levels = false,
	maxSeconds = MAX_TAKE_SECONDS,
}: Handlers) {
	const voice = useVoiceInput();
	const [seconds, setSeconds] = useState(0);
	const [stopping, setStopping] = useState(false);
	const startSent = useRef<boolean>(false);
	const recognizing = useRef<boolean>(false);
	const finished = useRef<boolean>(false);

	const finish = (words: string) => {
		if (!finished.current) {
			finished.current = true;
			onDone(words);
		}
	};

	const giveUp = (reason: MicFailure) => {
		if (!finished.current) {
			finished.current = true;
			onUnavailable(reason);
		}
	};

	const stop = () => {
		if (stopping || finished.current) {
			return;
		}
		if (!recognizing.current) {
			voice.abortRecording();
			finish(voice.partialTranscript);
			return;
		}
		setStopping(true);
		voice.stopRecording();
	};

	const begin = useEffectEvent(() => voice.startRecording({ levels }));
	const abort = useEffectEvent(() => voice.abortRecording());
	const onStartOutcome = useEffectEvent((outcome: VoiceStart) => {
		startSent.current = outcome === "started";
		if (outcome === "denied" || outcome === "unavailable") {
			giveUp(outcome);
		} else if (outcome === "left") {
			finish("");
		}
	});

	// biome-ignore lint/plugin/no-unreasoned-effect: starts speech recognition on mount and aborts it on unmount.
	useEffect(() => {
		let live = true;
		const run = async () => {
			const outcome = await begin();
			if (live) {
				onStartOutcome(outcome);
			}
		};
		run();
		return () => {
			live = false;
			abort();
		};
	}, []);

	const onRecognizer = useEffectEvent(
		(recording: boolean, error: string | null) => {
			if (recording) {
				recognizing.current = true;
				return;
			}
			if (error && !startSent.current) {
				return;
			}
			if (error && !voice.partialTranscript.trim()) {
				giveUp("unavailable");
				return;
			}
			if (recognizing.current || error) {
				finish(voice.partialTranscript);
			}
		}
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: reacts to the native recognizer's recording state and errors.
	useEffect(() => {
		onRecognizer(voice.isRecording, voice.error);
	}, [voice.isRecording, voice.error]);

	const onGraceOver = useEffectEvent(() => {
		voice.abortRecording();
		finish(voice.partialTranscript);
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a grace timer after stop, before the take is finished.
	useEffect(() => {
		if (!stopping) {
			return;
		}
		const timer = setTimeout(onGraceOver, STOP_GRACE_MS);
		return () => clearTimeout(timer);
	}, [stopping]);

	const tick = useEffectEvent(() => {
		const elapsed = seconds + 1;
		setSeconds(elapsed);
		if (elapsed >= maxSeconds) {
			stop();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a one-second interval while recording, up to the take's limit.
	useEffect(() => {
		if (!voice.isRecording) {
			return;
		}
		const timer = setInterval(tick, SECOND_MS);
		return () => clearInterval(timer);
	}, [voice.isRecording]);

	return {
		listening: voice.isRecording,
		seconds,
		stop,
		stopping,
		transcript: voice.partialTranscript,
	};
}
