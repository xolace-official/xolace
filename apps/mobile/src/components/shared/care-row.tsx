import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Card } from "@/components/shared/card";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn, tv } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

const GLYPHS = {
	call: { android: "call", ios: "phone.fill" },
	text: { android: "chat_bubble", ios: "message.fill" },
} as const satisfies Record<string, IconName>;
const GLYPH_SIZE = 13;
const ROW_RADIUS = 22;
const PILL_HIT_SLOP = { bottom: 2, top: 2 };

const pill = tv({
	base: "h-10 flex-row items-center gap-1.5 rounded-full px-4",
	variants: { tone: { accent: "bg-accent-wash", care: "bg-danger-wash" } },
});

interface Props {
	action: string;
	className?: string;
	/** Drawn on the pill: a phone or a message. */
	glyph?: keyof typeof GLYPHS;
	onPress: () => void;
	sub: string;
	title: string;
	tone?: "care" | "accent";
}

export function CareRow({
	title,
	sub,
	action,
	onPress,
	tone = "care",
	glyph,
	className,
}: Props) {
	const dangerInk = useTokenColor("danger-ink");
	return (
		<Card
			className={cn("flex-row items-center gap-3 py-3 pr-3 pl-4", className)}
			flat
			radius={ROW_RADIUS}
		>
			<View className="flex-1 gap-0.5">
				<AppText variant="subhead" weight="semibold">
					{title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{sub}
				</AppText>
			</View>
			<PressScale
				accessibilityLabel={`${action}: ${title}`}
				className={pill({ tone })}
				hitSlop={PILL_HIT_SLOP}
				onPress={onPress}
			>
				{glyph ? (
					<Icon color={dangerInk} name={GLYPHS[glyph]} size={GLYPH_SIZE} />
				) : null}
				<AppText
					className="text-[15.5px]"
					color={tone === "care" ? "dangerInk" : "accentInk"}
					variant="callout"
					weight="semibold"
				>
					{action}
				</AppText>
			</PressScale>
		</Card>
	);
}
