// PROTOTYPE (#1191): the "what goes in it" step, shared by B and D. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import type { MakePath } from "./fixtures";
import { pickItemToAdd } from "./parts";
import { PickRow } from "./pick-row";
import type { Picks } from "./use-picks";

export function StepPick({
	from,
	picks,
	prepicked,
	showFlags,
}: {
	from: MakePath;
	picks: Picks;
	prepicked?: boolean;
	showFlags?: boolean;
}) {
	const n = picks.items.length;
	const row = (i: Picks["mine"][number]) => (
		<PickRow
			item={i}
			key={i.key}
			onChange={picks.update}
			onToggle={() => picks.toggle(i)}
			picked={picks.isPicked(i)}
			showFlag={showFlags && picks.isPicked(i)}
		/>
	);
	return (
		<>
			<AppText variant="title">What goes in it?</AppText>
			<AppText color="muted" variant="callout">
				{prepicked
					? `Xolace picked ${n} that fit. Tap one to see or change it.`
					: "Tap one to see or change it. The circle puts it in."}
			</AppText>
			<View className="flex-row items-center gap-2">
				<View className="h-1.5 flex-1 flex-row gap-1">
					{Array.from({ length: 8 }, (_, i) => `slot-${i}`).map((k, i) => (
						<View
							className={
								i < n
									? "flex-1 rounded-full bg-accent"
									: "flex-1 rounded-full bg-surface-secondary"
							}
							key={k}
						/>
					))}
				</View>
				<AppText color={n < 3 ? "emberInk" : "muted"} variant="footnote">
					{n < 3 ? `${3 - n} more to go` : `${n} of 8`}
				</AppText>
			</View>
			<AppText className="pt-2" variant="overline">
				{from === "remix" ? "FROM THE KIT" : "THINGS THAT HELP YOU"}
			</AppText>
			<View className="-mx-3">{picks.mine.map(row)}</View>
			<AppText className="pt-2" variant="overline">
				FROM XOLACE
			</AppText>
			<View className="-mx-3">{picks.xolace.map(row)}</View>
			<PressScale className="py-2" onPress={() => pickItemToAdd(picks.add)}>
				<AppText color="accent" variant="callout" weight="semibold">
					+ Your own step, or make a piece…
				</AppText>
			</PressScale>
		</>
	);
}
