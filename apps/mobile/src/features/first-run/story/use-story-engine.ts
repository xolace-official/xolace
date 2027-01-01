import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { Presets } from "react-native-pulsar";
import { useFrameCallback, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
	playGentlePresence,
	playOnboardingEntrance,
	playSoftPress,
	useProcessingBreathHaptic,
} from "@/lib/haptics";
import { useLive } from "@/lib/motion/clock";
import { useFirstRunContext } from "../first-run-data";
import { nextNow } from "../first-run-motion";
import type { AuthProvider } from "../use-sign-in";
import {
	AUTH,
	authOk,
	authReset,
	beginAuth,
	EV,
	freshStory,
	goBeat,
	LANDING,
	OPEN,
	PROV,
	type SEng,
	stepStory,
	storySettled,
} from "./story-scene";
import { useStoryScene } from "./use-story-scene";

/**
 * Runs the first run on the UI thread and keeps the few things React needs to know: the
 * beat, whether the seat is open, and where sign-in has got to.
 */
export function useStoryEngine() {
	const { state, actions } = useFirstRunContext();
	const { ready, scene } = state;
	const seat = state.start === "seat";
	const start = scene?.beat ?? (state.start === "story" ? 0 : LANDING);
	const eng = useSharedValue(
		freshStory(state.reduced, start, scene?.at ?? -1, seat)
	);
	const [beat, setBeat] = useState(start);
	const [open, setOpen] = useState(seat);
	const [signing, setSigning] = useState<AuthProvider | null>(
		scene?.auth ?? null
	);
	const [seated, setSeated] = useState(
		scene?.auth !== undefined && (scene.aa ?? 0) >= AUTH.seated
	);
	const [succeeded, setSucceeded] = useState(false);
	const handedOff = useRef(false);
	const breath = useProcessingBreathHaptic();
	const landing = useRef(state.start === "landing");
	useStoryScene(eng, scene);
	// biome-ignore lint/plugin/no-unreasoned-effect: feeds the screen reader setting (AccessibilityInfo) into the story engine.
	useEffect(() => {
		let alive = true;
		const setSr = (sr: boolean) => {
			if (alive) {
				eng.modify((e) => {
					"worklet";
					e.sr = sr;
					return e;
				});
			}
		};
		AccessibilityInfo.isScreenReaderEnabled().then(setSr);
		const sub = AccessibilityInfo.addEventListener(
			"screenReaderChanged",
			setSr
		);
		return () => {
			alive = false;
			sub.remove();
		};
	}, [eng]);

	const onEvents = (ev: number, b: number) => {
		if (ev & EV.opening && landing.current) {
			playOnboardingEntrance();
		}
		const leaving = landing.current && (ev & (EV.beat | EV.seat)) !== 0;
		if (leaving) {
			landing.current = false;
			playGentlePresence();
			actions.leaveLanding();
		}
		if (ev & EV.beat) {
			if (!leaving) {
				Presets.System.selection();
			}
			setBeat(b);
		}
		if (ev & EV.seat) {
			if (!leaving) {
				playSoftPress();
			}
			setOpen(true);
		}
		if (ev & EV.closed) {
			playSoftPress();
			setOpen(false);
		}
		if (ev & EV.seated) {
			Presets.bloom();
			setSeated(true);
		}
		if (ev & EV.intake) {
			handedOff.current = true;
			actions.seated();
		}
		if (ev & EV.rumble) {
			breath();
		}
		if (ev & EV.tick) {
			Presets.System.selection();
		}
	};

	// Everything drawn here follows the engine, so stopping it stops the dots too: under the
	// gift code sheet, or while the app isn't in front. It goes on from the same moment.
	const running = useLive(false) && ready;
	const frames = useFrameCallback((f) => {
		if (storySettled(eng.get())) {
			return;
		}
		let ev = 0;
		let b = 0;
		// A plain closure: it runs here on the UI thread, so `ev` and `b` come back out.
		eng.modify((e) => {
			const was = e.now;
			e.now = nextNow(was, f);
			if (e.t0 === 0) {
				e.ev |= EV.opening;
				e.t0 = e.now;
				e.tb = e.now;
				if (e.seatAt === 0) {
					// Someone back to sign in: behind the seat, the landing has long since opened.
					e.seatAt = e.now;
					e.t0 = e.now - OPEN.over;
				}
			}
			stepStory(e, was === 0 ? 16 : e.now - was);
			const { ev: nextEv } = e;
			ev = nextEv;
			e.ev = 0;
			b = e.beat;
			return e;
		});
		if (ev) {
			scheduleOnRN(onEvents, ev, b);
		}
	}, false);
	// biome-ignore lint/plugin/no-unreasoned-effect: runs the Reanimated frame callback only while the first run is in front.
	useEffect(() => {
		frames.setActive(running);
		return () => frames.setActive(false);
	}, [frames, running]);

	const lost = succeeded && !state.sessionHeld;
	// biome-ignore lint/plugin/no-unreasoned-effect: rewinds the story engine (a UI-thread shared value) to sign-in when a seat is lost before handoff.
	useEffect(() => {
		if (!lost || handedOff.current) {
			return;
		}
		eng.modify((e) => {
			"worklet";
			authReset(e);
			return e;
		});
		setSucceeded(false);
		setSeated(false);
		setSigning(null);
	}, [lost, eng]);

	const act = (fn: (e: SEng) => void) =>
		eng.modify((e) => {
			"worklet";
			fn(e);
			return e;
		});
	/** `coalY`: the height on the board of the button tapped, where the coal comes out. */
	const signIn = async (provider: AuthProvider, coalY: number) => {
		if (signing) {
			return;
		}
		setSigning(provider);
		const prov = provider === "apple" ? PROV.apple : PROV.google;
		act((e) => {
			"worklet";
			beginAuth(e, prov, coalY);
		});
		const outcome = await actions.signIn(provider);
		if (outcome === "signed-in") {
			act((e) => {
				"worklet";
				authOk(e);
			});
			setSucceeded(true);
			return;
		}
		act((e) => {
			"worklet";
			authReset(e);
		});
		setSigning(null);
	};
	const step = (by: number) =>
		act((e) => {
			"worklet";
			goBeat(e, e.beat + by);
		});
	return {
		act,
		beat,
		eng,
		open,
		reduced: state.reduced,
		seated,
		signIn,
		signing,
		step,
	};
}
