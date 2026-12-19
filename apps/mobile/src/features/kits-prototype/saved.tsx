// PROTOTYPE (#1191): after saving. Sharing is offered only on a lighter day. Throwaway.
import { router } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { COPY } from "./fixtures";
import { Chip, ItemLine, KitCover } from "./parts";
import { useProto } from "./variant-store";

function ShelfConsent({ onDone }: { onDone: () => void }) {
	const [ok, setOk] = useState([false, false, false]);
	const lines = [
		"Anyone on Xolace, and anyone with the link, can see it.",
		"It may say something about your health.",
		"You let Xolace show it (and your piece, if it has one).",
	];
	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<AppText variant="headline">What will show</AppText>
			<AppText color="muted" variant="callout">
				Made by Ama · KNUST. A person at Xolace reads it first, usually within
				three days.
			</AppText>
			{lines.map((l, i) => (
				<Chip
					key={l}
					label={`${ok[i] ? "\u2713 " : ""}${l}`}
					on={ok[i]}
					onPress={() => setOk(ok.map((v, j) => (j === i ? !v : v)))}
				/>
			))}
			<CtaButton
				disabled={!ok.every(Boolean)}
				label="Send for review"
				onPress={() =>
					Alert.alert(
						"How old are you?",
						"Only adults can put a kit on the shelf.",
						[
							{ onPress: onDone, text: "18 or over" },
							{ onPress: onDone, text: "Under 18" },
						]
					)
				}
			/>
		</View>
	);
}

export function Saved() {
	const insets = useSafeAreaInsets();
	const { day, lastSaved } = useProto();
	const [shelf, setShelf] = useState(false);
	if (!lastSaved) {
		return null;
	}
	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="gap-5 px-5 pt-8"
			contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
		>
			<KitCover cover={lastSaved.cover} size={88} />
			<View className="gap-1">
				<AppText variant="title">{lastSaved.name}</AppText>
				<AppText color="muted" variant="callout">
					Saved to your kits. Its items are in your tools too, so Xolace can
					offer one when the moment comes.
				</AppText>
			</View>
			<View>
				{lastSaved.items.map((i) => (
					<ItemLine item={i} key={i.key} />
				))}
			</View>
			{day === "lighter" && !shelf ? (
				<View className="gap-3 rounded-card bg-accent-wash p-4">
					<AppText variant="headline">Someone else might need this</AppText>
					<AppText color="muted" variant="callout">
						Only if you want to. You can share it any time from your kits.
					</AppText>
					<View className="flex-row flex-wrap gap-2">
						<Chip
							label="Send a link"
							onPress={() =>
								Alert.alert(
									"Link copied",
									"A small web page with \u201cAdd to Xolace\u201d."
								)
							}
						/>
						<Chip label="Put it on the shelf" onPress={() => setShelf(true)} />
					</View>
				</View>
			) : null}
			{shelf ? <ShelfConsent onDone={() => router.back()} /> : null}
			<AppText color="subtle" variant="caption">
				{COPY.disclaimer}
			</AppText>
			<PressScale className="items-center py-2" onPress={() => router.back()}>
				<AppText color="accent" variant="body" weight="semibold">
					Done
				</AppText>
			</PressScale>
		</ScrollView>
	);
}
