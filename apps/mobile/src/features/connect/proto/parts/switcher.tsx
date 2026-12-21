// PROTOTYPE (throwaway, #1275). The floating ‹ variant › pill above the tab bar, and its
// scenario panel: who I am, the switch-over stage, offline, an arrival, empty and loading.
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import { AppText } from "@/components/shared/app-text";
import { setThemeWithFonts } from "@/design/fonts";
import { oppositeVariant } from "@/design/themes";
import { cn } from "@/lib/cn";
import { actions, useProtoConnect, type Variant } from "../use-proto-connect";

export const VARIANTS: { key: Variant; label: string }[] = [
	{ key: "imessage", label: "A · iMessage list" },
	{ key: "signal", label: "B · Signal folders" },
	{ key: "today", label: "C · Today, refined" },
	{ key: "mix", label: "D · Your mix" },
	{ key: "flat", label: "E · No lines" },
];

const TAB_BAR = 58;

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

export function Switcher({ variant }: { variant: Variant }) {
	const s = useProtoConnect();
	const [open, setOpen] = useState(false);
	const insets = useSafeAreaInsets();
	const { theme } = useUniwind();
	const dark = theme.endsWith("dark");
	const i = VARIANTS.findIndex((v) => v.key === variant);
	const step = (d: number) =>
		router.setParams({
			variant: VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length].key,
		});
	return (
		<View
			className="absolute items-center gap-2 self-center"
			pointerEvents="box-none"
			style={{ bottom: insets.bottom + TAB_BAR + 10 }}
		>
			{open ? (
				<View className="w-[340px] gap-2 rounded-[20px] bg-foreground/90 p-3 shadow-card">
					<View className="flex-row flex-wrap gap-1.5">
						<Chip
							label="Seeker"
							on={s.me === "seeker"}
							onPress={() => actions.setMe("seeker")}
						/>
						<Chip
							label="Xolacer"
							on={s.me === "xolacer"}
							onPress={() => actions.setMe("xolacer")}
						/>
						<Chip label="Receive a message" onPress={actions.receive} />
					</View>
					<View className="flex-row flex-wrap gap-1.5">
						<Chip
							label="Letter arrives"
							on={s.letterWaiting}
							onPress={() => actions.setLetterWaiting(!s.letterWaiting)}
						/>
						{s.me === "xolacer" ? (
							<>
								<Chip
									label="Paused"
									on={s.paused}
									onPress={() => actions.setPaused(!s.paused)}
								/>
								<Chip
									label="Not published"
									on={!s.published}
									onPress={() => actions.setPublished(!s.published)}
								/>
							</>
						) : null}
					</View>
					<View className="flex-row flex-wrap gap-1.5">
						<Chip
							label="Holding"
							on={s.stage === "holding"}
							onPress={() => actions.setStage("holding")}
						/>
						<Chip
							label="Intro"
							on={s.stage === "intro"}
							onPress={() => actions.setStage("intro")}
						/>
						<Chip
							label="List"
							on={s.stage === "list"}
							onPress={() => actions.setStage("list")}
						/>
					</View>
					<View className="flex-row flex-wrap gap-1.5">
						<Chip
							label={s.offline ? "Offline ✓" : "Go offline"}
							on={s.offline}
							onPress={() => actions.setOffline(!s.offline)}
						/>
						<Chip
							label="Empty"
							on={s.empty}
							onPress={() => actions.setEmpty(!s.empty)}
						/>
						<Chip
							label="Loading"
							on={s.loading}
							onPress={() => actions.setLoading(!s.loading)}
						/>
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
						<Chip label="Reset" onPress={actions.reset} />
					</View>
					<AppText className="text-[11px]" color="background" variant="caption">
						Swipe a row either way · long-press for the menu · tap a chat for
						the thread
					</AppText>
				</View>
			) : null}
			<View className="flex-row items-center rounded-full bg-foreground/90 px-1 py-1 shadow-card">
				<Pressable className="px-3 py-1" hitSlop={6} onPress={() => step(-1)}>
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
						{VARIANTS[i]?.label} {open ? "▾" : "▴"}
					</AppText>
				</Pressable>
				<Pressable className="px-3 py-1" hitSlop={6} onPress={() => step(1)}>
					<AppText color="background" variant="callout" weight="semibold">
						›
					</AppText>
				</Pressable>
			</View>
		</View>
	);
}
