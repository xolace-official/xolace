// PROTOTYPE (throwaway, #1290). Pieces every take draws: a plain top bar, a Xolacer's
// head, their tags, a refusal, the primer's lines, and the way into the thread prototype.
import { router } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../parts/xolacer-avatar";
import {
	PRIMER,
	type ProtoXolacer,
	type RefusalCopy,
} from "../seeker-fixtures";
import { actions, type Take } from "../use-seeker-proto";

export const BACK = { android: "arrow_back", ios: "chevron.left" } as const;

/**
 * The accepted chat, in the thread prototype's decided D, seen from the seeker's side.
 * Take D (the mix) has no thread take of its own yet: it opens C's, and the thread's own
 * chips switch between A, B and C for the safety card and rating.
 */
export function openThread(take: Take) {
	const seat = threadSeat(take);
	router.push(`/proto-thread?variant=blend&seeker=${seat}&stage=first`);
}

export const threadSeat = (take: Take) => (take === "d" ? "c" : take);

export function TopBar({
	title,
	onBack,
	right,
}: {
	title?: string;
	onBack?: () => void;
	right?: React.ReactNode;
}) {
	const insets = useSafeAreaInsets();
	const fg = useTokenColor("foreground");
	return (
		<View
			className="flex-row items-center px-3 pb-2"
			style={{ paddingTop: insets.top + 6 }}
		>
			<View className="w-16">
				{onBack ? (
					<PressScale accessibilityLabel="Back" hitSlop={10} onPress={onBack}>
						<Icon color={fg} name={BACK} size={20} />
					</PressScale>
				) : null}
			</View>
			<AppText center className="flex-1" variant="subhead" weight="semibold">
				{title ?? ""}
			</AppText>
			<View className="w-16 items-end">{right}</View>
		</View>
	);
}

export function Tags({ tags }: { tags: string[] }) {
	return (
		<View className="flex-row flex-wrap justify-center gap-1.5">
			{tags.map((t) => (
				<View className="rounded-full bg-surface-secondary px-3 py-1" key={t}>
					<AppText color="muted" variant="caption" weight="semibold">
						{t}
					</AppText>
				</View>
			))}
		</View>
	);
}

/** Face, name, rating and presence. `size` picks how loud. */
export function Head({
	x,
	size = 96,
	dim,
}: {
	x: ProtoXolacer;
	size?: number;
	dim?: boolean;
}) {
	return (
		<View className="items-center gap-1.5">
			<XolacerAvatar
				id={x.id}
				muted={dim}
				name={x.name}
				online={x.present}
				size={size}
			/>
			<AppText className="mt-2" variant={size > 70 ? "title" : "headline"}>
				{x.name}
			</AppText>
			<AppText color="muted" variant="footnote">
				{x.rating} · {x.present ? "here now" : "replies within a day"}
			</AppText>
		</View>
	);
}

/** Why you can't ask, said before you tap, with the one thing you can do instead. */
export function RefusalCard({
	copy,
	plusSlot,
	onAction,
	tight,
}: {
	copy: RefusalCopy;
	plusSlot?: boolean;
	onAction?: () => void;
	tight?: boolean;
}) {
	return (
		<View className="gap-2">
			<View
				className={cn(
					"items-center gap-1 rounded-[24px] bg-surface px-5",
					tight ? "py-3" : "py-4"
				)}
				style={{ borderCurve: "continuous" }}
			>
				<AppText center variant="callout" weight="semibold">
					{copy.title}
				</AppText>
				<AppText center color="muted" variant="footnote">
					{copy.body}
				</AppText>
				{copy.action ? (
					<GlassButton
						className="mt-2 h-10 items-center justify-center px-5"
						fill="secondary"
						onPress={onAction}
					>
						<AppText variant="callout" weight="semibold">
							{copy.action}
						</AppText>
					</GlassButton>
				) : null}
			</View>
			{plusSlot ? <PlusSlot /> : null}
		</View>
	);
}

/** Where a Plus upsell would sit on the 3-chat limit, for someone without Plus. Empty in v1. */
export function PlusSlot() {
	return (
		<View className="items-center rounded-[18px] border border-separator border-dashed px-4 py-2">
			<AppText color="subtle" variant="caption">
				Plus upsell slot · later, not v1
			</AppText>
		</View>
	);
}

export function PrimerLines({ compact }: { compact?: boolean }) {
	const ink = useTokenColor("accent-ink");
	return (
		<View className={compact ? "gap-3" : "gap-5"}>
			{PRIMER.map((p) => (
				<View className="flex-row gap-3" key={p.title}>
					<Icon color={ink} name={p.icon} size={compact ? 16 : 20} />
					<View className="flex-1 gap-0.5">
						<AppText variant="callout" weight="semibold">
							{p.title}
						</AppText>
						<AppText color="muted" variant="footnote">
							{p.body}
						</AppText>
					</View>
				</View>
			))}
		</View>
	);
}

/** Where a refusal's action goes. */
export function refusalAction(copy: RefusalCopy) {
	return () => actions.go(copy.to === "roster" ? "roster" : "connect");
}
