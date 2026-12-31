import { useState } from "react";
import { ScopedTheme } from "uniwind";
import { NIGHT_VARIANT, themeVariant } from "@/design/themes";
import type { SessionEnd } from "../session-end-data";
import { FixtureScreen } from "./fixture-screen";

/** The offer, answering a tap on Keep it. */
export function KeepQuestion({
	replaces = false,
	state,
}: {
	replaces?: boolean;
	state: SessionEnd["state"];
}) {
	const [kept, setKept] = useState(false);
	const { question } = state;
	return (
		<ScopedTheme
			theme={state.late ? NIGHT_VARIANT : themeVariant("default", "light")}
		>
			<FixtureScreen
				actions={{ keepQuestion: () => setKept(true) }}
				scene={{ moment: 2, share: "kept" }}
				state={{
					...state,
					question: question && {
						...question,
						kept,
						replaces: replaces && !kept,
					},
				}}
			/>
		</ScopedTheme>
	);
}
