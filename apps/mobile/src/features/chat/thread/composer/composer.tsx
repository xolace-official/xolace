import { useRef, useState } from "react";
import { View } from "react-native";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { useThreadScreen } from "../thread-data";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { draftAfterFailure, leftInField } from "./draft";

const FADE = { above: 24, below: 60, locations: [0, 0.45, 1] as const };

const NOTHING_SENT = { at: 0, seen: "", sent: "" };

/**
 * The draft lives in a ref, which is never behind the field, so a fast send goes out whole and
 * typing re-renders nothing here but the moment Send turns on or off. The field is emptied as
 * the message leaves, not once it has arrived.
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
	const last = useRef(NOTHING_SENT);
	const [canSend, setCanSend] = useState(false);

	const keep = (text: string) => {
		draft.current = text;
		setCanSend(text.trim() !== "");
	};
	const fill = (text: string) => {
		field.current?.setText(text);
		keep(text);
	};
	const change = (text: string) => {
		const { at, seen, sent } = last.current;
		const left = leftInField({ seen, sent, since: Date.now() - at }, text);
		if (left === text) {
			// The field holds something else now, so the clear has taken.
			last.current = NOTHING_SENT;
			keep(text);
		} else {
			last.current = { at, seen: text, sent };
			fill(left);
		}
	};
	const send = async () => {
		const typed = draft.current;
		const text = typed.trim();
		if (text === "") {
			return;
		}
		last.current = { at: Date.now(), seen: typed, sent: typed };
		fill("");
		if (await actions.send(text)) {
			tap();
		} else {
			// What goes back is the sent text, so the next key press must not trim it.
			last.current = NOTHING_SENT;
			fill(draftAfterFailure(text, draft.current));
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
				onChange={change}
				onSend={send}
			/>
		</View>
	);
}
