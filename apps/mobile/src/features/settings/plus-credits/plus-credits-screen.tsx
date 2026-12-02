import { ScrollView } from "react-native";
import { ActivitySection } from "./activity/activity-section";
import { BalanceSection } from "./balance/balance-section";
import { PacksSection } from "./packs/packs-section";
import { PlanSection } from "./plan/plan-section";

/** Settings › Plus & credits (#970): credits, Xolace+, packs and recent activity. */
export function PlusCreditsScreen() {
	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
		>
			<BalanceSection />
			<PlanSection />
			<PacksSection />
			<ActivitySection />
		</ScrollView>
	);
}
