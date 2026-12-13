import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckInScreen } from "@/features/coming-back/check-in/check-in-screen";
import { CheckInProvider } from "@/features/coming-back/check-in-data";
import {
	answersOf,
	type CheckInAnswer,
	isCareful,
	questionOf,
} from "@/features/coming-back/coming-back-model";
import type { Answer, CheckInTier } from "@/features/coming-back/copy";
import {
	FIXTURE_TOOL_ANCHOR,
	fixtureCard,
} from "@/features/coming-back/dev/fixtures";

const noop = () => undefined;
const NOD = "12 days of showing up. It counts.";
/** iOS page sheet: 10 pt under the status bar. */
const SHEET_GAP = 10;

export function FixtureCheckIn({
	tier = "standard",
	escalation = false,
	picked: initial = null,
	tool = false,
}: {
	tier?: CheckInTier;
	escalation?: boolean;
	picked?: Answer | null;
	/** Asks about a tool they said helped (#1104), not the mirror. */
	tool?: boolean;
}) {
	const card = {
		...fixtureCard(tier, tool ? FIXTURE_TOOL_ANCHOR : undefined),
		escalationDerived: escalation,
	};
	const answers = answersOf(card);
	const [picked, setPicked] = useState<Answer | null>(initial);
	const [chosen, setChosen] = useState<CheckInAnswer | null>(
		answers.find((a) => a.response === initial) ?? null
	);
	const [note, setNote] = useState("");
	const [share, setShare] = useState(false);
	const careful = isCareful(card);
	const insets = useSafeAreaInsets();
	return (
		<View
			className="flex-1 bg-scrim"
			style={{ paddingTop: insets.top + SHEET_GAP }}
		>
			<View className="flex-1 overflow-hidden rounded-t-[38px] bg-background">
				<CheckInProvider
					value={{
						actions: {
							close: noop,
							done: noop,
							go: noop,
							leaving: noop,
							pick: (a) => {
								setPicked((p) => p ?? a.response);
								setChosen((c) => c ?? a);
							},
							resources: noop,
							setNote,
							setShare,
							vent: noop,
						},
						state: {
							answers,
							card,
							careful,
							chosen,
							loading: false,
							nod: NOD,
							note,
							picked,
							question: questionOf(card),
							reduced: false,
							saving: false,
							share: careful ? false : share,
						},
					}}
				>
					<CheckInScreen />
				</CheckInProvider>
			</View>
		</View>
	);
}
