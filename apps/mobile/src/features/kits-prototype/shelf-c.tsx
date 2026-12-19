// PROTOTYPE (#1192) C: need first; inside a need, one curated pick then by fit. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { MOMENT, SHELF_NEEDS } from "./shelf-fixtures";
import { openNeed, useVisibleKits } from "./shelf-parts";

function NeedRow({
	need,
	blurb,
	soon,
}: {
	need: string;
	blurb: string;
	soon?: string;
}) {
	const muted = useTokenColor("muted");
	const ink = useTokenColor("accent-ink");
	const kits = useVisibleKits().filter((k) => k.needs.includes(need));
	return (
		<PressScale
			className="flex-row items-center gap-3 border-border border-b py-3.5"
			onPress={() => openNeed(need)}
		>
			<View className="flex-1 gap-0.5">
				<AppText variant="body" weight="semibold">
					{need}
				</AppText>
				<AppText color="muted" variant="footnote">
					{blurb}
				</AppText>
				{soon ? (
					<View className="flex-row items-center gap-1">
						<Icon
							color={ink}
							name={{ android: "event", ios: "calendar" }}
							size={11}
						/>
						<AppText color="accentInk" variant="caption">
							{soon}
						</AppText>
					</View>
				) : null}
			</View>
			<AppText color="subtle" variant="footnote">
				{kits.length === 1 ? "1 kit" : `${kits.length} kits`}
			</AppText>
			<Icon
				color={muted}
				name={{ android: "chevron_right", ios: "chevron.right" }}
				size={13}
			/>
		</PressScale>
	);
}

/** The need list; the one coming up for this user floats to the top. */
export function NeedList() {
	const sorted = [...SHELF_NEEDS].sort(
		(a, b) => Number(b.need === MOMENT.need) - Number(a.need === MOMENT.need)
	);
	return (
		<View>
			{sorted.map((n) => (
				<NeedRow
					blurb={n.blurb}
					key={n.need}
					need={n.need}
					soon={n.need === MOMENT.need ? MOMENT.line : undefined}
				/>
			))}
		</View>
	);
}

/** On Explore home, under the doors. */
export function ExploreKitsSectionC() {
	return (
		<View className="gap-1 px-4 pt-7">
			<AppText variant="headline">What's going on?</AppText>
			<AppText color="muted" variant="detail">
				Kits from people who've been there
			</AppText>
			<NeedList />
		</View>
	);
}

export function ShelfC() {
	return (
		<View className="gap-2 px-4 pt-2">
			<AppText color="muted" variant="callout">
				Pick one. Each has kits from people who've been there.
			</AppText>
			<NeedList />
		</View>
	);
}
