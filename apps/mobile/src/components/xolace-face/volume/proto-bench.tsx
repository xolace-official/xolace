// DEV ONLY: xolace://proto-flux. Every body (owl and snail included), each face mode and Talk
// state, and what drawing costs: one face, five, or five with only the picked one moving (the
// look carousel), optionally with the JS thread kept busy.
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { MOOD_POSES } from "../pose";
import { useFace } from "../use-face";
import { XolaceFace } from "../xolace-face";
import { ACTS, type Act } from "./acts";
import { type BodyName, HIDDEN_BODIES, LINEUP } from "./companions";
import { Chips } from "./proto-controls";

const ALL_BODIES: readonly BodyName[] = [...LINEUP, ...HIDDEN_BODIES];
const COUNTS = ["1", "5", "5, one moving"] as const;
const BUSY = ["idle", "js busy"] as const;
const BIG = 260;
const SMALL = 120;
const REPORT_MS = 1000;
const BUSY_MS = 40;
const BUSY_EVERY_MS = 50;
const MS = 1000;
const fmt = (n: number, d = 2) => n.toFixed(d);

interface FaceProps {
	act: Act;
	body: BodyName;
	full: boolean;
	size: number;
	stats?: ReturnType<typeof useSharedValue<number[]>>;
	still: boolean;
}

function BenchFace({ full, ...props }: FaceProps) {
	const face = useFace(full ? MOOD_POSES.happy : undefined);
	return <XolaceFace face={face} full={full} {...props} />;
}

/** @public proto-flux requires it under __DEV__, which knip can't follow. */
export function ProtoBench() {
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	const [count, setCount] = useState<(typeof COUNTS)[number]>("1");
	const [busy, setBusy] = useState<(typeof BUSY)[number]>("idle");
	const [faceMode, setFaceMode] = useState<"eyes" | "full">("eyes");
	const [act, setAct] = useState<Act>("rest");
	const [one, setOne] = useState<BodyName>("flame");
	const [line, setLine] = useState("measuring…");
	// The first face reports what recording its frames costs; a value every face read and wrote
	// would wake them all. The frame callback counts what the UI thread ran, whatever draws.
	const stats = useSharedValue([0, 0, 0]);
	const ui = useSharedValue([0, 0]);
	useFrameCallback((f) => {
		const [n, worst] = ui.get();
		ui.set([n + 1, Math.max(worst, f.timeSincePreviousFrame ?? 0)]);
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that reports frame rates from the UI-thread counters.
	useEffect(() => {
		let from = performance.now();
		const id = setInterval(() => {
			const at = performance.now();
			const [frames, total, worst] = stats.get();
			const [n, longest] = ui.get();
			stats.set([0, 0, 0]);
			ui.set([0, 0]);
			const per = (k: number) => fmt((k * MS) / (at - from), 0);
			setLine(
				`UI thread ${per(n)} fps, longest frame ${fmt(longest, 0)} ms\nfirst face ${per(frames)} fps, ${fmt(total / Math.max(1, frames))} ms a frame (worst ${fmt(worst)})`
			);
			from = at;
		}, REPORT_MS);
		return () => clearInterval(id);
	}, [stats, ui]);

	// Keeps the JS thread busy most of the time, like a heavy screen would.
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that keeps the JS thread busy, to test the face under load.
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

	const bodies: readonly BodyName[] = count === "1" ? [one] : LINEUP;
	const size = count === "1" ? BIG : SMALL;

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
				Flux bench
			</AppText>
			<View
				className="flex-row flex-wrap justify-center"
				style={{ minHeight: BIG }}
			>
				{bodies.map((b, i) => (
					<BenchFace
						act={act}
						body={b}
						full={faceMode === "full"}
						key={`${b}-${faceMode}`}
						size={size}
						stats={i === 0 ? stats : undefined}
						still={count === "5, one moving" && i > 0}
					/>
				))}
			</View>
			<AppText
				className="text-center text-muted"
				testID="bench-stats"
				variant="footnote"
			>
				{line} {reduced ? "(reduced)" : ""}
			</AppText>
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
			<Chips label="Talk state" onChange={setAct} options={ACTS} value={act} />
			<Chips label="Faces" onChange={setCount} options={COUNTS} value={count} />
			<Chips label="JS thread" onChange={setBusy} options={BUSY} value={busy} />
		</ScrollView>
	);
}
