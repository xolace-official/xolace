// PROTOTYPE (proto/flux-volume): xolace://proto-flux. Not for release.
import { useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColors } from "@/lib/use-token-color";
import type { EyeStyle } from "../face-geo";
import { PALETTES } from "../face-palette";
import { useFaceColors } from "../use-face-colors";
import type { AvatarMood } from "./engine/types.ts";
import { eyeCenters } from "./engine/validate.ts";
import {
	BODY_ORDER,
	FACE_BODIES,
	PROTO_BODIES,
	type ProtoBody,
} from "./flux-bodies";
import { FluxVolume, type Gaze, type VolumeStats } from "./flux-volume";
import { Chip, Chips } from "./proto-controls";
import { ProtoLineup } from "./proto-lineup";
import type { ProtoState } from "./talk-states";

const STAGE = 260;
const PAIR = 170;
const PAIR_GAP = 10;
const STATES = [
	"idle",
	"listening",
	"speaking",
	"thinking",
	"working",
	"waiting",
	"blocked",
	"done",
] as const;
const MOODS = ["neutral", "happy"] as const;
const PAINTS = ["brand", "sea", "ember", "accent"] as const;
const DEPTHS = [0, 3, 6, 10, 14] as const;
const FACES = ["eyes only", "full face", "both"] as const;
const EYE_STYLES = ["round", "sparkle", "sleepy"] as const;

const fmt = (n: number, digits = 2) => n.toFixed(digits);

/** @public proto-flux requires it under __DEV__, which knip can't follow. */
export function ProtoFluxScreen() {
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	const [accent, ink] = useTokenColors(["accent", "face-pupil"]);
	const [body, setBody] = useState<ProtoBody>("lantern");
	const [state, setState] = useState<ProtoState>("idle");
	const [faceMode, setFaceMode] = useState<(typeof FACES)[number]>("eyes only");
	const [eyeStyle, setEyeStyle] = useState<EyeStyle>("round");
	const [mood, setMood] = useState<AvatarMood>("neutral");
	const [paint, setPaint] = useState<(typeof PAINTS)[number]>("brand");
	const [depth, setDepth] = useState<number>(6);
	const [lineup, setLineup] = useState(true);
	const [shading, setShading] = useState(true);
	const [glint, setGlint] = useState(true);
	const [mouth, setMouth] = useState(false);
	const [stats, setStats] = useState<VolumeStats | null>(null);
	const target = useRef<Gaze>(null);
	const [dragging, setDragging] = useState(false);

	const chalk = body === "chalk";
	const kit = useFaceColors(
		chalk ? "square" : "flame",
		paint === "accent" ? "theme" : paint
	);
	let bodyColors = paint === "accent" ? [accent] : PALETTES[paint].stops;
	if (chalk) {
		bodyColors = [kit.solid];
	}
	const look = {
		beakColor: kit.colors.mouth,
		body: bodyColors,
		glint,
		ink: chalk ? kit.colors.sclera : ink,
		mouth,
		shading,
	};
	const faced = FACE_BODIES[body];
	const face = {
		centers: eyeCenters(faced.def.eyes),
		k: faced.k,
		style: { colors: kit.colors, eyes: eyeStyle },
	};
	const both = faceMode === "both";
	const stageW = both ? PAIR * 2 + PAIR_GAP : STAGE;
	const stageH = both ? PAIR : STAGE;
	const aim = (x: number, y: number) => {
		// Side by side, each avatar looks at the finger from its own half.
		const local = both ? x % (PAIR + PAIR_GAP) : x;
		const w = both ? PAIR : STAGE;
		target.current = { x: (local / w) * 2 - 1, y: (y / stageH) * 2 - 1 };
	};
	const shared = {
		depth,
		look,
		mood,
		reduced,
		state,
		target,
	};

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerStyle={{
				gap: 18,
				paddingBottom: insets.bottom + 32,
				paddingHorizontal: 16,
				paddingTop: insets.top + 12,
			}}
			scrollEnabled={!dragging}
		>
			<AppText variant="title" weight="bold">
				Flux volume (prototype)
			</AppText>
			<View
				className="items-center self-center"
				onResponderGrant={(e) => {
					setDragging(true);
					aim(e.nativeEvent.locationX, e.nativeEvent.locationY);
				}}
				onResponderMove={(e) =>
					aim(e.nativeEvent.locationX, e.nativeEvent.locationY)
				}
				onResponderRelease={() => {
					setDragging(false);
					target.current = null;
				}}
				onResponderTerminate={() => {
					setDragging(false);
					target.current = null;
				}}
				onResponderTerminationRequest={() => false}
				onStartShouldSetResponder={() => true}
				style={{
					columnGap: PAIR_GAP,
					flexDirection: "row",
					height: stageH,
					width: stageW,
				}}
			>
				{faceMode === "full face" ? null : (
					<FluxVolume
						{...shared}
						definition={PROTO_BODIES[body]}
						onStats={setStats}
						size={both ? PAIR : STAGE}
					/>
				)}
				{faceMode === "eyes only" ? null : (
					<FluxVolume
						{...shared}
						definition={faced.def}
						face={face}
						onStats={both ? undefined : setStats}
						size={both ? PAIR : STAGE}
					/>
				)}
			</View>
			<AppText className="text-center text-muted" variant="footnote">
				{stats
					? `${fmt(stats.fps, 0)} fps · ${fmt(stats.frameMs)} ms a frame (worst ${fmt(stats.worstMs)}) · first frame ${fmt(stats.buildMs, 0)} ms`
					: "measuring…"}
			</AppText>
			<AppText className="text-center text-muted" variant="caption">
				Drag on Flux to make it look at your finger.
			</AppText>
			{lineup ? (
				<ProtoLineup
					depth={depth}
					faceStyle={face.style}
					fullFace={faceMode === "full face"}
					look={look}
					mood={mood}
					onSelect={setBody}
					reduced={reduced}
					selected={body}
					state={state}
				/>
			) : null}
			<Chips
				label="Face"
				onChange={setFaceMode}
				options={FACES}
				value={faceMode}
			/>
			<Chips
				label="Body"
				onChange={setBody}
				options={BODY_ORDER}
				value={body}
			/>
			<Chips label="State" onChange={setState} options={STATES} value={state} />
			<Chips label="Mood" onChange={setMood} options={MOODS} value={mood} />
			{faceMode === "eyes only" ? null : (
				<Chips
					label="Full face eyes"
					onChange={setEyeStyle}
					options={EYE_STYLES}
					value={eyeStyle}
				/>
			)}
			<Chips
				label="Colour"
				onChange={setPaint}
				options={PAINTS}
				value={paint}
			/>
			<Chips label="Depth" onChange={setDepth} options={DEPTHS} value={depth} />
			<View className="flex-row flex-wrap gap-2">
				<Chip label="lineup" on={lineup} onPress={() => setLineup(!lineup)} />
				<Chip
					label="shading"
					on={shading}
					onPress={() => setShading(!shading)}
				/>
				<Chip label="eye glint" on={glint} onPress={() => setGlint(!glint)} />
				<Chip
					label="mouth (rough)"
					on={mouth}
					onPress={() => setMouth(!mouth)}
				/>
			</View>
		</ScrollView>
	);
}
