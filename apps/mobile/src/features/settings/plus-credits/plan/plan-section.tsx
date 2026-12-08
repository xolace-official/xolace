import { Platform, View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { PLUS_CREDITS_COPY as C, PLUS_CREDITS_ICONS as I } from "../copy";
import { LoadingRow } from "../loading-row";
import { usePlusCreditsScreen } from "../plus-credits-data";

const STORE = Platform.OS === "android" ? "android" : "ios";

/**
 * Xolace+: a Plus user's plan, price and renewal with Manage (Customer
 * Center); a free user's way to the paywall. Either's gifted months
 * waiting (#1029). Restore for both, and while Plus status loads (it locks
 * nothing).
 */
export function PlanSection() {
	const { state, actions } = usePlusCreditsScreen();
	const { plan } = state;
	return (
		<View className="mt-7">
			<SectionTitle>{C.plan.title}</SectionTitle>
			<SettingsCard>
				{plan.kind === "loading" ? <LoadingRow /> : null}
				{plan.kind === "free" ? (
					<TileRow
						icon={I.plus}
						label={plan.title}
						onPress={actions.openPlus}
						sub={plan.line}
					/>
				) : null}
				{plan.kind === "plus" ? (
					<>
						<TileRow
							icon={I.plus}
							label={plan.title}
							sub={plan.renewal ?? undefined}
							value={plan.price ?? undefined}
						/>
						<TileRow
							icon={I.manage}
							label={C.plan.manage}
							onPress={actions.manage}
						/>
					</>
				) : null}
				{plan.kind !== "loading" && plan.waiting ? (
					<TileRow
						icon={I.waiting}
						label={plan.waiting.title}
						sub={plan.waiting.line}
					/>
				) : null}
				<TileRow
					icon={I.restore}
					label={C.plan.restore}
					last
					onPress={state.restoring ? undefined : actions.restore}
					trail="none"
					value={state.restoring ? C.plan.restoring : undefined}
				/>
			</SettingsCard>
			<Footnote>{C.plan.restoreNote[STORE]}</Footnote>
		</View>
	);
}
