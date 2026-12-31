import { useState } from "react";
import { ScopedTheme } from "uniwind";
import { NIGHT_VARIANT, themeVariant } from "@/design/themes";
import type { SessionEnd } from "../session-end-data";
import { FixtureScreen } from "./fixture-screen";

/** The offer, answering a tap on Keep it, then the reminder. */
export function KeepQuestion({
	reachable = true,
	replaces = false,
	state,
}: {
	/** Whether a reminder could reach them. */
	reachable?: boolean;
	replaces?: boolean;
	state: SessionEnd["state"];
}) {
	const [kept, setKept] = useState(false);
	const [on, setOn] = useState(false);
	const { question } = state;
	const reminder = on ? "on" : "off";
	return (
		<ScopedTheme
			theme={state.late ? NIGHT_VARIANT : themeVariant("default", "light")}
		>
			<FixtureScreen
				actions={{ keepQuestion: () => setKept(true), remind: setOn }}
				scene={{ moment: 2, share: "kept" }}
				state={{
					...state,
					question: question && {
						...question,
						kept,
						reminder: reachable ? reminder : "out-of-reach",
						replaces: replaces && !kept,
					},
				}}
			/>
		</ScopedTheme>
	);
}
