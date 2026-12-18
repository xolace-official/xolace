import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/cn";
import {
	DAYS_IN_WEEK,
	DEFAULT_AXIS_WIDTH,
	MONTHS,
	WEEKDAYS,
} from "./constants";
import { type Slot, useHeatmap } from "./context";

export interface HeatmapXAxisProps {
	className?: string;
	formatLabel?: (date: Date, column: number) => string;
	labels?: string[];
}

/** The month labels under the columns, or the given ones, dropping a first label
 * too close to the second. */
function xAxisLabels(
	data: ReturnType<typeof useHeatmap>["data"],
	given: string[] | undefined,
	formatLabel: HeatmapXAxisProps["formatLabel"]
) {
	if (given) {
		return given
			.slice(0, data.length)
			.map((label, column) => ({ column, label }))
			.filter((entry) => entry.label);
	}

	const out: { column: number; label: string }[] = [];
	let lastMonth = -1;

	data.forEach((column, index) => {
		const date = column.bins.find((bin) => bin.date)?.date;
		if (!date) {
			return;
		}
		const month = date.getMonth();
		if (month === lastMonth) {
			return;
		}
		lastMonth = month;
		const label = formatLabel ? formatLabel(date, index) : MONTHS[month];
		if (label) {
			out.push({ column: index, label });
		}
	});

	if (out.length > 1 && out[1].column - out[0].column < 3) {
		out.shift();
	}
	return out;
}

export function HeatmapXAxis({
	className,
	formatLabel,
	labels: given,
}: HeatmapXAxisProps) {
	const { data, grid } = useHeatmap("HeatmapChart.XAxis");
	const step = grid.size + grid.gap;

	const labels = xAxisLabels(data, given, formatLabel);

	return (
		<View className={cn("h-4", className)} style={{ width: grid.width }}>
			{labels.map(({ column, label }) => (
				<Text
					className="absolute"
					key={`${column}-${label}`}
					muted
					size="xs"
					style={{ left: column * step }}
				>
					{label}
				</Text>
			))}
		</View>
	);
}
HeatmapXAxis.slot = "x-axis" as Slot;

export interface HeatmapYAxisProps {
	className?: string;
	labelFormat?: "initial" | "full";
	labels?: string[];
	tickFilter?: "all" | "odd" | "even";
	width?: number;
}

export function HeatmapYAxis({
	className,
	width = DEFAULT_AXIS_WIDTH,
	tickFilter = "odd",
	labelFormat = "full",
	labels,
}: HeatmapYAxisProps) {
	const { grid, weekStartDay } = useHeatmap("HeatmapChart.YAxis");
	const step = grid.size + grid.gap;

	return (
		<View className={className} style={{ height: grid.height, width }}>
			{Array.from({ length: grid.rows }, (_unused, row) => {
				if (tickFilter === "odd" && row % 2 === 0) {
					return null;
				}
				if (tickFilter === "even" && row % 2 === 1) {
					return null;
				}

				const name = labels
					? (labels[row] ?? "")
					: WEEKDAYS[(row + weekStartDay) % DAYS_IN_WEEK];
				let shown = name;
				if (!labels) {
					shown = name.slice(0, labelFormat === "initial" ? 1 : 3);
				}
				return (
					<Text
						className="absolute"
						// biome-ignore lint/suspicious/noArrayIndexKey: a label's row is its fixed place in the grid
						key={row}
						muted
						size="xs"
						style={{ top: row * step + grid.size / 2 - 7 }}
					>
						{shown}
					</Text>
				);
			})}
		</View>
	);
}
HeatmapYAxis.slot = "y-axis" as Slot;
