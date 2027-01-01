import { ease, seg } from "../first-run-motion";
import { AUTH, ageAuth, ageSeat, type SEng } from "../story/story-scene";

const NOT_YET = 9999;

export function seatAge(e: SEng) {
	"worklet";
	const sa = ageSeat(e);
	return sa < 0 ? NOT_YET : sa;
}

export function seatedOut(e: SEng) {
	"worklet";
	const aa = ageAuth(e);
	if (aa < 0) {
		return 0;
	}
	return e.rm
		? Math.min(1, Math.max(0, (aa - AUTH.seated) / 200))
		: ease(seg(aa, AUTH.seated + 50, AUTH.seated + 400));
}
