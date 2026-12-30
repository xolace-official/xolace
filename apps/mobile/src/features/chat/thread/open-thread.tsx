import { useRef } from "react";
import {
	KeyboardGestureArea,
	KeyboardStickyView,
} from "react-native-keyboard-controller";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClaimOfflineMessage } from "@/lib/connection/use-offline-claim";
import { KEYBOARD_GAP, restFor } from "@/lib/keyboard/keyboard-lift-math";
import type { ThreadState } from "../chat-model";
import { ClosedNote } from "./composer/closed-note";
import { Composer, type ComposerHandle } from "./composer/composer";
import { useClosed } from "./composer/use-closed";
import { headerHeight } from "./header/thread-header";
import { MessageMenu } from "./menu/message-menu";
import type { Action } from "./menu/offers";
import type { MessageMenuState } from "./menu/use-message-menu";
import { NewMessages } from "./new-messages";
import { useThreadScreen } from "./thread-data";
import { editOf, type MessageRow } from "./timeline/rows";
import { Timeline } from "./timeline/timeline";
import { useEdgeBack } from "./use-edge-back";

const ROW = 56;
const HEADER_GAP = 8;

/**
 * The timeline and the composer over it. Both follow the keyboard on the UI thread: setting
 * React state as the field is focused or the keyboard shows can make iOS skip its animation.
 */
export function OpenThread({
	messageMenu: { close, hold, menu },
	thread,
}: {
	messageMenu: MessageMenuState;
	thread: Extract<ThreadState, { phase: "ready" }>;
}) {
	// The header says it, under the name.
	useClaimOfflineMessage();
	const insets = useSafeAreaInsets();
	const rest = restFor(insets.bottom);
	const givenBack = rest - KEYBOARD_GAP;
	const composer = useRef<ComposerHandle | null>(null);
	const covered = ROW + rest;
	const grown = useSharedValue(0);
	const canSend = thread.closed === undefined;
	const closed = useClosed(thread.closed);
	useEdgeBack(canSend);
	const {
		actions: { copy, deleteMessage, reportMessage },
	} = useThreadScreen();
	const onAct = (action: Action, row: MessageRow) => {
		const { itemId, text } = row;
		const edit = editOf(row);
		if (action === "copy") {
			copy(text);
		} else if (!itemId) {
			// Only this phone has it, so there is nothing to ask of the server.
		} else if (action === "delete") {
			deleteMessage(itemId, true);
		} else if (action === "edit") {
			if (edit) {
				composer.current?.edit(edit);
			}
		} else if (action === "report") {
			reportMessage(itemId);
		} else {
			composer.current?.reply(itemId);
		}
	};
	const onHeight = (height: number) => grown.set(Math.max(0, height - covered));
	return (
		<>
			<KeyboardGestureArea
				// What `accessibilityViewIsModal` on the menu does on iOS. The header does the same.
				importantForAccessibility={menu ? "no-hide-descendants" : "auto"}
				interpolator="ios"
				style={{ flex: 1 }}
			>
				<Timeline
					bottom={covered}
					canReact={thread.canReact}
					composerGrowth={grown}
					hold={hold}
					keyboardOffset={givenBack}
					onAct={onAct}
					onEdit={
						canSend ? (message) => composer.current?.edit(message) : undefined
					}
					onReply={
						canSend ? (itemId) => composer.current?.reply(itemId) : undefined
					}
					otherName={thread.otherName}
					rows={thread.rows}
					top={headerHeight(insets.top) + HEADER_GAP}
				/>
				<KeyboardStickyView
					offset={{ closed: 0, opened: givenBack }}
					// It fills the screen for the emoji grid: Android scrolls nothing outside its parent.
					pointerEvents="box-none"
					style={{
						bottom: 0,
						justifyContent: "flex-end",
						left: 0,
						position: "absolute",
						right: 0,
						top: 0,
					}}
				>
					<NewMessages />
					{closed === undefined ? (
						<Composer onHeight={onHeight} ref={composer} rest={rest} />
					) : (
						<ClosedNote closed={closed} onHeight={onHeight} rest={rest} />
					)}
				</KeyboardStickyView>
			</KeyboardGestureArea>
			{menu ? (
				<MessageMenu
					key={menu.id}
					menu={menu}
					onAct={onAct}
					onClose={close}
					pointer={hold.pointer}
				/>
			) : null}
		</>
	);
}
