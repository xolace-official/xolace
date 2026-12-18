import { useEffect } from "react";
import type { SharedValue } from "react-native-reanimated";
import { DRIFT, type PEng } from "./promise-scene";

export interface PromiseScene {
	account?: boolean;
	at?: number;
	handoffAt?: number;
	namedAt?: number;
}

const HELD_DRIFT_MS = 6000;
const MS = 1000;

export function usePromiseScene(
	eng: SharedValue<PEng>,
	scene: PromiseScene | undefined
) {
	const handoffAt = scene?.handoffAt ?? -1;
	const account = scene?.account ?? false;
	const namedAt = scene?.namedAt ?? -1;
	// biome-ignore lint/plugin/no-unreasoned-effect: feeds the hold, handoff and name times into the scene engine (a UI-thread shared value).
	useEffect(() => {
		eng.modify((e) => {
			"worklet";
			if (e.hold >= 0 && !e.rm) {
				e.off += (DRIFT * Math.min(e.hold, HELD_DRIFT_MS)) / MS;
			}
			if (handoffAt >= 0) {
				e.xHold = handoffAt;
				e.tx = 0;
				e.acct = account;
			}
			if (namedAt >= 0) {
				e.ni = 0;
				e.nHold = namedAt;
			}
			return e;
		});
	}, [eng, handoffAt, account, namedAt]);
}
