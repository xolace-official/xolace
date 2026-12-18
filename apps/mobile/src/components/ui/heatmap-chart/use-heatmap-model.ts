import { useState } from "react";
import { useCSSVariable } from "uniwind";
import { deriveLevels } from "./calendar";
import { isToken, LEVEL_OPACITY } from "./constants";
import type { Grid, HeatmapCell } from "./context";
import type { HeatmapChartProps } from "./props";

type ModelOptions = Required<
	Pick<HeatmapChartProps, "data" | "layout" | "binSize" | "gap" | "rows">
> &
	Pick<
		HeatmapChartProps,
		| "levels"
		| "levelColors"
		| "color"
		| "emptyColor"
		| "levelOpacity"
		| "onActiveCellChange"
	> & {
		axisWidth: number;
	};

/** Cell size and grid measures: `fill` stretches the cells across the width left of the axis. */
function gridFor(
	count: number,
	width: number,
	{
		axisWidth,
		binSize,
		gap,
		layout,
		rows,
	}: Pick<ModelOptions, "axisWidth" | "binSize" | "gap" | "layout" | "rows">
): Grid {
	if (!count) {
		return { columns: 0, gap, height: 0, rows, size: 0, width: 0 };
	}

	const available = Math.max(width - axisWidth, 0);
	const size =
		layout === "fill" && available > 0
			? Math.max((available - (count - 1) * gap) / count, 1)
			: binSize;

	return {
		columns: count,
		gap,
		height: rows * size + (rows - 1) * gap,
		rows,
		size,
		width: count * size + (count - 1) * gap,
	};
}

export function useHeatmapModel({
	data,
	layout,
	binSize,
	gap,
	rows,
	levels,
	levelColors,
	color,
	emptyColor,
	levelOpacity,
	onActiveCellChange,
	axisWidth,
}: ModelOptions) {
	const [width, setWidth] = useState(0);
	const [activeCell, setActiveCellState] = useState<HeatmapCell | null>(null);

	const baseToken = useCSSVariable(isToken(color) ? color : "--color-chart-1");
	const emptyToken = useCSSVariable(
		isToken(emptyColor) ? emptyColor : "--color-muted"
	);
	const base =
		(isToken(color) ? undefined : color) ??
		(typeof baseToken === "string" ? baseToken : "#262626");
	const empty =
		(isToken(emptyColor) ? undefined : emptyColor) ??
		(typeof emptyToken === "string" ? emptyToken : "rgba(128,128,128,0.16)");

	const grid = gridFor(data.length, width, {
		axisWidth,
		binSize,
		gap,
		layout,
		rows,
	});

	const thresholds = levels ?? deriveLevels(data);

	const { ramp, opacities } = levelColors
		? { opacities: levelColors.map(() => 1), ramp: levelColors }
		: {
				opacities: levelOpacity ?? [...LEVEL_OPACITY],
				ramp: [empty, base, base, base, base],
			};

	const levelOf = (count: number) => {
		if (count <= 0) {
			return 0;
		}
		let level = 1;
		for (let i = 1; i < thresholds.length; i++) {
			if (count >= thresholds[i]) {
				level = i + 1;
			}
		}
		return Math.min(level, 4);
	};

	const cellAt = (columnIndex: number, row: number): HeatmapCell => {
		const bin = data[columnIndex]?.bins.find(
			(candidate) => candidate.bin === row
		);
		const count = bin?.count ?? 0;
		return {
			column: columnIndex,
			count,
			date: bin?.date,
			level: levelOf(count),
			row,
		};
	};

	const accessibilityCells = data.flatMap((column) =>
		column.bins.map((bin) => ({
			column: column.bin,
			count: bin.count,
			date: bin.date,
			level: levelOf(bin.count),
			row: bin.bin,
		}))
	);

	const setActiveCell = (cell: HeatmapCell | null) => {
		setActiveCellState(cell);
		onActiveCellChange?.(cell);
	};

	return {
		accessibilityCells,
		activeCell,
		cellAt,
		grid,
		levelOf,
		opacities,
		ramp,
		setActiveCell,
		setWidth,
	};
}
