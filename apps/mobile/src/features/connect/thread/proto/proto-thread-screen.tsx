// PROTOTYPE (throwaway, wayfinder "Thread screen feel", #1271). Never merge to dev.
// Three thread feels on fake data, one route: xolace://proto-thread?variant=imessage|signal|calm
// Shared plumbing is the decided stack (Legend List + keyboard-controller, a floating glass
// header and glass composer from expo-glass-effect); the variants disagree on bubbles, header
// identity, long-press menu, time display and motion.

import { useKeyboardChatComposerInset } from "@legendapp/list/keyboard";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import type { ViewInstance } from "react-native";
import {
	KeyboardGestureArea,
	KeyboardStickyView,
} from "react-native-keyboard-controller";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { Composer } from "./parts/composer";
import { MessageMenu } from "./parts/message-menu";
import { ReportSheet } from "./parts/report-sheet";
import { EndedMoment, RatePill, RateSheet } from "./parts/seeker-rate";
import { Switcher } from "./parts/switcher";
import { headerHeight, ThreadHeader } from "./parts/thread-header";
import { ThreadList } from "./parts/thread-list";
import {
	type FieldHandle,
	type Frame,
	type Pointer,
	ProtoProvider,
} from "./proto-context";
import type { Take } from "./proto-fixtures";
import { buildRows, type ProtoMessage } from "./proto-model";
import { type Seat, useProtoThread, type Variant } from "./use-proto-thread";
import { VARIANTS } from "./variants/variants";

const HIGHLIGHT_MS = 1400;

/**
 * #1290: `&seeker=a|b|c&stage=first|rating` opens the thread from the seeker's side, in one
 * of the seeker's-side takes. A new seat is a fresh thread, so it remounts.
 */
export function ProtoThreadScreen() {
	const params = useLocalSearchParams<{ seeker?: string; stage?: string }>();
	const take = params.seeker as Take | undefined;
	const seat: Seat | null =
		take === "a" || take === "b" || take === "c"
			? { stage: params.stage === "rating" ? "rating" : "first", take }
			: null;
	return (
		<Thread key={seat ? `${seat.take}-${seat.stage}` : "plain"} seat={seat} />
	);
}

function Thread({ seat }: { seat: Seat | null }) {
	const params = useLocalSearchParams<{ variant?: Variant }>();
	const variant: Variant = VARIANTS.some((v) => v.key === params.variant)
		? (params.variant as Variant)
		: "imessage";
	const raw = useProtoThread(seat);
	const reveal = useSharedValue(0);
	const [menu, setMenu] = useState<{
		message: ProtoMessage;
		frame: Frame;
	} | null>(null);
	const [highlight, setHighlight] = useState<string | null>(null);
	const [mountedAt] = useState(Date.now);
	const reduced = useEffectiveReducedMotion();
	const insets = useSafeAreaInsets();
	const header = headerHeight(variant, insets.top);
	// biome-ignore lint/suspicious/noExplicitAny: prototype; Legend List's ref type is internal.
	const listRef = useRef<any>(null);
	const composerRef = useRef<ViewInstance>(null);
	const field = useRef<FieldHandle | null>(null);
	const pointer = useRef<Pointer | null>(null);
	const { contentInsetEndAdjustment, onComposerLayout } =
		useKeyboardChatComposerInset(listRef, composerRef, 64);
	const rows = buildRows(raw.state.items, Date.now());

	const toEnd = () => listRef.current?.scrollToEnd({ animated: true });
	// Your own send always takes you to it; an arrival ticks once.
	const thread = {
		...raw,
		actions: {
			...raw.actions,
			cancelEdit: () => {
				raw.actions.cancelEdit();
				field.current?.setText("");
			},
			editBlocked: (m: ProtoMessage) => {
				raw.actions.editBlocked(m);
				field.current?.setText(m.text);
				field.current?.focus();
			},
			receive: () => {
				raw.actions.receive();
				setTimeout(tap, 1450);
			},
			send: (text: string) => {
				raw.actions.send(text);
				field.current?.setText("");
				setTimeout(toEnd, 60);
			},
			// The SwiftUI field owns its text, so a fill from a menu is pushed into it here.
			startEdit: (m: ProtoMessage) => {
				raw.actions.startEdit(m);
				field.current?.setText(m.text);
				field.current?.focus();
			},
		},
	};
	const jumpTo = (id: string) => {
		const index = rows.findIndex((r) => r.id === id);
		if (index < 0) {
			return;
		}
		listRef.current?.scrollToIndex({
			animated: !reduced,
			index,
			viewPosition: 0.4,
		});
		setHighlight(id);
		setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
	};
	const step = (d: number) => {
		const i = VARIANTS.findIndex((v) => v.key === variant);
		const next = VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length];
		setMenu(null);
		router.setParams({ variant: next.key });
	};

	return (
		<ProtoProvider
			value={{
				field,
				highlight,
				jumpTo,
				mountedAt,
				openMenu: (message, frame) => setMenu({ frame, message }),
				pointer,
				reduced,
				reveal,
				thread,
				variant,
			}}
		>
			<ThreadHeader />
			<KeyboardGestureArea
				interpolator="ios"
				style={{ flex: 1 }}
				textInputNativeID="proto-composer"
			>
				<ThreadList
					inset={contentInsetEndAdjustment}
					listRef={listRef}
					onEnd={toEnd}
					rows={rows}
					top={header}
				/>
				<KeyboardStickyView
					offset={{ closed: 0, opened: insets.bottom - 8 }}
					style={{ bottom: 0, left: 0, position: "absolute", right: 0 }}
				>
					<Composer
						bottom={insets.bottom + 4}
						onLayout={onComposerLayout}
						ref={composerRef}
					/>
				</KeyboardStickyView>
			</KeyboardGestureArea>
			<RatePill />
			<EndedMoment />
			<Switcher onVariant={step} top={header + 6} />
			<RateSheet />
			{menu ? (
				<MessageMenu onClose={() => setMenu(null)} target={menu} />
			) : null}
			{raw.state.reporting ? (
				<ReportSheet
					m={raw.state.reporting}
					onClose={() => raw.actions.setReporting(null)}
				/>
			) : null}
		</ProtoProvider>
	);
}
