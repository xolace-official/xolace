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
import { headerHeight } from "./header/thread-header";
import { NewMessages } from "./new-messages";
import { useThreadScreen } from "./thread-data";
import { Timeline } from "./timeline/timeline";

const ROW = 56;
const HEADER_GAP = 8;

/**
 * The timeline and the composer over it. Both follow the keyboard on the UI thread: setting
 * React state as the field is focused or the keyboard shows can make iOS skip its animation.
 */
export function OpenThread({
	thread,
}: {
	thread: Extract<ThreadState, { phase: "ready" }>;
}) {
	const { actions, state } = useThreadScreen();
	// The header says it, under the name.
	useClaimOfflineMessage();
	const insets = useSafeAreaInsets();
	const rest = restFor(insets.bottom);
	const givenBack = rest - KEYBOARD_GAP;
	const composer = useRef<ComposerHandle | null>(null);
	const covered = ROW + rest;
	const grown = useSharedValue(0);
	const onHeight = (height: number) => grown.set(Math.max(0, height - covered));
	return (
		<KeyboardGestureArea interpolator="ios" style={{ flex: 1 }}>
			<Timeline
				bottom={covered}
				composerGrowth={grown}
				cutShort={state.cutShort}
				keyboardOffset={givenBack}
				list={state.list}
				listRef={actions.setList}
				onEdit={
					thread.closed === undefined
						? (blocked) => composer.current?.edit(blocked)
						: undefined
				}
				onOlder={actions.loadOlder}
				otherName={thread.name}
				rows={thread.rows}
				top={headerHeight(insets.top) + HEADER_GAP}
			/>
			<KeyboardStickyView
				offset={{ closed: 0, opened: givenBack }}
				style={{ bottom: 0, left: 0, position: "absolute", right: 0 }}
			>
				<NewMessages />
				{thread.closed === undefined ? (
					<Composer onHeight={onHeight} ref={composer} rest={rest} />
				) : (
					<ClosedNote onHeight={onHeight} rest={rest} text={thread.closed} />
				)}
			</KeyboardStickyView>
		</KeyboardGestureArea>
	);
}
