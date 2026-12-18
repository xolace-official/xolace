import { createContext, use } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { LightValues } from "./chrome/ambient-light";

export interface ReflectDraw {
	late: boolean;
	liftFrom: SharedValue<{ x: number; y: number }>;
	light: LightValues;
	live: boolean;
	low: boolean;
	reduced: boolean;
}

export const ReflectDrawContext = createContext<ReflectDraw | null>(null);

export function useReflectDraw(): ReflectDraw {
	const ctx = use(ReflectDrawContext);
	if (!ctx) {
		throw new Error("useReflectDraw needs the Reflect screen above it");
	}
	return ctx;
}
