import type { ComponentProps } from "react";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

const CHEVRON = 16;
const GLYPH = 14;

type Props = Omit<ComponentProps<typeof PressScale>, "children"> & {
	label: string;
	icon?: IconName;
};

/**
 * A capsule that opens an `AppMenu`: what's chosen, then a chevron. The
 * Android twin of the SwiftUI menus' capsule label. Give it as the menu's
 * trigger; it takes the menu's ref and press.
 */
export function MenuChip({ label, icon, className, ...rest }: Props) {
	const ink = useTokenColor("foreground");
	return (
		<PressScale
			accessibilityLabel={label}
			className={cn(
				"flex-row items-center gap-1 self-start rounded-full bg-surface-secondary py-1.5 pr-2 pl-3",
				className
			)}
			{...rest}
		>
			{icon ? <Icon color={ink} name={icon} size={GLYPH} /> : null}
			<AppText variant="footnote" weight="semibold">
				{label}
			</AppText>
			<Icon
				color={ink}
				name={{ android: "expand_more", ios: "chevron.down" }}
				size={CHEVRON}
			/>
		</PressScale>
	);
}
