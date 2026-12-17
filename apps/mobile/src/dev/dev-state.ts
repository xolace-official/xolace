import type { NativeStackNavigationOptions } from "expo-router";
import type { ComponentType } from "react";

export interface DevState {
	readonly id: string;
	readonly options?: Omit<NativeStackNavigationOptions, "presentation">;
	readonly Screen: ComponentType;
	readonly title: string;
}
