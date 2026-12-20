export interface IntakeSignals {
	disclosureStyle?:
		| "all_at_once"
		| "bit_at_a_time"
		| "keep_it_brief"
		| "depends";
	emotionAwareness?:
		| "know_and_can_say"
		| "know_but_no_words"
		| "something_off_unclear"
		| "numb_or_cant_tell";
}

export function shapeIntakeSignals(
	row: {
		disclosureStyle?: IntakeSignals["disclosureStyle"];
		emotionAwareness?: IntakeSignals["emotionAwareness"] | "prefer_not_to_say";
	} | null
): IntakeSignals | null {
	if (!row) {
		return null;
	}
	const emotionAwareness =
		row.emotionAwareness === "prefer_not_to_say"
			? undefined
			: row.emotionAwareness;
	if (!(row.disclosureStyle || emotionAwareness)) {
		return null;
	}
	return {
		...(row.disclosureStyle ? { disclosureStyle: row.disclosureStyle } : {}),
		...(emotionAwareness ? { emotionAwareness } : {}),
	};
}
