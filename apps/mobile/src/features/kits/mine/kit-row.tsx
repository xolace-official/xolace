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
	uncheckedMaker,
} from "@/components/support-kit/support-kit-model";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { useTokenColor } from "@/lib/use-token-color";

const COVER = 48;
const CHEVRON = { android: "chevron_right", ios: "chevron.right" } as const;

/** One kit in a list: its cover, name and maker (or its state), opening its page. */
export function KitRow({
	kit,
	line,
	onPress,
	testID,
}: {
	kit: KitCard;
	/** In place of the maker: where a kit they made stands. */
	line?: string | null;
	onPress: () => void;
	testID?: string;
}) {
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
			onPress={onPress}
			testID={testID}
		>
			<KitCover coverKey={kit.coverKey} size={COVER} />
			<View className="flex-1 gap-0.5">
				<AppText numberOfLines={1} variant="callout" weight="semibold">
					{kit.name}
				</AppText>
				{line === undefined ? (
					<MakerLine
						maker={kit.linkOnly ? uncheckedMaker(kit.maker) : kit.maker}
					/>
				) : (
					<AppText color="muted" variant="footnote">
						{line}
					</AppText>
				)}
				{unchecked ? <UncheckedLine /> : null}
				<RemixLine kit={kit} />
			</View>
			<Icon color={subtle} name={CHEVRON} size={14} />
		</PressScale>
	);
}
