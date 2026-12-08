// Flux, the Xolace face: a companion body with volume, drawn on the UI thread (volume/). Eyes only
// everywhere except the mood check-in (`full`). Pose it with useFace.
import { Canvas, Picture } from "@shopify/react-native-skia";
import { View } from "react-native";
import {
	useVolumePicture,
	type VolumeProps,
} from "./volume/use-volume-picture";

export function XolaceFace(props: VolumeProps) {
	const picture = useVolumePicture(props);
	const { size } = props;
	return (
		<View
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
			style={{ height: size, width: size }}
		>
			<Canvas style={{ height: size, width: size }}>
				<Picture picture={picture} />
			</Canvas>
		</View>
	);
}
