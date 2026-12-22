// PROTOTYPE (throwaway, #1290). The floating ‹ take › pill and its scenario panel: what
// the backend would refuse, Plus, whether the primer was seen, the request's answer, and
// the way into the thread for the first view and rating. Dev builds only (the route is
// __DEV__-gated).
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import { AppText } from "@/components/shared/app-text";
import { setThemeWithFonts } from "@/design/fonts";
import { oppositeVariant } from "@/design/themes";
import { cn } from "@/lib/cn";
import { type Outcome, REFUSALS } from "../seeker-fixtures";
import { actions, type Take, useSeeker } from "../use-seeker-proto";
import { threadSeat } from "./bits";

export const TAKES: { key: Take; label: string }[] = [
	{ key: "a", label: "A · Profile is home" },
	{ key: "b", label: "B · Chat is home" },
	{ key: "c", label: "C · Stay on Connect" },
	{ key: "d", label: "D · Mix" },
];

const OUTCOMES: { key: Outcome; label: string }[] = [
	{ key: "requested", label: "Waiting" },
	{ key: "accepted", label: "Accepted" },
	{ key: "declined", label: "Declined" },
	{ key: "expired", label: "Expired (48h)" },
];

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
	take,
	onStep,
}: {
	take: Take;
	onStep: (d: number) => void;
}) {
	const s = useSeeker();
	const [open, setOpen] = useState(false);
	const insets = useSafeAreaInsets();
	const { theme } = useUniwind();
	const dark = theme.endsWith("dark");
	const label = TAKES.find((t) => t.key === take)?.label ?? "";
	const thread = (stage: "first" | "rating") =>
		router.push(
			`/proto-thread?variant=blend&seeker=${threadSeat(take)}&stage=${stage}`
		);
	return (
		<View
			className="absolute items-center gap-2 self-center"
			pointerEvents="box-none"
			style={{ bottom: insets.bottom + 14 }}
		>
			{open ? (
				<View className="w-[345px] gap-2 rounded-[20px] bg-foreground/90 p-3 shadow-card">
					<AppText className="text-[11px]" color="background" variant="caption">
						Before asking
					</AppText>
					<View className="flex-row flex-wrap gap-1.5">
						{REFUSALS.map((r) => (
							<Chip
								key={r.key}
								label={r.label}
								on={s.refusal === r.key}
								onPress={() => actions.setRefusal(r.key)}
							/>
						))}
						<Chip
							label="Has Plus"
							on={s.hasPlus}
							onPress={() => actions.setHasPlus(!s.hasPlus)}
						/>
						<Chip
							label="Primer seen"
							on={s.primerSeen}
							onPress={() => actions.setPrimerSeen(!s.primerSeen)}
						/>
					</View>
					<AppText className="text-[11px]" color="background" variant="caption">
						The answer {s.request ? "" : "(asks Amara)"}
					</AppText>
					<View className="flex-row flex-wrap gap-1.5">
						{OUTCOMES.map((o) => (
							<Chip
								key={o.key}
								label={o.label}
								on={s.request?.status === o.key}
								onPress={() => actions.setOutcome(o.key)}
							/>
						))}
					</View>
					<View className="flex-row flex-wrap gap-1.5">
						<Chip
							label="Thread: just accepted"
							onPress={() => thread("first")}
						/>
						<Chip label="Thread: rating" onPress={() => thread("rating")} />
						<Chip label="Connect" onPress={() => actions.go("connect")} />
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
				</View>
			) : null}
			<View className="flex-row items-center rounded-full bg-foreground/90 px-1 py-1 shadow-card">
				<Pressable className="px-3 py-1" hitSlop={6} onPress={() => onStep(-1)}>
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
						{label} {open ? "▾" : "▴"}
					</AppText>
				</Pressable>
				<Pressable className="px-3 py-1" hitSlop={6} onPress={() => onStep(1)}>
					<AppText color="background" variant="callout" weight="semibold">
						›
					</AppText>
				</Pressable>
			</View>
		</View>
	);
}
