import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { SUPPORT_KIT } from "@/components/support-kit/copy";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { useReadyKit } from "../kit-page-data";

const THINGS = { android: "stacks", ios: "square.stack.3d.up" } as const;
const LINK = { android: "link", ios: "link" } as const;

/** One fact about the kit as a chip: a need in the accent's wash, anything else quiet. */
function Fact({
	icon,
	label,
	testID,
	tone = "quiet",
}: {
	icon?: IconName;
	label: string;
	testID?: string;
	tone?: "need" | "quiet";
}) {
	const muted = useTokenColor("muted");
	return (
		<View
			className={cn(
				"h-8 flex-row items-center gap-1.5 rounded-full px-3",
				tone === "need" ? "bg-accent-wash" : "border border-border bg-surface"
			)}
			testID={testID}
		>
			{icon ? <Icon color={muted} name={icon} size={12} /> : null}
			<AppText
				color={tone === "need" ? "accentInk" : "muted"}
				variant="footnote"
				weight="semibold"
			>
				{label}
			</AppText>
		</View>
	);
}

/**
 * What the kit is for and how much is in it, as chips: its needs, then how many
 * things to try. A kit shared by link says on a line of its own that Xolace
 * hasn't checked it (#1240).
 */
export function KitFacts() {
	const { kit, linkOnly, takenDown } = useReadyKit();
	return (
		<View className="items-center gap-2">
			{takenDown ? null : (
				<View className="flex-row flex-wrap items-center justify-center gap-2">
					{kit.needs.map((need) => (
						<Fact key={need.slug} label={need.label} tone="need" />
					))}
					<Fact
						icon={THINGS}
						label={SUPPORT_KIT.thingsToTry(kit.items.length)}
					/>
				</View>
			)}
			{linkOnly ? (
				<Fact
					icon={LINK}
					label={SUPPORT_KIT.sharedByLink}
					testID="kit-shared-by-link"
				/>
			) : null}
		</View>
	);
}
