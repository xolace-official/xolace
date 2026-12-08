// PROTOTYPE (proto/flux-volume): the candidate bodies side by side, each live. Tap one to put it
// on the stage. Doubles as the load test: every avatar runs its own loop.
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import type { AvatarMood } from "./engine/types.ts";
import { eyeCenters } from "./engine/validate.ts";
import {
	FACE_BODIES,
	LINEUP,
	PROTO_BODIES,
	type ProtoBody,
} from "./flux-bodies";
import { FluxVolume } from "./flux-volume";
import type { FaceStyle } from "./paint-face";
import type { Look } from "./paint-frame";
import type { ProtoState } from "./talk-states";

const CELL = 104;

type Props = {
	selected: ProtoBody;
	onSelect: (body: ProtoBody) => void;
	fullFace: boolean;
	faceStyle: FaceStyle;
	depth: number;
	look: Omit<Look, "face" | "beak">;
	mood: AvatarMood;
	reduced: boolean;
	state: ProtoState;
};

export function ProtoLineup({
	selected,
	onSelect,
	fullFace,
	faceStyle,
	...shared
}: Props) {
	return (
		<View className="flex-row flex-wrap justify-center gap-3">
			{LINEUP.map((id) => {
				const faced = FACE_BODIES[id];
				return (
					<Pressable
						accessibilityLabel={id}
						accessibilityRole="button"
						accessibilityState={{ selected: id === selected }}
						className={cn(
							"items-center rounded-tile pb-2",
							id === selected ? "bg-foreground/10" : null
						)}
						key={id}
						onPress={() => onSelect(id)}
					>
						<FluxVolume
							{...shared}
							definition={fullFace ? faced.def : PROTO_BODIES[id]}
							face={
								fullFace
									? {
											centers: eyeCenters(faced.def.eyes),
											k: faced.k,
											style: faceStyle,
										}
									: null
							}
							size={CELL}
						/>
						<AppText className="text-muted" variant="caption">
							{id}
						</AppText>
					</Pressable>
				);
			})}
		</View>
	);
}
