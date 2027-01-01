import {
	AlphaType,
	BlendMode,
	Canvas,
	ColorType,
	FilterMode,
	Picture,
	type SkCanvas,
	type SkColor,
	type SkImage,
	Skia,
	type SkPicture,
	type SkRect,
	type SkRSXform,
} from "@shopify/react-native-skia";
import { useState } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import {
	type SharedValue,
	useDerivedValue,
	useSharedValue,
} from "react-native-reanimated";
import { looseDots, looseScale } from "@/lib/loose-dots/loose-dots";
import { looseDrift, STILL_SCALE } from "@/lib/loose-dots/loose-drift";
import { clamp, lerp, type Stage } from "../first-run-motion";
import { emptyPicture, useCanvasKick } from "../stage";
import type { SEng } from "../story/story-scene";
import { OUT } from "./dot-light";
import {
	type DotSim,
	freshDots,
	type LooseStart,
	SPRITES,
	stepDots,
} from "./dot-sim";
import { drawLight } from "./draw-light";

/** Screens faster than this draw every other frame: the dots look the same and cost half. */
const MIN_STEP_MS = 12;
/**
 * A phone that needs longer than this for the dots draws them every other frame at 60 Hz,
 * so the rest of the UI thread's frame (touches, the buttons) stays free.
 */
const SLOW_MS = 11;
const SLOW_STEP_MS = 30;
/** From this text size the words grow up over the picture, which steps back for them. */
const BIG_TEXT = { dim: 0.3, from: 1.4 } as const;

/** One white dot, big enough to shrink cleanly, tinted per sprite when it's drawn. */
const SPRITE = { edge: 26, r: 12 } as const;

/** The dark cover's dots: whatever the phone's scheme, the first run's ground is dark. */
const LOOSE_DOTS = looseDots("dark");

function dotSprite(): SkImage | null {
	const { edge, r } = SPRITE;
	const pixels = new Uint8Array(edge * edge * 4);
	for (let y = 0; y < edge; y++) {
		for (let x = 0; x < edge; x++) {
			const far = Math.hypot(x + 0.5 - edge / 2, y + 0.5 - edge / 2);
			const shade = Math.round(clamp(r + 0.5 - far) * 255);
			pixels.fill(shade, (y * edge + x) * 4, (y * edge + x + 1) * 4);
		}
	}
	return Skia.Image.MakeImage(
		{
			alphaType: AlphaType.Premul,
			colorType: ColorType.RGBA_8888,
			height: edge,
			width: edge,
		},
		Skia.Data.fromBytes(pixels),
		edge * 4
	);
}

/** What one draw of all the dots needs, made once and changed in place on the UI thread. */
interface Batch {
	colors: SkColor[];
	/** What a frame has cost lately, in ms. */
	cost: number;
	from: SkRect[];
	picture: SkPicture;
	sim: DotSim;
	to: SkRSXform[];
}

function freshBatch(start: LooseStart): Batch {
	"worklet";
	const box = Skia.XYWHRect(0, 0, SPRITE.edge, SPRITE.edge);
	const all = Array.from({ length: SPRITES }, (_, i) => i);
	return {
		colors: all.map(() => new Float32Array(4)),
		cost: 0,
		from: all.map(() => box),
		picture: emptyPicture(),
		sim: freshDots(start),
		to: all.map(() => Skia.RSXform(0, 0, 0, 0)),
	};
}

function drawDots(c: SkCanvas, batch: Batch, sprite: SkImage) {
	"worklet";
	const { out } = batch.sim;
	for (let i = 0; i < SPRITES; i++) {
		const o = i * OUT;
		const scale = Math.max(0, out[o + 2]) / SPRITE.r;
		const half = (scale * SPRITE.edge) / 2;
		batch.to[i].set(scale, 0, out[o] - half, out[o + 1] - half);
		const color = batch.colors[i];
		color[0] = clamp(out[o + 3] / 255);
		color[1] = clamp(out[o + 4] / 255);
		color[2] = clamp(out[o + 5] / 255);
		color[3] = clamp(out[o + 6]);
	}
	c.drawAtlas(
		sprite,
		batch.from,
		batch.to,
		Skia.Paint(),
		BlendMode.Modulate,
		batch.colors,
		{ filter: FilterMode.Linear }
	);
}

/**
 * Everything behind the words: the light and the dots, from the launch cover's own to your
 * place beside Flux. One canvas for the whole first run, so no change of screen is a cut.
 */
export function FireCanvas({
	eng,
	forms,
	stage,
}: {
	eng: SharedValue<SEng>;
	forms: SharedValue<(Float32Array | null)[]>;
	stage: Stage;
}) {
	const { fontScale } = useWindowDimensions();
	const [sprite] = useState(dotSprite);
	const batch = useSharedValue<Batch | null>(null);
	const kick = useCanvasKick();
	const { dx, dy, s, W, H } = stage;
	const picture = useDerivedValue(() => {
		const e = eng.get();
		// The first run of this is on the JS thread, before the engine starts.
		if (e.now === 0 || !sprite) {
			return emptyPicture();
		}
		let next: SkPicture | null = null;
		batch.modify((was) => {
			"worklet";
			const now =
				was ??
				freshBatch({
					dots: LOOSE_DOTS,
					drift: looseDrift.get(),
					scale: looseScale(looseDrift.get(), STILL_SCALE) / s,
					x: W / 2 - dx,
					y: H / 2 - dy,
				});
			const since = e.now - now.sim.last;
			const step = now.cost > SLOW_MS ? SLOW_STEP_MS : MIN_STEP_MS;
			if (now.sim.last > 0 && since > 0 && since < step) {
				next = now.picture;
				return now;
			}
			const started = performance.now();
			stepDots(now.sim, e, forms.get());
			const rec = Skia.PictureRecorder();
			const c = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
			c.translate(dx, dy);
			drawLight(c, e, now.sim);
			drawDots(c, now, sprite);
			now.picture = rec.finishRecordingAsPicture();
			now.cost = lerp(now.cost, performance.now() - started, 0.1);
			next = now.picture;
			return now;
		}, false);
		return next ?? emptyPicture();
	});
	return (
		<Canvas
			pointerEvents="none"
			style={[
				StyleSheet.absoluteFill,
				{ opacity: fontScale >= BIG_TEXT.from ? BIG_TEXT.dim : 1 },
			]}
		>
			<Picture key={kick} picture={picture} />
		</Canvas>
	);
}
