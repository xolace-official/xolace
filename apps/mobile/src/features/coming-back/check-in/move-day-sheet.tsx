import { DatePickerDialog } from "@expo/ui/jetpack-compose";
import { ThemedHost } from "@/components/shared/themed-host";
import { useCheckIn } from "@/features/coming-back/check-in-data";
import { CHECK_IN } from "@/features/coming-back/copy";
import { utcDate, utcDay } from "@/features/coming-back/event-move-model";

/**
 * It got moved's day picker (#1111) on Android: Material's date dialog,
 * from today to a year ahead, opening on the event's day. Its OK moves it.
 * The dialog, not the inline picker, which reports a day on mount.
 */
export function MoveDaySheet() {
	const { state, actions } = useCheckIn();
	const move = state.move;
	if (!(move?.open && state.picked === null)) {
		return null;
	}
	return (
		<ThemedHost matchContents>
			<DatePickerDialog
				confirmButtonLabel={CHECK_IN.move.confirm}
				initialDate={move.day}
				onDateSelected={(date) => actions.move(utcDay(date))}
				onDismissRequest={actions.closeMove}
				selectableDates={{ end: utcDate(move.to), start: utcDate(move.from) }}
				showHeadline
				showTitle
			/>
		</ThemedHost>
	);
}
