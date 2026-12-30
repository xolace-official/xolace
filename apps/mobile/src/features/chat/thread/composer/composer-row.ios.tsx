import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
	TextField,
	type TextFieldRef,
	type TextFieldSelection,
	useNativeState,
} from "@expo/ui/swift-ui";
import {
	accessibilityIdentifier,
	accessibilityLabel,
	buttonStyle,
	clipShape,
	contentShape,
	disabled,
	fixedSize,
	font,
	frame,
	glassEffect,
	lineLimit,
	padding,
	shapes,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { useEffect, useImperativeHandle, useRef } from "react";
import { useSharedValue } from "react-native-reanimated";
import {
	runOnUIAsync,
	scheduleOnRN,
	scheduleOnUI,
} from "react-native-worklets";
import { ThemedHost } from "@/components/shared/themed-host";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import type { Whose } from "../../outbox/drafts";
import { type ComposerRowProps, EMOJI_ICON } from "./composer-row-props";
import {
	type Held,
	lastSend,
	leftInField,
	NOTHING_SENT,
	takenAt,
} from "./draft";
import { insertAt, unitsIn } from "./insert";
import { MeasuredAgain } from "./measured-again";
import { SolidRow } from "./solid-row";
import { fieldWith, landed, swapTo } from "./swap";

const LINES = 6;
const SIZE = 44;
/** Changes kept for a Send that is heard late. */
const REMEMBERED = 100;
/** Further than any text goes: until the field says where the cursor is, it is at the end. */
const AT_END = { end: 1_000_000, start: 1_000_000 };
const GLASS = isLiquidGlassAvailable();
const FIELD_GLASS = glassEffect({
	cornerRadius: SIZE / 2,
	glass: { interactive: true, variant: "regular" },
	shape: "roundedRectangle",
});

/**
 * When Send was pressed, read from the event React is handing out. It becomes a date because the
 * two threads' `performance.now()` differ by however long the phone has slept.
 */
const pressedAt = () => {
	const { event } = globalThis as { event?: { timeStamp?: number } };
	const now = performance.now();
	return Date.now() - (now - (event?.timeStamp ?? now));
};

/** Outside the row, because the React Compiler skips a component that assigns to a hook's value. */
const listen = <T,>(
	state: ReturnType<typeof useNativeState<T>>,
	heard: (next: T) => void
) => {
	state.onChange = heard;
	return () => {
		state.onChange = null;
	};
};

export function ComposerRow(props: ComposerRowProps) {
	return GLASS ? (
		<MeasuredAgain>
			<GlassRow {...props} />
		</MeasuredAgain>
	) : (
		<SolidRow {...props} />
	);
}

function GlassRow({
	canSend,
	field,
	onChange,
	onEmoji,
	onSend,
	starts,
}: ComposerRowProps) {
	const foreground = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	const onAccent = useTokenColor("accent-foreground");
	const faces = useThemeFaces();
	const text = useNativeState(starts.text);
	const selection = useNativeState<TextFieldSelection>(AT_END);
	// The field's change events can skip a key or arrive late, so this follows the text itself, on
	// the main thread, where a key and a send can't overlap.
	const past = useSharedValue<Held[]>([{ at: 0, text: starts.text }]);
	// SwiftUI shows a changed text a few frames later, and a key in between adds to the old one.
	const last = useSharedValue(NOTHING_SENT);
	const swap = useSharedValue(fieldWith(starts.key, starts.text));
	/** The cursor is where they, or a text set from here, put it. */
	const placed = useSharedValue(!starts.text);
	const input = useRef<TextFieldRef | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: listens to the native field's text while mounted.
	useEffect(
		() =>
			listen(text, (next) => {
				"worklet";
				const at = Date.now();
				const left = leftInField(last.get(), { madeAt: at, text: next });
				last.set(
					left === next ? NOTHING_SENT : { ...last.get(), clearedAt: at }
				);
				const { heard, swap: now } = landed(swap.get(), {
					madeAt: at,
					text: left,
				});
				swap.set(now);
				if (heard.text !== next) {
					text.set(heard.text);
				}
				past.set([...past.get().slice(-REMEMBERED), { at, text: heard.text }]);
				scheduleOnRN(onChange, heard.text, heard.key);
				if (heard.late) {
					scheduleOnRN(onChange, heard.late.text, heard.late.key);
				}
			}),
		[last, onChange, past, swap, text]
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: hears where the native field first says its cursor is.
	useEffect(() => {
		// With a draft in it, the field starts after the first letter, before anyone has touched it.
		const end = starts.text.length;
		return listen(selection, () => {
			"worklet";
			// A flag, because the listener can't be taken off from this thread: Expo doesn't hear it.
			if (placed.get()) {
				return;
			}
			placed.set(true);
			// Not `AT_END`: SwiftUI hears nothing when it is what it was before the report.
			selection.set({ end, start: end });
		});
	}, [placed, selection, starts.text]);
	const put = (shown: string, key: Whose) => {
		"worklet";
		const sent = last.get();
		swap.set(swapTo(swap.get(), { at: Date.now(), key, text: shown }));
		// Setting the text is heard at once, and none of this one is a rest of the last send.
		last.set(NOTHING_SENT);
		text.set(shown);
		// Hearing it doesn't mean that it shows: a key can still land on what was sent.
		last.set({ ...sent, shown });
		placed.set(true);
		// Not heard at all when the field held the same.
		scheduleOnRN(onChange, shown, key);
	};
	useImperativeHandle(field, () => ({
		focus: () => input.current?.focus(),
		insert: (what) => {
			scheduleOnUI(() => {
				"worklet";
				const { key, text: held } = swap.get();
				const { end, start } = selection.get();
				const chosen = {
					end: unitsIn(held, end),
					start: unitsIn(held, start),
				};
				put(insertAt(held, chosen, what).text, key);
				// SwiftUI counts whole characters, and drops its cursor for a text set from here.
				selection.set({ end: start + 1, start: start + 1 });
			});
		},
		show: (next, key, keep) => {
			scheduleOnUI(() => {
				"worklet";
				const shown = keep ? next + swap.get().text : next;
				put(shown, key);
				// The field may not say where its cursor went. Past the end counts as the end.
				selection.set({ end: shown.length, start: shown.length });
			});
		},
		takeOut: () =>
			runOnUIAsync((at: number) => {
				"worklet";
				const { left, sent } = takenAt(past.get(), at);
				const kept = left.at(-1)?.text ?? "";
				const before = last.get();
				last.set(NOTHING_SENT);
				swap.set(fieldWith(swap.get().key, kept));
				if (text.get() !== kept) {
					text.set(kept);
				}
				past.set(left);
				last.set(lastSend(before, { clearedAt: Date.now(), sent }));
				return sent;
			}, pressedAt()),
	}));
	return (
		<ThemedHost ignoreSafeArea="keyboard" matchContents={{ vertical: true }}>
			<GlassEffectContainer spacing={8}>
				<HStack alignment="bottom" spacing={8}>
					<HStack alignment="bottom" modifiers={[FIELD_GLASS]} spacing={0}>
						<TextField
							axis="vertical"
							modifiers={[
								padding({ leading: 14, vertical: 11 }),
								font({ family: faces.normal, size: 17 }),
								lineLimit(LINES),
								fixedSize({ horizontal: false, vertical: true }),
								accessibilityLabel(COPY.composer.field),
								accessibilityIdentifier("chat-composer"),
							]}
							placeholder={COPY.composer.field}
							ref={input}
							selection={selection}
							text={text}
						/>
						<Button
							modifiers={[
								buttonStyle("plain"),
								accessibilityLabel(COPY.composer.emoji),
								accessibilityIdentifier("chat-emoji"),
							]}
							onPress={onEmoji}
						>
							<Image
								color={muted}
								modifiers={[
									frame({ height: SIZE, width: SIZE }),
									contentShape(shapes.rectangle()),
								]}
								size={20}
								systemName={EMOJI_ICON.ios}
							/>
						</Button>
					</HStack>
					<Button
						modifiers={[
							buttonStyle("glassProminent"),
							tint(canSend ? accent : muted),
							clipShape("circle"),
							disabled(!canSend),
							accessibilityLabel(COPY.composer.send),
							accessibilityIdentifier("chat-send"),
						]}
						onPress={onSend}
					>
						<Image
							color={canSend ? onAccent : foreground}
							modifiers={[padding({ horizontal: 1, vertical: 6 })]}
							size={16}
							systemName="paperplane.fill"
						/>
					</Button>
				</HStack>
			</GlassEffectContainer>
		</ThemedHost>
	);
}
