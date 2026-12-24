import type { ReactNode } from "react";
import { View } from "react-native";
import { CHEVRON_GLYPH } from "@/components/settings-kit/settings-layout";
import { TintPress } from "@/components/settings-kit/tint-press";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { SUPPORT_KIT } from "@/components/support-kit/copy";
import { KitCover } from "@/components/support-kit/kit-cover";
import { MakerLine } from "@/components/support-kit/maker-line";
import { RemixLine } from "@/components/support-kit/remix-line";
import {
	type KitCard,
	remixLine,
} from "@/components/support-kit/support-kit-model";
import { UncheckedLine } from "@/components/support-kit/unchecked-line";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";

/** The cover's side; the list's hairlines start past it (`KIT_LINE_FROM`). */
const COVER = 44;
/** Row padding, the cover and the gap after it: where a list of these rows draws its hairlines from. */
export const KIT_LINE_FROM = 16 + COVER + 12;
const CHEVRON: IconName = { android: "chevron_right", ios: "chevron.right" };

/**
 * One kit as a row of a grouped list on "Your kits": its cover, name and maker,
 * opening its page. A kit they made shows where it stands as a chip beside the
 * name (`standing`) and its numbers under it, in place of the maker.
 */
export function KitListRow({
	kit,
	numbers,
	onPress,
	onTheShelf = false,
	standing,
	testID,
	trailing,
}: {
	kit: KitCard;
	/** A made kit's numbers, once it has any. */
	numbers?: string | null;
	onPress: () => void;
	/** The chip takes the accent: it's out where others can add it. */
	onTheShelf?: boolean;
	/** Where a kit they made stands; null for a state this build doesn't know. */
	standing?: string | null;
	testID: string;
	/** Before the chevron: the Update badge. */
	trailing?: ReactNode;
}) {
	const subtle = useTokenColor("subtle");
	const made = standing !== undefined;
	// A kit they made says so in its own chip.
	const unchecked = kit.linkOnly === true && !made;
	return (
		<TintPress
			accessibilityLabel={[
				kit.name,
				standing,
				numbers,
				unchecked ? SUPPORT_KIT.sharedByLink : null,
				remixLine(kit),
			]
				.filter(Boolean)
				.join(". ")}
			className="flex-row items-center gap-3 px-4 py-3"
			onPress={onPress}
			testID={testID}
		>
			<KitCover coverKey={kit.coverKey} size={COVER} />
			<View className="flex-1 gap-0.5">
				<View className="flex-row items-center gap-2">
					<AppText
						className="shrink"
						numberOfLines={1}
						variant="subhead"
						weight="semibold"
					>
						{kit.name}
					</AppText>
					{standing ? (
						<View
							className={cn(
								"rounded-full px-2 py-0.5",
								onTheShelf ? "bg-accent-wash" : "bg-surface-secondary"
							)}
						>
							<AppText
								color={onTheShelf ? "accentInk" : "muted"}
								variant="caption"
								weight="semibold"
							>
								{standing}
							</AppText>
						</View>
					) : null}
				</View>
				{made ? null : <MakerLine maker={kit.maker} />}
				{numbers ? (
					<AppText color="muted" variant="footnote">
						{numbers}
					</AppText>
				) : null}
				{unchecked ? <UncheckedLine /> : null}
				<RemixLine kit={kit} />
			</View>
			{trailing}
			<Icon
				color={subtle}
				name={CHEVRON}
				size={CHEVRON_GLYPH}
				weight="semibold"
			/>
		</TintPress>
	);
}
