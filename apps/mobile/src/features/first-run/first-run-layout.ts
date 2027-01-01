import { isWide } from "@/lib/wide-layout";
import { BOARD, type Stage } from "./first-run-motion";

export const BOARD_TITLE_MAX = 1.15;
export const BOARD_TEXT_MAX = 1.35;

interface Control {
	h: number;
	line: number;
	pad: number;
}

export function controlStack(
	top: number,
	gap: number,
	bottom: number,
	controls: readonly Control[],
	fontScale: number
) {
	let lines = 0;
	let fixed = gap * (controls.length - 1);
	for (const c of controls) {
		lines += c.line;
		fixed += c.pad;
	}
	const scale = Math.min(fontScale, (bottom - top - fixed) / lines);
	let y = top;
	return controls.map((c) => {
		const h = Math.max(c.h, Math.floor(c.line * scale + c.pad));
		const box = { h, max: Math.min(scale, (h - c.pad) / c.line), top: y };
		y += box.h + gap;
		return box;
	});
}

export const CONTROLS_BOTTOM = 810;

export const CONTROL_MIN_SCALE = 0.5;

export const SEAT_TITLE_MAX = 1.6;
export const SEAT_TEXT_MAX = 2.4;

/** The board is never drawn smaller than this, however short the screen. */
const MIN_SCALE = 0.7;
/** From under the status bar to under the last control: what a phone has to fit. */
const PHONE_H = CONTROLS_BOTTOM - BOARD.status;

/**
 * The board on a screen of `width` x `height`. A phone keeps the board at scale 1,
 * centred across and hung from the safe area, or shrinks it when the screen is too short
 * for its controls (an iPhone SE). A wide screen (`isWide`) scales it up to fit and
 * centres it both ways. Any other scale than 1 is drawn on a virtual screen of the real
 * one divided by it.
 */
export function stageFor(
	width: number,
	height: number,
	insets: { bottom: number; top: number }
): Stage {
	if (!isWide({ height, width })) {
		const room = height - insets.top - insets.bottom;
		const s = Math.min(1, Math.max(MIN_SCALE, room / PHONE_H));
		const W = width / s;
		return {
			dx: (W - BOARD.w) / 2,
			dy: insets.top / s - BOARD.status,
			H: height / s,
			inset: 0,
			s,
			W,
		};
	}
	const s = Math.min(width / BOARD.w, height / BOARD.h);
	const W = width / s;
	const H = height / s;
	const dx = (W - BOARD.w) / 2;
	return { dx, dy: (H - BOARD.h) / 2, H, inset: dx, s, W };
}
