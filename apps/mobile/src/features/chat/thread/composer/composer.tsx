import { hasVisibleText } from "@xolace/backend/shared";
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { View } from "react-native";
import { useThreadScreen } from "../thread-data";
import { type BlockedMessage, blockedEdit } from "./blocked-edit";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { Fade } from "./fade";

export interface ComposerHandle {
	/** Puts a blocked message back in the field; the next one sent takes its place. */
	edit: (blocked: BlockedMessage) => void;
}

/**
 * The draft stays in the field, so typing re-renders nothing here but the moment Send turns on or
 * off, and a send asks the field for its text. The field is emptied as the message leaves, not
 * once it has arrived: one the server refuses stays in the timeline, and only a blocked one comes
 * back, when its Edit is tapped.
 */
export function Composer({
	onHeight,
	ref,
	rest,
}: {
	onHeight: (height: number) => void;
	ref: Ref<ComposerHandle>;
	/** The space under the row while the keyboard is down. */
	rest: number;
}) {
	// Not `actions`, which is new with each message: `onChange` would be too, and the glass field
	// can miss a key while its listener is put back.
	const {
		actions: { send: sendText, typed },
	} = useThreadScreen();
	const field = useRef<FieldHandle | null>(null);
	const [canSend, setCanSend] = useState(false);

	const [edit] = useState(blockedEdit);

	useImperativeHandle(ref, () => ({
		edit: (blocked) => {
			if (edit.start(blocked.itemId)) {
				field.current?.putBack(blocked);
			}
			field.current?.focus();
		},
	}));

	const send = async () => {
		// Now, not after the wait: Edit can be tapped on another during it.
		const replaces = edit.taken();
		const text = ((await field.current?.takeOut()) ?? "").trim();
		if (hasVisibleText(text)) {
			await sendText(text, replaces);
		}
	};

	const change = (text: string) => {
		if (text === "") {
			edit.emptied();
		}
		const visible = hasVisibleText(text);
		setCanSend(visible);
		if (visible) {
			typed();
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
				onChange={change}
				onSend={send}
			/>
		</View>
	);
}
