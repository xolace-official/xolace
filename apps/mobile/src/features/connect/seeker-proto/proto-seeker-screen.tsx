// PROTOTYPE (throwaway, wayfinder "Asking for a Xolacer and rating a chat, the seeker's
// side", #1290). Never merge to dev. The seeker's side on fake data, three takes:
//   xolace://proto-seeker?take=a|b|c|d
// A: the profile is home (a page per Xolacer; the button says everything).
// B: the chat is home (the request lives in the chat's own screen, a bar where the composer
//    will be).
// C: never leave Connect (one roster sheet, refusals up front, a pinned waiting strip).
// D: the mix: C's sheet, A's page for a Xolacer inside it, C's swipe primer (take-d.tsx).
// An accepted chat opens the thread prototype on the seeker's seat in the same take:
//   xolace://proto-thread?variant=blend&seeker=a|b|c&stage=first|rating
// which carries the safety_tips card and the rating prompt.
import { router, Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { Switcher, TAKES } from "./parts/switcher";
import { TakeA } from "./take-a";
import { TakeB } from "./take-b";
import { TakeC } from "./take-c";
import { TakeD } from "./take-d";
import type { Take } from "./use-seeker-proto";

export function ProtoSeekerScreen() {
	const params = useLocalSearchParams<{ take?: string }>();
	const take: Take = TAKES.some((t) => t.key === params.take)
		? (params.take as Take)
		: "a";
	const step = (d: number) => {
		const i = TAKES.findIndex((t) => t.key === take);
		router.setParams({
			take: TAKES[(i + d + TAKES.length) % TAKES.length].key,
		});
	};
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ headerShown: false }} />
			{take === "a" ? <TakeA /> : null}
			{take === "b" ? <TakeB /> : null}
			{take === "c" ? <TakeC /> : null}
			{take === "d" ? <TakeD /> : null}
			<Switcher onStep={step} take={take} />
		</View>
	);
}
