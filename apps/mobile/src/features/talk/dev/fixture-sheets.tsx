import type { TalkPace } from "@xolace/backend/convex/lib/voices";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { Directness } from "@/lib/talk/use-talk-style";
import { KeptSheet } from "../sheets/kept-sheet";
import { MoreTalkTimeSheet } from "../sheets/more-talk-time-sheet";
import { TalkStyleSheet } from "../sheets/talk-style-sheet";
import { type TalkSheets, TalkSheetsProvider } from "../talk-sheets-data";
import { CREDITS, FIXTURE_NAME } from "./fixtures";

const SHEET_RADIUS = 40;

function AsSheet({ children }: { children: ReactNode }) {
	return (
		<View className="flex-1 justify-end bg-black/40">
			<View
				className="bg-surface"
				style={{
					borderCurve: "continuous",
					borderTopLeftRadius: SHEET_RADIUS,
					borderTopRightRadius: SHEET_RADIUS,
				}}
			>
				{children}
			</View>
		</View>
	);
}

function useFixtureSheets(
	credits: number,
	plus: PlusStatus = "free"
): TalkSheets {
	const [pace, setPace] = useState<TalkPace>("normal");
	const [directness, setDirectness] = useState<Directness>("balanced");
	return {
		actions: { openPlus: () => undefined, setDirectness, setPace },
		state: { credits, directness, name: FIXTURE_NAME, pace, plus },
	};
}

export function FixtureStyleSheet() {
	return (
		<TalkSheetsProvider value={useFixtureSheets(CREDITS.full)}>
			<AsSheet>
				<TalkStyleSheet />
			</AsSheet>
		</TalkSheetsProvider>
	);
}

export function FixtureKeptSheet({
	credits = CREDITS.full,
}: {
	credits?: number;
}) {
	return (
		<TalkSheetsProvider value={useFixtureSheets(credits)}>
			<AsSheet>
				<KeptSheet />
			</AsSheet>
		</TalkSheetsProvider>
	);
}

export function FixtureMoreTalkTime({ plus }: { plus: PlusStatus }) {
	return (
		<TalkSheetsProvider value={useFixtureSheets(CREDITS.low, plus)}>
			<AsSheet>
				<MoreTalkTimeSheet />
			</AsSheet>
		</TalkSheetsProvider>
	);
}
