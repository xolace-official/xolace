// The Skia objects a volume body draws with, made on the UI thread the first time a frame
// needs them and kept in that runtime: the cross-section paths per body, the paints per look.
// Made on JS and captured by worklets, they stopped drawing once a second face reused them.
import {
	BlendMode,
	FillType,
	type SkColorFilter,
	Skia,
	type SkPaint,
	type SkPath,
	TileMode,
	vec,
} from "@shopify/react-native-skia";
import { fullFacePaints } from "./full-face";
import type { VolumeLook } from "./paint-volume";
import type { PreparedVolume } from "./prepare";
import type { LookSpec } from "./volume-look";

interface UiCache {
	lookCount: number;
	looks: Record<string, VolumeLook>;
	paths: Record<string, SkPath[]>;
	shades: SkColorFilter[] | null;
}

const SHADE_LEVELS = 24;
const BACK_DARK = 0.32;
const FRONT_LIGHT = 0.22;
const MAX_LOOKS = 32;

function cache(): UiCache {
	"worklet";
	const g = globalThis as { __fluxVolume?: UiCache };
	if (!g.__fluxVolume) {
		g.__fluxVolume = { lookCount: 0, looks: {}, paths: {}, shades: null };
	}
	return g.__fluxVolume;
}

/** A body's cross-section paths, one per outline the stacks index. */
export function pathsOf(prep: PreparedVolume): SkPath[] {
	"worklet";
	const c = cache();
	const key = `${prep.key}:${prep.d.length}`;
	let paths = c.paths[key];
	if (!paths) {
		paths = prep.d.map((d, i) => {
			const path = Skia.Path.MakeFromSVGString(d) ?? Skia.Path.Make();
			if (prep.evenOdd[i] !== 1) {
				return path;
			}
			return Skia.PathBuilder.Make()
				.addPath(path)
				.setFillType(FillType.EvenOdd)
				.detach();
		});
		c.paths[key] = paths;
	}
	return paths;
}

/** Black or white washes, one per shade level, back (0) to front. */
function shades(): SkColorFilter[] {
	"worklet";
	const c = cache();
	if (!c.shades) {
		const out: SkColorFilter[] = [];
		for (let i = 0; i <= SHADE_LEVELS; i++) {
			const t = i / SHADE_LEVELS;
			const color =
				t < 0.5
					? `rgba(0,0,0,${(0.5 - t) * 2 * BACK_DARK})`
					: `rgba(255,255,255,${(t - 0.5) * 2 * FRONT_LIGHT})`;
			out.push(
				Skia.ColorFilter.MakeBlend(Skia.Color(color), BlendMode.SrcATop)
			);
		}
		c.shades = out;
	}
	return c.shades;
}

function filled(color: string): SkPaint {
	"worklet";
	const p = Skia.Paint();
	p.setAntiAlias(true);
	p.setColor(Skia.Color(color));
	return p;
}

function bodyPaint(spec: LookSpec): SkPaint {
	"worklet";
	const p = filled(spec.solid);
	if (spec.stops) {
		p.setShader(
			Skia.Shader.MakeLinearGradient(
				vec(30, 8),
				vec(70, 92),
				spec.stops.map((s) => Skia.Color(s)),
				spec.positions,
				TileMode.Clamp
			)
		);
	}
	return p;
}

/** The paints for a look. */
export function lookOf(spec: LookSpec): VolumeLook {
	"worklet";
	const c = cache();
	const hit = c.looks[spec.key];
	if (hit) {
		return hit;
	}
	const look: VolumeLook = {
		beak: spec.beak ? filled(spec.mouth) : null,
		body: bodyPaint(spec),
		face: spec.full
			? {
					...fullFacePaints(),
					eyes: spec.eyes,
					inks: {
						blush: Skia.Color(spec.blush),
						brow: Skia.Color(spec.brow),
						highlight: Skia.Color(spec.highlight),
						mouth: Skia.Color(spec.mouth),
						pupil: Skia.Color(spec.ink),
						sclera: Skia.Color(spec.sclera),
					},
				}
			: null,
		glint: filled(spec.glint),
		ink: filled(spec.ink),
		shades: shades(),
	};
	if (c.lookCount >= MAX_LOOKS) {
		c.looks = {};
		c.lookCount = 0;
	}
	c.looks[spec.key] = look;
	c.lookCount += 1;
	return look;
}
