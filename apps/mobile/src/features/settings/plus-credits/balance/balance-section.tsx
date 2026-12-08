import { View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { PLUS_CREDITS_COPY as C } from "../copy";
import { LoadingRow } from "../loading-row";
import { usePlusCreditsScreen } from "../plus-credits-data";

/** Allotted and purchased credits, each with what it buys in talk and music. */
export function BalanceSection() {
	const { balance } = usePlusCreditsScreen().state;
	return (
		<View>
			<SectionTitle>{C.balance.title}</SectionTitle>
			<SettingsCard>
				{balance.kind === "loading" ? <LoadingRow /> : null}
				{balance.kind === "settling" ? (
					<TileRow label={balance.line} last />
				) : null}
				{balance.kind === "ready" ? (
					<>
						<TileRow
							a11y={balance.allotted.a11y}
							label={C.balance.allotted}
							sub={balance.allotted.line}
							value={balance.allotted.credits}
						/>
						<TileRow
							a11y={balance.purchased.a11y}
							label={C.balance.purchased}
							last
							sub={balance.purchased.line}
							value={balance.purchased.credits}
						/>
					</>
				) : null}
			</SettingsCard>
			<Footnote>{C.balance.footnote}</Footnote>
		</View>
	);
}
