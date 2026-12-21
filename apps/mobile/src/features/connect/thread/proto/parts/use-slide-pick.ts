// PROTOTYPE (throwaway, #1271). D's hold-and-slide, as in Messages and Bluesky: the finger
// that long-pressed a bubble stays down and slides onto a tapback or a row. Each one it
// crosses lights and ticks; letting go picks it. Letting go on nothing leaves the menu
// open for taps. The SwiftUI pieces can't be measured one by one, so the hit test splits
// the strip's and panel's boxes the way they lay out.
import { useEffect, useRef, useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import { playTextureSelect } from "@/lib/haptics";
import { useProto } from "../proto-context";

interface Box {
	height: number;
	width: number;
	x: number;
	y: number;
}

/** strip: 0..taps-1 a tapback, taps the "+"; panel: a row. */
export type Hover = { zone: "panel" | "strip"; i: number } | null;

const SLOP = 14;
// GlassActions' VStack padding, and the divider (with its padding) before the risky rows.
const PANEL_PAD = 6;
const DIVIDER = 13;
const STRIP_GAP = 8;

function inside(b: Box, x: number, y: number) {
	return (
		x >= b.x - SLOP &&
		x <= b.x + b.width + SLOP &&
		y >= b.y - SLOP &&
		y <= b.y + b.height + SLOP
	);
}

function clamp(n: number, max: number) {
	return Math.min(Math.max(n, 0), max);
}

export function useSlidePick({
	divider,
	enabled,
	onPanel,
	onStrip,
	rows,
	taps,
}: {
	/** Index of the first row after the divider, or -1. */
	divider: number;
	enabled: boolean;
	onPanel: (i: number) => void;
	onStrip: (i: number) => void;
	rows: number;
	taps: number;
}) {
	const { pointer } = useProto();
	const strip = useRef<Box | null>(null);
	const panel = useRef<Box | null>(null);
	const current = useRef<Hover>(null);
	const [hover, setHover] = useState<Hover>(null);

	const hit = (x: number, y: number): Hover => {
		const s = strip.current;
		if (s && taps > 0 && inside(s, x, y)) {
			// The "+" is a circle as tall as the strip, at its end.
			if (x > s.x + s.width - s.height) {
				return { i: taps, zone: "strip" };
			}
			const w = (s.width - s.height - STRIP_GAP) / taps;
			return { i: clamp(Math.floor((x - s.x) / w), taps - 1), zone: "strip" };
		}
		const p = panel.current;
		if (p && rows > 0 && inside(p, x, y)) {
			const extra = divider > 0 ? DIVIDER : 0;
			const h = (p.height - PANEL_PAD * 2 - extra) / rows;
			const dy = y - p.y - PANEL_PAD;
			const i = divider > 0 && dy >= divider * h ? (dy - extra) / h : dy / h;
			return { i: clamp(Math.floor(i), rows - 1), zone: "panel" };
		}
		return null;
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: hands this menu's handlers to the held gesture (an imperative ref outside React) while mounted, fresh each render.
	useEffect(() => {
		if (!enabled) {
			return;
		}
		pointer.current = {
			end: () => {
				const h = current.current;
				current.current = null;
				setHover(null);
				if (h?.zone === "strip") {
					onStrip(h.i);
				} else if (h) {
					onPanel(h.i);
				}
			},
			move: (x, y) => {
				const h = hit(x, y);
				const was = current.current;
				if (h?.zone === was?.zone && h?.i === was?.i) {
					return;
				}
				current.current = h;
				setHover(h);
				if (h) {
					playTextureSelect();
				}
			},
		};
		return () => {
			pointer.current = null;
		};
	});

	const keep = (box: { current: Box | null }) => (e: LayoutChangeEvent) => {
		box.current = e.nativeEvent.layout;
	};
	return {
		hover,
		onPanelLayout: keep(panel),
		onStripLayout: keep(strip),
	};
}
