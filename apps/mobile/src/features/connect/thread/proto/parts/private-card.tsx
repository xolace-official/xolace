// PROTOTYPE (throwaway, #1271). The private cards only one person sees (ADR 0017):
// crisis resources, the Xolacer's how-to-respond card, a warning, a report outcome.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { CARD_COPY, COUNTERPART } from "../proto-fixtures";
import type { CardKind } from "../proto-model";

const ICON: Record<CardKind, IconName> = {
	crisis: { android: "health_and_safety", ios: "lifepreserver.fill" },
	howToRespond: { android: "visibility_off", ios: "eye.slash" },
	reportOutcome: { android: "flag", ios: "flag.fill" },
	safetyHero: { android: "shield", ios: "checkmark.shield" },
	safetyTips: { android: "shield", ios: "checkmark.shield" },
	warning: { android: "warning", ios: "exclamationmark.triangle.fill" },
};

export function PrivateCard({
	kind,
	look,
}: {
	kind: CardKind;
	look: "imessage" | "signal" | "calm";
}) {
	const copy = CARD_COPY[kind];
	const crisis = kind === "crisis";
	const ink = useTokenColor(crisis ? "danger-ink" : "accent-ink");
	if (kind === "safetyHero") {
		return <SafetyHero />;
	}
	return (
		<View
			className={cn(
				"my-3 gap-2 p-4",
				look === "imessage" && "mx-8 rounded-[22px] bg-surface",
				look === "signal" && "mx-4 rounded-[14px] border border-separator",
				look === "calm" &&
					"mx-6 rounded-card border-accent/40 border-l-2 bg-surface/60",
				crisis && look !== "calm" && "bg-danger-wash"
			)}
			style={{ borderCurve: "continuous" }}
		>
			<View className="flex-row items-center gap-2">
				<Icon color={ink} name={ICON[kind]} size={15} />
				<AppText
					className="flex-1 text-[14px]"
					color={crisis ? "dangerInk" : "accentInk"}
					variant="callout"
					weight="semibold"
				>
					{copy.title}
				</AppText>
			</View>
			<AppText
				className="text-[14px] leading-[20px]"
				color="muted"
				variant="callout"
			>
				{copy.body}
			</AppText>
			<PressScale
				className={cn(
					"mt-1 h-9 items-center justify-center self-start rounded-full px-4",
					crisis ? "bg-danger-ink" : "bg-surface-secondary"
				)}
			>
				<AppText
					className="text-[14px]"
					color={crisis ? "background" : "foreground"}
					variant="callout"
					weight="semibold"
				>
					{copy.cta}
				</AppText>
			</PressScale>
		</View>
	);
}

/** #1290 take C: the empty thread is the card. Centred, big, the Xolacer's face on top. */
function SafetyHero() {
	const copy = CARD_COPY.safetyHero;
	const ink = useTokenColor("accent-ink");
	return (
		<View className="mx-10 mt-16 mb-6 items-center gap-3">
			<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={84} />
			<AppText center className="mt-2" variant="headline">
				{copy.title}
			</AppText>
			<AppText
				center
				className="leading-[21px]"
				color="muted"
				variant="callout"
			>
				{copy.body}
			</AppText>
			<PressScale className="mt-1 flex-row items-center gap-1.5">
				<Icon color={ink} name={ICON.safetyTips} size={14} />
				<AppText color="accentInk" variant="footnote" weight="semibold">
					{copy.cta}
				</AppText>
			</PressScale>
		</View>
	);
}
