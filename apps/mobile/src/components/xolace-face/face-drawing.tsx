// Flux drawn inside another Skia canvas (Reflect's ensō), at (x, y). Same face as XolaceFace.
// A canvas's children can't read React context (theme, reduced motion, navigation), so the
// picture comes from useVolumePicture, called by the component that renders the canvas.
import { Group, Picture, type SkPicture } from "@shopify/react-native-skia";
import type { SharedValue } from "react-native-reanimated";

interface Props {
	picture: SharedValue<SkPicture>;
	x?: number;
	y?: number;
}

export function FaceDrawing({ picture, x = 0, y = 0 }: Props) {
	return (
		<Group transform={[{ translateX: x }, { translateY: y }]}>
			<Picture picture={picture} />
		</Group>
	);
}
