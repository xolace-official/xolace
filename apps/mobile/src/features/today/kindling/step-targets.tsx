import { Pressable } from "react-native";
import { announce } from "@/lib/announce";
import { COPY } from "../copy";
import { PATH_H, type TwigView } from "./kindling-model";

/**
 * Each node's hit target: 44 pt wide and the path's full height, so every step shares a top
 * edge and VoiceOver reads them left to right (it orders by top first).
 */
const HIT = 44;

function stepState(
	state: TwigView["state"] | undefined,
	current: boolean
): string {
	if (state === "done") {
		return COPY.kindling.a11y.tended;
	}
	if (state === "skipped") {
		return COPY.kindling.a11y.passed;
	}
	return current ? COPY.kindling.a11y.next : COPY.kindling.a11y.later;
}

interface Props {
	current: number;
	nodes: readonly (readonly [number, number])[];
	onPeek: (i: number) => void;
	shown: readonly TwigView["state"][];
	twigs: readonly TwigView[];
}

export function StepTargets({ nodes, twigs, shown, current, onPeek }: Props) {
	const peekAt = (i: number) => {
		if (i === current) {
			return;
		}
		onPeek(i);
		const twig = twigs[i];
		if (twig) {
			announce(`${twig.title}, ${stepState(shown[i], false)}`);
		}
	};

	return (
		<>
			{nodes.map(([x], i) => {
				const isCurrent = i === current;
				return (
					<Pressable
						accessibilityHint={
							isCurrent ? undefined : COPY.kindling.a11y.peekHint
						}
						accessibilityLabel={twigs[i]?.title}
						accessibilityRole={isCurrent ? "text" : "button"}
						accessibilityValue={{ text: stepState(shown[i], isCurrent) }}
						className="absolute"
						key={twigs[i]?.id ?? i}
						onPress={() => peekAt(i)}
						style={{ height: PATH_H, left: x - HIT / 2, top: 0, width: HIT }}
					/>
				);
			})}
		</>
	);
}
