"use client";

import { getAllToothLayouts, CHART_WIDTH, CHART_HEIGHT } from "@/lib/fdi/geometry";
import type { PlanTooth } from "@/lib/types";
import {
  CONDITION_COLORS,
  UNTRACKED_TOOTH_COLOR,
  TOOTH_STROKE_COLOR,
  SELECTED_TOOTH_STROKE_COLOR,
} from "./tooth-colors";

interface DentalChartSvgProps {
  teeth: Record<number, PlanTooth>;
  onToothClick?: (fdiNumber: number) => void;
  selectedFdiNumber?: number | null;
}

export function DentalChartSvg({ teeth, onToothClick, selectedFdiNumber }: DentalChartSvgProps) {
  const layouts = getAllToothLayouts();

  return (
    <svg
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      className="w-full max-w-xl"
      role="img"
      aria-label="FDI dental chart"
    >
      {layouts.map((layout) => {
        const tooth = teeth[layout.fdiNumber];
        const isSelected = selectedFdiNumber === layout.fdiNumber;
        const fill = tooth ? CONDITION_COLORS[tooth.condition] : UNTRACKED_TOOTH_COLOR;

        return (
          <g key={layout.fdiNumber}>
            <path
              d={layout.pathD}
              fill={fill}
              stroke={isSelected ? SELECTED_TOOTH_STROKE_COLOR : TOOTH_STROKE_COLOR}
              strokeWidth={isSelected ? 2 : 1}
              className="cursor-pointer transition-colors hover:opacity-80"
              onClick={() => onToothClick?.(layout.fdiNumber)}
            >
              <title>{`FDI ${layout.fdiNumber}${tooth ? ` — ${tooth.condition}` : ""}`}</title>
            </path>
            <text
              x={layout.cx}
              y={layout.isUpper ? layout.cy - layout.height / 2 - 4 : layout.cy + layout.height / 2 + 12}
              textAnchor="middle"
              fontSize={9}
              fill="#475569"
              className="pointer-events-none select-none"
            >
              {layout.fdiNumber}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
