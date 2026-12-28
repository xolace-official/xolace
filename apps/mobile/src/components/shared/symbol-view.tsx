import { useFonts } from "expo-font";
import type { SymbolViewProps } from "expo-symbols";
import regular from "expo-symbols/androidWeights/regular";
// biome-ignore lint/style/noRestrictedImports: a glyph from the icon font, not words; AppText would set a text face.
import { Text, View } from "react-native";

const DEFAULT_SIZE = 24;

/**
 * expo-symbols' `SymbolView`, for Android. Theirs draws the icon as text that grows with the
 * phone's font size inside a box that doesn't, so large text crops it, and it has no prop to
 * turn that off. This one keeps the icon at `size`. The font draws a symbol from its name (a
 * ligature), so it needs no code points, which expo-symbols doesn't export.
 */
export function SymbolView({
	name: names,
	fallback,
	size = DEFAULT_SIZE,
	style,
	tintColor,
	weight,
	type: _type,
	scale: _scale,
	colors: _colors,
	resizeMode: _resizeMode,
	animationSpec: _animationSpec,
	...viewProps
}: SymbolViewProps) {
	const font = (typeof weight === "object" && weight.android) || regular;
	const [loaded] = useFonts({ [font.name]: font.font });
	const name = typeof names === "object" ? names.android : null;
	if (!name) {
		return fallback;
	}
	return (
		<View
			collapsable={false}
			{...viewProps}
			style={[{ height: size, width: size }, style]}
		>
			{loaded ? (
				<Text
					allowFontScaling={false}
					aria-hidden
					style={{
						color: tintColor,
						fontFamily: font.name,
						fontSize: size,
						lineHeight: size,
					}}
				>
					{name}
				</Text>
			) : null}
		</View>
	);
}
