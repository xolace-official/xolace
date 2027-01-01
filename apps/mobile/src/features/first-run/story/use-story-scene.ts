import { useEffect } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { AuthProvider } from "../use-sign-in";
import { DUR, LANDING, PROV, type SEng } from "./story-scene";

/** A moment held still, for the dev states. */
export interface StoryScene {
	/** Ms into signing in. */
	aa?: number;
	/** Ms into the landing, the beat or the seat. */
	at?: number;
	auth?: AuthProvider;
	beat?: number;
}

const COAL_Y = { apple: 609, google: 673 } as const;

export function useStoryScene(
	eng: SharedValue<SEng>,
	scene: StoryScene | undefined
) {
	const auth = scene?.auth;
	const aa = scene?.aa ?? 0;
	const at = scene?.at ?? -1;
	// biome-ignore lint/plugin/no-unreasoned-effect: feeds a scene's auth and bar overrides into the story engine (a UI-thread shared value).
	useEffect(() => {
		const prov = auth ? PROV[auth] : PROV.none;
		const coalY = auth ? COAL_Y[auth] : 0;
		eng.modify((e) => {
			"worklet";
			if (prov !== PROV.none) {
				e.authProv = prov;
				e.authAt = 0;
				e.aHold = aa;
				e.coalY = coalY;
			}
			if (at >= 0 && e.hold >= 0 && e.beat !== LANDING) {
				e.bar = Math.min(at, DUR[e.beat] - 1);
			}
			return e;
		});
	}, [eng, auth, aa, at]);
}
