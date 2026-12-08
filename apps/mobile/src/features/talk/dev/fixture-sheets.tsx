import type { TalkPace } from "@xolace/backend/convex/lib/voices";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import type { PackForSale } from "@/features/purchases/credit-packs";
import {
	IDLE,
	type PackPurchase,
} from "@/features/purchases/pack-purchase-model";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { Directness } from "@/lib/talk/use-talk-style";
import { KeptSheet } from "../sheets/kept-sheet";
import type { MoreFor } from "../sheets/more-talk-time-model";
import { MoreTalkTimeSheet } from "../sheets/more-talk-time-sheet";
import { TalkStyleSheet } from "../sheets/talk-style-sheet";
import { type TalkSheets, TalkSheetsProvider } from "../talk-sheets-data";
import { CREDITS, FIXTURE_NAME, PACKS } from "./fixtures";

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
	{
		for: sheetFor = "talk",
		plus = "free",
		packs = [],
		purchase = IDLE,
	}: {
		for?: MoreFor;
		plus?: PlusStatus;
		packs?: readonly PackForSale[];
		purchase?: PackPurchase;
	} = {}
): TalkSheets {
	const [pace, setPace] = useState<TalkPace>("normal");
	const [directness, setDirectness] = useState<Directness>("balanced");
	return {
		actions: {
			buyPack: () => Promise.resolve(),
			giveGift: () => undefined,
			openPlus: () => undefined,
			setDirectness,
			setPace,
		},
		state: {
			credits,
			directness,
			for: sheetFor,
			name: FIXTURE_NAME,
			pace,
			packs,
			plus,
			purchase,
		},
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

export function FixtureMoreTalkTime(sheet: {
	for?: MoreFor;
	plus: PlusStatus;
	packs?: readonly PackForSale[];
	purchase?: PackPurchase;
}) {
	return (
		<TalkSheetsProvider value={useFixtureSheets(CREDITS.low, sheet)}>
			<AsSheet>
				<MoreTalkTimeSheet />
			</AsSheet>
		</TalkSheetsProvider>
	);
}

/** A free user partway through buying the 20-minute pack (#968). */
export function FixturePackPurchase({
	step,
}: {
	step: Exclude<PackPurchase["step"], "idle">;
}) {
	const packId = PACKS[1].id;
	const target = CREDITS.low + PACKS[1].credits;
	const purchase: PackPurchase =
		step === "processing" || step === "on-its-way"
			? { packId, step, target }
			: { packId, step };
	return <FixtureMoreTalkTime packs={PACKS} plus="free" purchase={purchase} />;
}
