import type { SharedValue } from "react-native-reanimated";

export type VentStage = "idle" | "recording" | "processing" | "heard" | "gone";

export interface VentReply {
	crisis: boolean;
	words: string;
}

export type VentStart = "started" | "off" | "failed" | "busy";

export interface VentBackend {
	actions: {
		understand: () => void;
		start: () => Promise<VentStart>;
		recordedMs: () => number;
		stop: (atCeiling: boolean) => void;
		burnt: () => void;
		speak: () => Promise<number | null>;
		finish: () => void;
		drop: (reason: "close" | "background" | "unmounted") => void;
		close: () => void;
		leave: () => void;
		openSettings: () => void;
		support: () => void;
	};
	state: {
		stage: VentStage;
		introSeen: boolean;
		capBefore: boolean;
		ceilingMs: number;
		level: SharedValue<number>;
		micOff: boolean;
		reply: VentReply | null;
		capReached: boolean;
	};
}
