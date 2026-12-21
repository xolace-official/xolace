import { useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useState } from "react";
import { View } from "react-native";
import { ConnectData } from "@/features/connect/connect-data";
import { ConnectScreen } from "@/features/connect/connect-screen";
import { ConnectLettersCard } from "@/features/letters/connect/connect-card";

// PROTOTYPE (#1275): xolace://connect?variant=imessage|signal|today draws the Connect
// prototype on fake data. Required only under __DEV__, so release bundles drop it.
const Proto = __DEV__
	? (require("@/features/connect/proto/proto-connect-screen") as typeof import("@/features/connect/proto/proto-connect-screen"))
	: null;

/** NativeTabs mounts every tab eagerly (no lazy option), so this is held until first focused;
 * then it stays mounted. Letters' card is composed in here: features meet in routes. */
export default function ConnectRoute() {
	const isFocused = useIsFocused();
	const { specialty, view, t, stepId, variant } = useLocalSearchParams<{
		variant?: string;
		specialty?: string;
		view?: string;
		t?: string;
		stepId?: string;
	}>();
	const [everFocused, setEverFocused] = useState(isFocused);
	if (isFocused && !everFocused) {
		setEverFocused(true);
	}

	if (!everFocused) {
		return <View className="flex-1 bg-background" />;
	}
	const proto = Proto?.asVariant(variant) ?? null;
	if (Proto && proto) {
		return (
			<Proto.ProtoConnect letters={<ConnectLettersCard />} variant={proto} />
		);
	}
	return (
		<ConnectData route={{ navToken: t, specialty, stepId, view }}>
			<ConnectScreen letters={<ConnectLettersCard />} />
		</ConnectData>
	);
}
