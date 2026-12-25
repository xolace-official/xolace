import { useRef, useState } from "react";
import { View } from "react-native";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { useThreadScreen } from "../thread-data";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { draftAfterFailure } from "./draft";

const FADE = { above: 24, below: 60, locations: [0, 0.45, 1] as const };

/**
 * The draft lives in a ref, so typing re-renders nothing here but the moment Send turns on or
 * off. It can lag the field, so a send asks the field for its text. The field is emptied as the
 * message leaves, not once it has arrived.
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
	const page = useTokenColor("background");
	const field = useRef<FieldHandle | null>(null);
	const draft = useRef("");
	const [canSend, setCanSend] = useState(false);

	const keep = (text: string) => {
		draft.current = text;
		setCanSend(text.trim() !== "");
	};
	const send = async () => {
		const text = ((await field.current?.takeOut()) ?? "").trim();
		if (text === "") {
			return;
		}
		if (await actions.send(text)) {
			tap();
		} else {
			const back = draftAfterFailure(text, draft.current);
			field.current?.setText(back);
			keep(back);
		}
	};

	return (
		<View
			className="px-3 pt-3"
			onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
			style={{ paddingBottom: rest }}
		>
			<LinearGradient
				className="absolute right-0 left-0"
				colors={[clearOf(page), clearOf(page, 0.8), page]}
				locations={FADE.locations}
				pointerEvents="none"
				style={{ bottom: -FADE.below, top: -FADE.above }}
			/>
			<ComposerRow
				canSend={canSend}
				field={field}
				onChange={keep}
				onSend={send}
			/>
		</View>
	);
}
