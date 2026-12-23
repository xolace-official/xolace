import { ScrollView, View } from "react-native";
import { FilterChip } from "@/components/shared/filter-chip";
import type { KitNeed } from "@/components/support-kit/support-kit-model";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { KIT_SHELF } from "./copy";
import { useShelfScreen } from "./shelf-data";

/**
 * "All", then each need the team keeps, in its order. Their taps never reach
 * PostHog: a need says what someone is going through.
 */
export function NeedChips({
	need,
	needs,
}: {
	need: string | null;
	needs: readonly KitNeed[];
}) {
	const { actions } = useShelfScreen();
	return (
		<View {...NO_AUTOCAPTURE}>
			<ScrollView
				accessibilityLabel={KIT_SHELF.filter}
				contentContainerClassName="gap-2 px-gutter"
				horizontal
				showsHorizontalScrollIndicator={false}
			>
				<FilterChip
					label={KIT_SHELF.all}
					on={need === null}
					onPress={() => actions.pickNeed(null)}
					testID="kits-need-all"
				/>
				{needs.map(({ label, slug }) => (
					<FilterChip
						key={slug}
						label={label}
						on={need === slug}
						onPress={() => actions.pickNeed(slug)}
						testID={`kits-need-${slug}`}
					/>
				))}
			</ScrollView>
		</View>
	);
}
