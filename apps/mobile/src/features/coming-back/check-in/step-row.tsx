import { ActivityIndicator, View } from "react-native";
import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColors } from "@/lib/use-token-color";

const TITLE = { fontSize: 15 } as const;
const SUB = { fontSize: 12.5 } as const;
const GLYPH = { chevron: 13, icon: 16 } as const;

/** One row of a check-in's next step: a place, their tool, Talk, Let it out. */
export function StepRow({
	tag,
	title,
	sub,
	icon,
	care = false,
	busy = false,
	onPress,
	testID,
}: {
	/** A line over the title: "One thing to try". */
	tag?: string;
	title: string;
	sub: string;
	icon: IconName;
	/** Crisis resources: the danger wash and ink. */
	care?: boolean;
	/** Waiting on its way (Talk, for the answer to save): a spinner, no taps. */
	busy?: boolean;
	onPress: () => void;
	testID: string;
}) {
	const [dangerInk, accentInk, subtle] = useTokenColors([
		"danger-ink",
		"accent-ink",
		"subtle",
	]);
	return (
		<PressScale
			accessibilityLabel={`${tag ? `${tag}. ` : ""}${title}. ${sub}`}
			accessibilityRole="button"
			accessibilityState={{ busy }}
			className={cn(
				"min-h-15.5 flex-row items-center gap-3 px-3.5 py-1.5",
				care ? "bg-danger-wash" : "bg-surface-secondary",
				tag && "py-2.5"
			)}
			disabled={busy}
			haptic={Presets.System.selection}
			onPress={onPress}
			testID={testID}
		>
			<View className="size-9 items-center justify-center rounded-full bg-surface">
				<Icon
					color={(care ? dangerInk : accentInk) ?? ""}
					name={icon}
					size={GLYPH.icon}
				/>
			</View>
			<View className="flex-1 gap-px">
				{tag ? (
					<AppText color="accentInk" variant="caption" weight="semibold">
						{tag}
					</AppText>
				) : null}
				<AppText
					color={care ? "dangerInk" : "foreground"}
					style={TITLE}
					variant="callout"
					weight="semibold"
				>
					{title}
				</AppText>
				<AppText color="muted" style={SUB} variant="footnote">
					{sub}
				</AppText>
			</View>
			{busy ? (
				<ActivityIndicator colorClassName="accent-subtle" size="small" />
			) : (
				<Icon
					color={subtle ?? ""}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={GLYPH.chevron}
					weight="semibold"
				/>
			)}
		</PressScale>
	);
}

/** Rows of a next step, in one rounded group. */
export function StepGroup({ children }: { children: React.ReactNode }) {
	return (
		<View className="gap-px overflow-hidden rounded-tile bg-separator">
			{children}
		</View>
	);
}
