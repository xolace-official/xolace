import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { goBack } from "@/components/shared/back-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { VERIFIED } from "@/components/shared/xolace-mark";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { MUTED_ICON } from "../../acts/acts";
import { COPY } from "../../copy";
import { SolidPill } from "../solid-pill";
import { useThreadScreen } from "../thread-data";
import { backLabel } from "./back-label";

const BACK = { android: "arrow_back", ios: "chevron.left" } as const;
/** After the name, where tapping it opens a menu. */
export const OPENS = {
	android: "chevron_right",
	ios: "chevron.right",
} as const;
const HELP = { android: "support", ios: "lifepreserver" } as const;

export function SolidBar() {
	const { actions, state } = useThreadScreen();
	const foreground = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<View className="flex-row items-center justify-between px-gutter">
			<Circle
				color={foreground}
				count={state.elsewhere?.count}
				icon={BACK}
				label={backLabel(state.elsewhere)}
				onPress={goBack}
			/>
			<Circle
				color={danger}
				icon={HELP}
				label={COPY.help}
				onPress={actions.openHelp}
			/>
		</View>
	);
}

/** With a `count`, a pill. */
function Circle({
	color,
	count,
	icon,
	label,
	onPress,
}: {
	color: string;
	count?: string;
	icon: IconName;
	label: string;
	onPress: () => void;
}) {
	return (
		<PressScale accessibilityLabel={label} hitSlop={6} onPress={onPress}>
			<SolidPill
				className={cn(
					"h-11 min-w-11 flex-row items-center justify-center gap-1.5",
					count && "px-3"
				)}
			>
				<Icon color={color} name={icon} size={20} />
				{count ? (
					<View className="rounded-full bg-foreground/10 px-1.5 py-0.5">
						<AppText variant="footnote" weight="semibold">
							{count}
						</AppText>
					</View>
				) : null}
			</SolidPill>
		</PressScale>
	);
}

/** Whose thread it is. The subtitle is in the pill too: outside it, it is on top of messages. */
export interface NamePillProps {
	muted?: boolean;
	name: string;
	/** It is Xolace itself. */
	official?: boolean;
	/** Tapping it opens the menu, so it shows a chevron. */
	opens?: boolean;
	subtitle?: string;
}

export function SolidName({
	muted,
	name,
	official,
	opens,
	subtitle,
}: NamePillProps) {
	const quiet = useTokenColor("muted");
	const accent = useTokenColor("accent");
	return (
		<SolidPill className="min-h-7 items-center justify-center px-3 py-1">
			<View className="flex-row items-center gap-1">
				<AppText
					className="shrink"
					numberOfLines={1}
					variant="footnote"
					weight="semibold"
				>
					{name}
				</AppText>
				{official ? <Icon color={accent} name={VERIFIED} size={12} /> : null}
				{muted ? <Icon color={quiet} name={MUTED_ICON} size={12} /> : null}
				{opens ? <Icon color={quiet} name={OPENS} size={12} /> : null}
			</View>
			{subtitle ? (
				<AppText
					className="text-[11px]"
					color="muted"
					numberOfLines={1}
					variant="caption"
				>
					{subtitle}
				</AppText>
			) : null}
		</SolidPill>
	);
}
