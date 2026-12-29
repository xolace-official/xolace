import { useEffect } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { useChatListScreen } from "../list/chat-list-data";
import { PersonAvatar } from "../person-avatar";
import { ringAround, WaitRing } from "./wait-ring";
import type { StripRow } from "./waiting-model";

const FACE = 34;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;

/** The requests they sent, over their chats. `away`: scrolled past, so out of sight. */
export function WaitingStrip({ away }: { away: boolean }) {
	const {
		actions: { openWaiting, showStrip },
		state: { strip },
	} = useChatListScreen();
	const showing = strip.length > 0 && !away;
	// biome-ignore lint/plugin/no-unreasoned-effect: says when the strip comes on the screen and goes, which only its place in the native list tells.
	useEffect(() => {
		showStrip(showing);
		return () => showStrip(false);
	}, [showing, showStrip]);
	return strip.length > 0 ? (
		<View className="gap-2 px-4 pt-1 pb-3">
			{strip.map((row) => (
				<Row key={row.id} onPress={() => openWaiting(row.id)} row={row} />
			))}
		</View>
	) : null;
}

function Row({ onPress, row }: { onPress: () => void; row: StripRow }) {
	const subtle = useTokenColor("subtle");
	return (
		<PressScale
			accessibilityLabel={row.spoken}
			accessibilityRole="button"
			card
			className="flex-row items-center gap-3 rounded-[22px] border-continuous bg-surface p-3"
			onPress={onPress}
			testID={`waiting-${row.kind}`}
		>
			<Face row={row} size={FACE} />
			<View className="flex-1 gap-0.5">
				<AppText variant="callout" weight="semibold">
					{row.title}
				</AppText>
				<AppText color="muted" variant="caption">
					{row.line}
				</AppText>
			</View>
			<Icon color={subtle} name={CHEVRON} size={12} weight="semibold" />
		</PressScale>
	);
}

/** The Xolacer's face, in the ring while the request waits. */
export function Face({ row, size }: { row: StripRow; size: number }) {
	const face = (
		<PersonAvatar
			deleted={row.deleted}
			name={row.name}
			photoUrl={row.avatarUrl}
			size={size}
		/>
	);
	return row.left === undefined ? (
		<View
			className="items-center justify-center"
			style={{ height: ringAround(size), width: ringAround(size) }}
		>
			{face}
		</View>
	) : (
		<WaitRing face={size} left={row.left}>
			{face}
		</WaitRing>
	);
}
