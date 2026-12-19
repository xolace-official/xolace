import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { COPY } from "../../copy";
import { reportFailure } from "../../session/report-failure";
import type { useReflectionMachine } from "../../session/use-reflection-machine";

type Machine = ReturnType<typeof useReflectionMachine>;

export function useDictationTakes(m: Machine, text: string) {
	const before = useRef<string>("");
	const cancelled = useRef<boolean>(false);
	const starting = useRef<boolean>(false);
	const [stopOnStart, setStopOnStart] = useState(false);
	const [takeN, setTakeN] = useState(0);
	const [wasListening, setWasListening] = useState(m.isRecording);
	if (m.isRecording !== wasListening) {
		setWasListening(m.isRecording);
		if (!(m.isRecording || cancelled.current)) {
			setTakeN((n) => n + 1);
		}
	}

	// The upsell opening drops a stop that waited for the take to start.
	const upsellOpen = m.dictationUpsell.isOpen;
	const [wasUpsellOpen, setWasUpsellOpen] = useState(upsellOpen);
	if (upsellOpen !== wasUpsellOpen) {
		setWasUpsellOpen(upsellOpen);
		if (upsellOpen) {
			setStopOnStart(false);
		}
	}

	const stopReleasedTake = useEffectEvent(() => {
		starting.current = false;
		if (stopOnStart) {
			setStopOnStart(false);
			m.startVoiceFromTyping();
		}
	});
	const { isRecording } = m;
	// biome-ignore lint/plugin/no-unreasoned-effect: stops a take (the speech recognizer) released before it started, once it's recording.
	useEffect(() => {
		if (isRecording) {
			stopReleasedTake();
		}
	}, [isRecording]);

	return {
		cancel: () => {
			cancelled.current = true;
			setStopOnStart(false);
			m.abortRecording();
			m.dispatch({ text: before.current, type: "TEXT_CHANGE" });
			toast(COPY.write.cancelled);
		},
		start: () => {
			if (m.isRecording || starting.current) {
				return;
			}
			before.current = text;
			cancelled.current = false;
			setStopOnStart(false);
			starting.current = true;
			m.startVoiceFromTyping()
				.catch(reportFailure)
				.finally(() => {
					starting.current = false;
				});
		},
		stop: () => {
			if (m.isRecording) {
				m.startVoiceFromTyping();
			} else if (starting.current) {
				setStopOnStart(true);
			}
		},
		takeN,
	};
}
