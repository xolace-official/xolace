// PROTOTYPE (proto/flux-volume): xolace://proto-flux?bench=1. The JS-loop prototype against the
// UI-thread renderer, same bodies and size, with a switch that keeps the JS thread busy.
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { PALETTES } from "../face-palette";
import { MOOD_POSES } from "../pose";
import { useFace } from "../use-face";
import { buildBody } from "./built-volume";
import { type BodyName, HIDDEN_BODIES, LINEUP, paletteOf } from "./companions";
import { PROTO_BODIES } from "./flux-bodies";
import { FluxVolume, type VolumeStats } from "./flux-volume";
import { Chips } from "./proto-controls";
import { VolumeFace } from "./volume-face";

const ALL_BODIES: readonly BodyName[] = [...LINEUP, ...HIDDEN_BODIES];
const RENDERERS = ["js (prototype)", "ui thread"] as const;
const COUNTS = ["1", "5", "5, one moving"] as const;
const BUSY = ["idle", "js busy"] as const;
const BIG = 260;
const SMALL = 120;
const REPORT_MS = 1000;
const BUSY_MS = 40;
const BUSY_EVERY_MS = 50;
const MS = 1000;
const fmt = (n: number, d = 2) => n.toFixed(d);

function UiFace({
	body,
	full,
	size,
	stats,
	still,
}: {
	body: BodyName;
	full: boolean;
	size: number;
	still: boolean;
	stats?: ReturnType<typeof useSharedValue<number[]>>;
}) {
	const face = useFace(full ? MOOD_POSES.happy : undefined);
	return (
		<VolumeFace
			body={body}
			face={face}
			full={full}
			size={size}
			stats={stats}
			still={still}
		/>
	);
}

/** @public proto-flux requires it under __DEV__, which knip can't follow. */
export function ProtoBench() {
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	const ink = useTokenColor("face-pupil");
	const [renderer, setRenderer] =
		useState<(typeof RENDERERS)[number]>("ui thread");
	const [count, setCount] = useState<(typeof COUNTS)[number]>("1");
	const [busy, setBusy] = useState<(typeof BUSY)[number]>("idle");
	const [faceMode, setFaceMode] = useState<"eyes" | "full">("eyes");
	const [line, setLine] = useState("measuring…");
	const [one, setOne] = useState<BodyName>("flame");
	const stats = useSharedValue([0, 0, 0]);
	// Frames the UI thread actually ran, and the longest gap, whatever draws.
	const uiFrames = useSharedValue([0, 0]);
	useFrameCallback((f) => {
		const gap = f.timeSincePreviousFrame ?? 0;
		const [n, worst] = uiFrames.get();
		uiFrames.set([n + 1, Math.max(worst, gap)]);
	});
	const [uiLine, setUiLine] = useState("");
	// What building each body's volume would cost on JS (shipped builds load it pre-built).
	const [builds] = useState(() =>
		LINEUP.map((b) => {
			const t0 = performance.now();
			buildBody(b);
			return `${b} ${fmt(performance.now() - t0, 0)}`;
		}).join(" · ")
	);
	useEffect(() => {
		let from = performance.now();
		const id = setInterval(() => {
			const [n, worst] = uiFrames.get();
			uiFrames.set([0, 0]);
			const at = performance.now();
			setUiLine(
				`UI thread ${fmt((n * MS) / (at - from), 0)} fps, longest frame ${fmt(worst, 0)} ms`
			);
			from = at;
		}, REPORT_MS);
		return () => clearInterval(id);
	}, [uiFrames]);
	const bodies: readonly BodyName[] = count === "1" ? [one] : LINEUP;
	const size = count === "1" ? BIG : SMALL;
	const ui = renderer === "ui thread";

	// The UI renderer's numbers, read once a second.
	useEffect(() => {
		if (!ui) {
			return;
		}
		stats.set([0, 0, 0]);
		let from = performance.now();
		const id = setInterval(() => {
			const [frames, total, worst] = stats.get();
			const at = performance.now();
			stats.set([0, 0, 0]);
			const fps = (frames * MS) / (at - from);
			from = at;
			setLine(
				`first face ${fmt(fps, 0)} fps · ${fmt(total / Math.max(1, frames))} ms a frame on UI (worst ${fmt(worst)})`
			);
		}, REPORT_MS);
		return () => clearInterval(id);
	}, [ui, stats]);

	// Keeps the JS thread busy most of the time, like a heavy screen would.
	useEffect(() => {
		if (busy !== "js busy") {
			return;
		}
		const id = setInterval(() => {
			const end = performance.now() + BUSY_MS;
			while (performance.now() < end) {
				// spin
			}
		}, BUSY_EVERY_MS);
		return () => clearInterval(id);
	}, [busy]);

	const onStats = (s: VolumeStats) =>
		setLine(
			`${fmt(s.fps, 0)} fps · ${fmt(s.frameMs)} ms a frame on JS (worst ${fmt(s.worstMs)}) · first ${fmt(s.buildMs, 0)} ms`
		);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerStyle={{
				gap: 18,
				paddingBottom: insets.bottom + 32,
				paddingHorizontal: 16,
				paddingTop: insets.top + 12,
			}}
		>
			<AppText variant="title" weight="bold">
				Flux volume bench
			</AppText>
			<View
				className="flex-row flex-wrap justify-center"
				style={{ minHeight: BIG }}
			>
				{bodies.map((b, i) =>
					ui ? (
						<UiFace
							body={b}
							full={faceMode === "full"}
							key={`ui-${b}-${faceMode}`}
							size={size}
							// One face reports: a value every face reads and writes would wake them all.
							stats={i === 0 ? stats : undefined}
							still={count === "5, one moving" && i > 0}
						/>
					) : (
						<FluxVolume
							definition={PROTO_BODIES[b]}
							depth={6}
							key={`js-${b}`}
							look={{
								beakColor: ink,
								body: PALETTES[paletteOf(b)].stops,
								glint: true,
								ink,
								mouth: false,
								shading: true,
							}}
							mood="neutral"
							onStats={i === 0 ? onStats : undefined}
							reduced={reduced}
							size={size}
							state="idle"
						/>
					)
				)}
			</View>
			<AppText
				className="text-center text-muted"
				testID="bench-stats"
				variant="footnote"
			>
				{line} {reduced ? "(reduced)" : ""}
				{"\n"}
				{uiLine}
				{"\n"}
				{`build ms: ${builds}`}
			</AppText>
			<Chips
				label="Renderer"
				onChange={setRenderer}
				options={RENDERERS}
				value={renderer}
			/>
			<Chips
				label="Body (owl and snail hidden from users)"
				onChange={setOne}
				options={ALL_BODIES}
				value={one}
			/>
			<Chips
				label="Face"
				onChange={setFaceMode}
				options={["eyes", "full"] as const}
				value={faceMode}
			/>
			<Chips label="Faces" onChange={setCount} options={COUNTS} value={count} />
			<Chips label="JS thread" onChange={setBusy} options={BUSY} value={busy} />
		</ScrollView>
	);
}
