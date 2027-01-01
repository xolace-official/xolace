import { usePanGesture } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import {
	goBeat,
	hurryOpening,
	LANDING,
	LEFT_TAP,
	type SEng,
	SWIPE,
} from "./story-scene";

const SLOP = 10;
const TAP_MS = 350;

/**
 * One finger on the first run. Any touch stirs the dots under it and holds the bars; a tap
 * or a swipe changes card; a press and hold lets Vent's dots go. The landing has its own
 * buttons, so there a tap only hurries the opening and a swipe starts the story.
 */
export function useStoryGesture(
	eng: SharedValue<SEng>,
	dx: number,
	dy: number
) {
	return usePanGesture({
		minDistance: 0,
		onBegin: (ev) => {
			eng.modify((e) => {
				"worklet";
				if (e.seatAt >= 0) {
					return e;
				}
				e.down = true;
				e.moved = false;
				e.sx = ev.x - dx;
				e.sy = ev.y - dy;
				e.lx = e.sx;
				e.ly = e.sy;
				e.t0d = e.now;
				return e;
			});
		},
		onFinalize: () => {
			eng.modify((e) => {
				"worklet";
				if (!e.down) {
					return e;
				}
				e.down = false;
				const mx = e.lx - e.sx;
				const my = e.ly - e.sy;
				if (Math.abs(mx) > SWIPE && Math.abs(mx) > Math.abs(my)) {
					goBeat(e, e.beat + (mx < 0 ? 1 : -1));
				} else if (!e.moved && e.now - e.t0d < TAP_MS) {
					if (e.beat === LANDING) {
						hurryOpening(e);
					} else {
						goBeat(e, e.beat + (e.sx < LEFT_TAP ? -1 : 1));
					}
				}
				return e;
			});
		},
		onUpdate: (ev) => {
			eng.modify((e) => {
				"worklet";
				if (e.down) {
					e.lx = ev.x - dx;
					e.ly = ev.y - dy;
					e.moved = e.moved || Math.hypot(e.lx - e.sx, e.ly - e.sy) > SLOP;
				}
				return e;
			});
		},
	});
}
