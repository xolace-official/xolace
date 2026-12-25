import { hasVisibleText } from "@xolace/backend/shared";
import { useRef, useState } from "react";
import { View } from "react-native";
import { tap } from "@/lib/haptics";
import { useThreadScreen } from "../thread-data";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { Fade } from "./fade";

/**
 * The draft stays in the field, so typing re-renders nothing here but the moment Send turns on or
 * off, and a send asks the field for its text. The field is emptied as the message leaves, not
 * once it has arrived: one the server refuses stays in the timeline, and never comes back here.
 */
export function Composer({
	onHeight,
	rest,
}: {
	onHeight: (height: number) => void;
	/** The space under the row while the keyboard is down. */
	rest: number;
}) {
	const { actions } = useThreadScreen();
	const field = useRef<FieldHandle | null>(null);
	const [canSend, setCanSend] = useState(false);

	const send = async () => {
		const text = ((await field.current?.takeOut()) ?? "").trim();
		if (!hasVisibleText(text)) {
			return;
		}
		if (await actions.send(text)) {
			tap();
		}
	};

	return (
		<View
			className="px-3 pt-3"
			onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
			style={{ paddingBottom: rest }}
		>
			<Fade />
			<ComposerRow
				canSend={canSend}
				field={field}
				onChange={(text) => setCanSend(hasVisibleText(text))}
				onSend={send}
			/>
		</View>
	);
}
