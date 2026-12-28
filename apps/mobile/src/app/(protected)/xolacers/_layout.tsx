import { Stack } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { useHeaderOptions } from "@/lib/header-options";
import { ReturnTo } from "@/lib/return-to";

/** Finding a Xolacer and asking them: one sheet, with a stack of its own. */
export default function XolacersLayout() {
	const options = useHeaderOptions("small");
	return CHAT_V1_MOUNTED ? (
		<Stack screenOptions={options} />
	) : (
		<ReturnTo href="/connect" />
	);
}
