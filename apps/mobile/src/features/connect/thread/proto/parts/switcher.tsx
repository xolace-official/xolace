// PROTOTYPE (throwaway, #1271). The floating switcher: ‹ variant › plus a scenario panel
// (offline, receive a message, composer state). Sits under the header because the
// composer owns the bottom. Dev builds only (the route is __DEV__-gated).
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useUniwind } from "uniwind";
import { AppText } from "@/components/shared/app-text";
import { setThemeWithFonts } from "@/design/fonts";
import { oppositeVariant } from "@/design/themes";
import { cn } from "@/lib/cn";
import { useProto } from "../proto-context";
import { type ComposerState, chromeOf } from "../use-proto-thread";
import { VARIANTS } from "../variants/variants";

const COMPOSER: ComposerState[] = ["open", "resting", "locked", "restricted"];
/** #1290: the seeker's moments. `seekerLimit` comes from "Pick this back up" with 3 chats open. */
const SEEKER_COMPOSER: ComposerState[] = ["open", "resting", "ended"];

function Chip({
	on,
	label,
	onPress,
}: {
	on?: boolean;
	label: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			className={cn(
				"rounded-full px-3 py-1.5",
				on ? "bg-background" : "bg-background/15"
			)}
			onPress={onPress}
		>
			<AppText
				className="text-[12px]"
				color={on ? "foreground" : "background"}
				variant="caption"
				weight="semibold"
			>
				{label}
			</AppText>
		</Pressable>
	);
}

export function Switcher({
	top,
	onVariant,
}: {
	top: number;
	onVariant: (step: number) => void;
}) {
	const { variant, thread } = useProto();
	const { state, actions } = thread;
	const [open, setOpen] = useState(false);
	const { theme } = useUniwind();
	const dark = theme.endsWith("dark");
	const label = VARIANTS.find((v) => v.key === variant)?.label ?? "";
	return (
		<View className="absolute items-center gap-2 self-center" style={{ top }}>
			<View className="flex-row items-center rounded-full bg-foreground/90 px-1 py-1 shadow-card">
				<Pressable
					className="px-3 py-1"
					hitSlop={6}
					onPress={() => onVariant(-1)}
				>
					<AppText color="background" variant="callout" weight="semibold">
						‹
					</AppText>
				</Pressable>
				<Pressable onPress={() => setOpen((o) => !o)}>
					<AppText
						className="text-[13px]"
						color="background"
						variant="caption"
						weight="semibold"
					>
						{label} {open ? "▴" : "▾"}
					</AppText>
				</Pressable>
				<Pressable
					className="px-3 py-1"
					hitSlop={6}
					onPress={() => onVariant(1)}
				>
					<AppText color="background" variant="callout" weight="semibold">
						›
					</AppText>
				</Pressable>
			</View>
			{open ? (
				<View className="w-[330px] gap-2 rounded-[20px] bg-foreground/90 p-3 shadow-card">
					<View className="flex-row flex-wrap gap-1.5">
						<Chip label="Receive a message" onPress={actions.receive} />
						<Chip
							label={state.offline ? "Offline ✓" : "Go offline"}
							on={state.offline}
							onPress={() => actions.setOffline(!state.offline)}
						/>
						{/* Flips the app theme in place, to judge the glass on dark. */}
						<Chip
							label={dark ? "Dark ✓" : "Go dark"}
							on={dark}
							onPress={() =>
								setThemeWithFonts(
									oppositeVariant(
										theme as Parameters<typeof oppositeVariant>[0]
									)
								)
							}
						/>
					</View>
					{state.seat ? (
						<SeekerChips />
					) : (
						<View className="flex-row flex-wrap gap-1.5">
							{COMPOSER.map((c) => (
								<Chip
									key={c}
									label={c}
									on={state.composer === c}
									onPress={() => actions.setComposer(c)}
								/>
							))}
						</View>
					)}
					<AppText className="text-[11px]" color="background" variant="caption">
						Long-press a bubble · swipe right to reply
						{chromeOf(variant) === "imessage"
							? " · drag the thread left for times"
							: ""}{" "}
						· tap a quote to jump
					</AppText>
				</View>
			) : null}
		</View>
	);
}

/** #1290: the seeker's seat. Take and moment remount the thread; the rest acts in place. */
function SeekerChips() {
	const { thread } = useProto();
	const { state, actions } = thread;
	const { seat } = state;
	if (!seat) {
		return null;
	}
	return (
		<>
			<View className="flex-row flex-wrap gap-1.5">
				{(["a", "b", "c"] as const).map((t) => (
					<Chip
						key={t}
						label={`Take ${t.toUpperCase()}`}
						on={seat.take === t}
						onPress={() => router.setParams({ seeker: t })}
					/>
				))}
				<Chip
					label="Just accepted"
					on={seat.stage === "first"}
					onPress={() => router.setParams({ stage: "first" })}
				/>
				<Chip
					label="Long chat"
					on={seat.stage === "rating"}
					onPress={() => router.setParams({ stage: "rating" })}
				/>
			</View>
			<View className="flex-row flex-wrap gap-1.5">
				{SEEKER_COMPOSER.map((c) => (
					<Chip
						key={c}
						label={c}
						on={state.composer === c}
						onPress={() => actions.moveTo(c)}
					/>
				))}
				<Chip
					label="3 chats open"
					on={state.seekerFull}
					onPress={() => actions.setSeekerFull(!state.seekerFull)}
				/>
				<Chip
					label="Has Plus"
					on={state.hasPlus}
					onPress={() => actions.setHasPlus(!state.hasPlus)}
				/>
				<Chip
					label="Rate from the menu"
					onPress={() => actions.setRateOpen(true)}
				/>
			</View>
			<AppText className="text-[11px]" color="background" variant="caption">
				{state.spoken} messages · rating opens at 15
				{state.myRating === undefined ? "" : ` · rated ★${state.myRating}`}
			</AppText>
		</>
	);
}
