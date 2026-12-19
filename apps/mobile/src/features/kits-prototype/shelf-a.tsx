// PROTOTYPE (#1192) A: the shelf lives in Explore, ordered by the Xolace team. Throwaway.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { Chip } from "./parts";
import { SHELF_NEEDS, type ShelfKit } from "./shelf-fixtures";
import { KitCard, KitRowWide, openShelf, useVisibleKits } from "./shelf-parts";

const byCurated = (a: ShelfKit, b: ShelfKit) =>
	(a.curated ?? 99) - (b.curated ?? 99);

function Rail({
	title,
	why,
	kits,
}: {
	title: string;
	why?: string;
	kits: ShelfKit[];
}) {
	if (kits.length === 0) {
		return null;
	}
	return (
		<View className="gap-3">
			<View className="px-4">
				<AppText variant="headline">{title}</AppText>
				{why ? (
					<AppText color="muted" variant="detail">
						{why}
					</AppText>
				) : null}
			</View>
			<ScrollView
				contentContainerClassName="gap-3 px-4"
				horizontal
				showsHorizontalScrollIndicator={false}
			>
				{kits.map((k) => (
					<KitCard key={k.id} kit={k} width={136} />
				))}
			</ScrollView>
		</View>
	);
}

/** On Explore home, under the doors. */
export function ExploreKitsSectionA() {
	const kits = useVisibleKits();
	return (
		<View className="gap-3 pt-7">
			<PressScale
				className="flex-row items-end justify-between px-4"
				onPress={openShelf}
			>
				<View>
					<AppText variant="headline">Kits for exam season</AppText>
					<AppText color="muted" variant="detail">
						What helps, from people who've been there
					</AppText>
				</View>
				<AppText color="accent" variant="callout">
					See all
				</AppText>
			</PressScale>
			<ScrollView
				contentContainerClassName="gap-3 px-4"
				horizontal
				showsHorizontalScrollIndicator={false}
			>
				{kits
					.filter((k) => k.needs.includes("Exams"))
					.sort(byCurated)
					.map((k) => (
						<KitCard key={k.id} kit={k} width={128} />
					))}
			</ScrollView>
		</View>
	);
}

export function ShelfA() {
	const kits = useVisibleKits();
	const [need, setNeed] = useState<string | null>(null);
	return (
		<View className="gap-6 pt-2">
			<ScrollView
				contentContainerClassName="gap-2 px-4"
				horizontal
				showsHorizontalScrollIndicator={false}
			>
				<Chip label="All" on={need === null} onPress={() => setNeed(null)} />
				{SHELF_NEEDS.map((n) => (
					<Chip
						key={n.need}
						label={n.need}
						on={need === n.need}
						onPress={() => setNeed(n.need)}
					/>
				))}
			</ScrollView>
			{need ? (
				<View className="px-4">
					{kits
						.filter((k) => k.needs.includes(need))
						.sort(byCurated)
						.map((k) => (
							<KitRowWide key={k.id} kit={k} />
						))}
				</View>
			) : (
				<>
					<Rail
						kits={kits.filter((k) => k.needs.includes("Exams")).sort(byCurated)}
						title="Exam season"
						why="Picked by the Xolace team"
					/>
					<Rail
						kits={kits.filter((k) => k.maker.kind === "user")}
						title="From students"
						why="Made by people on campus, read by Xolace first"
					/>
					<Rail
						kits={kits.filter(
							(k) => k.maker.kind === "xolacer" || k.maker.kind === "partner"
						)}
						title="From Xolacers and partners"
					/>
					<Rail kits={kits.filter((k) => k.isNew)} title="New on the shelf" />
				</>
			)}
		</View>
	);
}
