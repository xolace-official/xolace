import type { NativeStackNavigationOptions } from "expo-router";
import type { ComponentType } from "react";

export interface DevState {
	readonly id: string;
	readonly options?: Omit<NativeStackNavigationOptions, "presentation">;
	/** `revealed`: the launch cover has left, for a screen that waits for it. */
	readonly Screen: ComponentType<{ revealed: boolean }>;
	readonly title: string;
}
