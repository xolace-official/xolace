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
	type WaitingCard,
} from "@/features/coming-back/coming-back-model";
import type { Answer, CheckInTier } from "@/features/coming-back/copy";
import { fixtureCard } from "@/features/coming-back/dev/fixtures";
import { moveOf } from "@/features/coming-back/event-move-model";
import type { NextStep } from "@/features/coming-back/use-next-step";

const noop = () => undefined;
const NOD = "12 days of showing up. It counts.";
/** iOS page sheet: 10 pt under the status bar. */
const SHEET_GAP = 10;

export function FixtureCheckIn({
	tier = "standard",
	escalation = false,
	picked: initial = null,
	anchor,
	moving = false,
	nextStep = null,
}: {
	tier?: CheckInTier;
	escalation?: boolean;
	picked?: Answer | null;
	/** What it asks about, as the server sends it (#1104, #1106); else the mirror. */
	anchor?: WaitingCard["anchor"];
	/** It got moved's day picker open (#1111). */
	moving?: boolean;
	/** What memory adds to a not-good answer's next step (#1108). */
	nextStep?: NextStep;
}) {
	const card = {
		...fixtureCard(tier, anchor),
		escalationDerived: escalation,
	};
	const answers = answersOf(card);
	const [picked, setPicked] = useState<Answer | null>(initial);
	const [chosen, setChosen] = useState<CheckInAnswer | null>(
		answers.find((a) => a.response === initial) ?? null
	);
	const [note, setNote] = useState("");
	const [share, setShare] = useState(false);
	const [open, setOpen] = useState(moving);
	const offer = moveOf(card, new Date(card.createdAt));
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
							closeMove: () => setOpen(false),
							done: noop,
							go: noop,
							leaving: noop,
							letItOut: noop,
							move: () => setOpen(false),
							openMove: () => setOpen(true),
							openTool: noop,
							pick: (a) => {
								setPicked((p) => p ?? a.response);
								setChosen((c) => c ?? a);
							},
							resources: noop,
							setNote,
							setShare,
							talk: noop,
							vent: noop,
						},
						state: {
							answers,
							card,
							careful,
							chosen,
							loading: false,
							move: offer ? { ...offer, open, saving: false } : null,
							nextStep,
							nod: NOD,
							note,
							picked,
							question: questionOf(card),
							reduced: false,
							saving: false,
							share: careful ? false : share,
							stepLoading: false,
						},
					}}
				>
					<CheckInScreen />
				</CheckInProvider>
			</View>
		</View>
	);
}
