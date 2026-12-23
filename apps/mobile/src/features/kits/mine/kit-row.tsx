import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { SUPPORT_KIT } from "@/components/support-kit/copy";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import {
	type KitCard,
	remixLine,
} from "@/components/support-kit/support-kit-model";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { useTokenColor } from "@/lib/use-token-color";

const COVER = 48;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;

/**
 * One kit in a list: its cover, name and maker (or its state), opening its page.
 * The rest goes to the pressable, so a `Link` can wrap it.
 */
export function KitRow({
	children,
	kit,
	line,
	...rest
}: {
	/** Under its lines. */
	children?: ReactNode;
	kit: KitCard;
	/** In place of the maker: where a kit they made stands. */
	line?: string | null;
} & Omit<ComponentProps<typeof PressScale>, "children">) {
	const subtle = useTokenColor("subtle");
	// A kit they made says so in its own line.
	const unchecked = kit.linkOnly === true && line === undefined;
	return (
		<PressScale
			accessibilityLabel={[
				kit.name,
				line,
				unchecked ? SUPPORT_KIT.sharedByLink : null,
				remixLine(kit),
			]
				.filter(Boolean)
				.join(". ")}
			accessibilityRole="button"
			className="flex-row items-center gap-3 py-2"
			{...rest}
		>
			<KitCover coverKey={kit.coverKey} size={COVER} />
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				{line === undefined ? (
					<MakerLine maker={kit.maker} />
				) : (
					<AppText color="muted" variant="footnote">
						{line}
					</AppText>
				)}
				{unchecked ? <UncheckedLine /> : null}
				<RemixLine kit={kit} />
				{children}
			</View>
			<Icon color={subtle} name={CHEVRON} size={14} />
		</PressScale>
	);
}
