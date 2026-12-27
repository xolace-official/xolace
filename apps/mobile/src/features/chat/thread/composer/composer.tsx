import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import type { TimelineItem } from "../../item-text";
import type { Editable } from "../../outbox/drafts";
import { useThreadScreen } from "../thread-data";
import { ComposerRow } from "./composer-row";
import type { FieldHandle } from "./composer-row-props";
import { EditingBar } from "./editing-bar";
import { EmojiPopover } from "./emoji-popover";
import { Fade } from "./fade";
import { ReplyingBar } from "./replying-bar";
import { useComposer } from "./use-composer";

export interface ComposerHandle {
	/** Puts a message in the field. What is sent next changes it, or takes a blocked one's place. */
	edit: (message: Editable) => void;
	/** Makes the next message a reply to this one. */
	reply: (itemId: TimelineItem["itemId"]) => void;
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
	const {
		cancelEdit,
		cancelReply,
		canSend,
		change,
		edit,
		editing,
		reply,
		replyingTo,
		send,
		starts,
	} = useComposer(useThreadScreen(), field);
	const [picking, setPicking] = useState(false);
	const tall = useSharedValue(0);
	useImperativeHandle(ref, () => ({ edit, reply }));
	return (
		<>
			{picking ? (
				<EmojiPopover
					above={tall}
					onClose={() => setPicking(false)}
					onPick={(emoji) => field.current?.insert(emoji)}
				/>
			) : null}
			<View
				className="px-3 pt-3"
				onLayout={({ nativeEvent: { layout } }) => {
					tall.set(layout.height);
					onHeight(layout.height);
				}}
				style={{ paddingBottom: rest }}
			>
				<Fade underText={editing || replyingTo !== undefined} />
				{editing ? <EditingBar onCancel={cancelEdit} /> : null}
				{replyingTo ? (
					<ReplyingBar onCancel={cancelReply} to={replyingTo} />
				) : null}
				<ComposerRow
					canSend={canSend}
					field={field}
					onChange={change}
					onEmoji={() => setPicking((was) => !was)}
					onSend={send}
					starts={starts}
				/>
			</View>
		</>
	);
}
