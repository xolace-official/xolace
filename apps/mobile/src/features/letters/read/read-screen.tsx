import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { announce } from "@/lib/announce";
import { useHeaderOptions } from "@/lib/header-options";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { readerGoneLine } from "../letters-model";
import { leaveReader } from "../letters-routes";
import { useReaderScreen } from "./read-data";
import { Reader } from "./reader";

export function ReadScreen({ fromPush = false }: { fromPush?: boolean }) {
	const { state } = useReaderScreen();
	const header = useHeaderOptions("small");
	const reduced = useEffectiveReducedMotion();
	const live = state.letter;
	const [kept, setKept] = useState(live ?? null);
	if (live && live !== kept) {
		setKept(live);
	}
	const letter = live ?? kept;
	const gone = live === null;
	const hadIt = kept !== null;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader the letter has gone and leaves the reader (navigation).
	useEffect(() => {
		if (gone) {
			announce(readerGoneLine(hadIt));
			leaveReader(fromPush);
		}
	}, [gone, hadIt, fromPush]);
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ ...header, title: "" }} />
			{letter ? (
				<Reader key={letter.id} letter={letter} reduced={reduced} />
			) : null}
		</View>
	);
}
