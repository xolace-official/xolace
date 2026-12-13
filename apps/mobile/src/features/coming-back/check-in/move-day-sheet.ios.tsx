import {
	BottomSheet,
	Button,
	DatePicker,
	Group,
	Text,
	VStack,
} from "@expo/ui/swift-ui";
import {
	buttonStyle,
	controlSize,
	datePickerStyle,
	disabled,
	font,
	frame,
	labelsHidden,
	padding,
	presentationDragIndicator,
} from "@expo/ui/swift-ui/modifiers";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { ThemedHost } from "@/components/shared/themed-host";
import { useCheckIn } from "@/features/coming-back/check-in-data";
import { CHECK_IN } from "@/features/coming-back/copy";
import { dayOf, localDate } from "@/features/coming-back/event-move-model";

const FILL = 10_000;
const PAD = { bottom: 12, horizontal: 20, top: 30 } as const;

/**
 * It got moved's day picker (#1111): SwiftUI's calendar in a native sheet,
 * from today to a year ahead, opening on the event's day. Nothing moves
 * until Move it.
 */
export function MoveDaySheet() {
	const { state, actions } = useCheckIn();
	const move = state.move;
	// A native sheet stays up over a screen pushed on top: only while focused.
	const focused = useIsFocused();
	const open = Boolean(move?.open) && state.picked === null && focused;
	const [day, setDay] = useState<string | null>(null);
	useEffect(() => {
		if (!open) {
			setDay(null);
		}
	}, [open]);
	if (!move) {
		return null;
	}
	const chosen = day ?? move.day;
	return (
		<ThemedHost matchContents style={{ position: "absolute" }}>
			<BottomSheet
				fitToContents
				isPresented={open}
				onIsPresentedChange={(shown) => {
					if (!shown) {
						actions.closeMove();
					}
				}}
			>
				<Group modifiers={[presentationDragIndicator("visible")]}>
					<VStack alignment="leading" modifiers={[padding(PAD)]} spacing={14}>
						<Text modifiers={[font({ size: 22, weight: "bold" })]}>
							{CHECK_IN.move.title}
						</Text>
						<DatePicker
							modifiers={[datePickerStyle("graphical"), labelsHidden()]}
							onDateChange={(date) => setDay(dayOf(date))}
							range={{ end: localDate(move.to), start: localDate(move.from) }}
							selection={localDate(chosen)}
							title={CHECK_IN.move.title}
						/>
						<Button
							modifiers={[
								buttonStyle("borderedProminent"),
								controlSize("large"),
								disabled(move.saving),
							]}
							onPress={() => actions.move(chosen)}
						>
							<Text
								modifiers={[
									frame({ maxWidth: FILL }),
									font({ size: 17, weight: "semibold" }),
								]}
							>
								{move.saving ? CHECK_IN.move.saving : CHECK_IN.move.confirm}
							</Text>
						</Button>
					</VStack>
				</Group>
			</BottomSheet>
		</ThemedHost>
	);
}
