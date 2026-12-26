import { type Ref, useImperativeHandle, useRef } from "react";
import { View } from "react-native";
import type { BlockedMessage } from "../../outbox/drafts";
import { useThreadScreen } from "../thread-data";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { EditingBar } from "./editing-bar";
import { Fade } from "./fade";
import { useComposer } from "./use-composer";

export interface ComposerHandle {
	/** Puts a blocked message in the field; the next one sent takes its place. */
	edit: (blocked: BlockedMessage) => void;
}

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
	const field = useRef<FieldHandle | null>(null);
	const { cancelEdit, canSend, change, edit, editing, send, starts } =
		useComposer(useThreadScreen(), field);
	useImperativeHandle(ref, () => ({ edit }));
	return (
		<View
			className="px-3 pt-3"
			onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
			style={{ paddingBottom: rest }}
		>
			<Fade />
			{editing ? <EditingBar onCancel={cancelEdit} /> : null}
			<ComposerRow
				canSend={canSend}
				field={field}
				onChange={change}
				onSend={send}
				starts={starts}
			/>
		</View>
	);
}
