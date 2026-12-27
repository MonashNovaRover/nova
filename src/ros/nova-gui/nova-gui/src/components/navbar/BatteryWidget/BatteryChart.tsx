import { useRef, useMemo, useCallback } from "react";
import { Button } from "@heroui/react";

import ReactECharts from "echarts-for-react";
import { Download } from "react-feather";

import { BatteryChartType, TypeConfig, ChartData } from "./BatteryTypes.tsx";





// Chart configuration
const chartConfig = {
  animation: false,
  grid: { left: 20, right: 20, top: 30, bottom: 30 },
  xAxis: {
    type: "value",
    name: "Time (s)", //FIXME: Would mins be a better unit for this?
    nameTextStyle: { color: "#fff" },
    axisLabel: { color: "#fff" },
  },
  yAxis: {
    name: "",
    nameTextStyle: { color: "#fff" },
    axisLabel: { color: "#fff" },
    splitLine: { show: true, lineStyle: { color: "rgba(255,255,255,0.2)" } },
  },

  visualMap : {
    show: false,
    seriesIndex: 0,
    dimension: 1,
    pieces: [
        {gt: 80, color: '#00FF00'},
        {gt: 60, lte: 80, color: '#ffdd00f7'},
        {gt: 40, lte: 60, color: '#ff6b01'},
        {gt: 20, lte: 40, color: '#d3125f'},
        {lte: 20, color: '#f70b02eb'}
    ]
  },

  series: {
    name: "Battery Percentage",
    type: "line",
    showSymbol: false,
    lineStyle: { width: 3},
    markLine: {
      data: [{ yAxis: 100 }],
      symbol: "none",
      label: { show: false },
      lineStyle: {
        color: "rgba(255,255,255,0.6)",
        width: 2,
        type: "dashed",
        opacity: 0.5
      },
    },
  },
  tooltip: {
    trigger: "axis",
    axisPointer: {
      type: "line",
      lineStyle: { color: "rgba(255,255,255,0.5)" },
    },
    backgroundColor: "rgba(0,0,0,0.7)",
    borderWidth: 0,
    textStyle: { color: "#fff" },
    extraCssText: "border-radius:10px;",

    formatter: (params: { value: [number, number] }[]) => {
      const point = params[0].value;
      if (point) {
        const time = `${point[0].toFixed(1)}s`;
        const percent = point[1].toFixed(2);

        return `${time}<br/><b>${percent}%</b>`;
      } else return ""

    },
  },
};


const chartTypeConfig: Record<BatteryChartType, TypeConfig> = {
    [BatteryChartType.PERCENTAGE]: {
        label: "Percentage",
        unit: "%",
        field: "percentage",
        min: 0,
        max: 100,
        interval: 20,
        visualMap: chartConfig.visualMap
    },
    [BatteryChartType.VOLTAGE]: {
        label: "Voltage",
        unit: "V",
        field: "voltage",
        colour: "#d3125f",
    },
    [BatteryChartType.CURRENT]: {
        label: "Current",
        unit: "A",
        field: "current",
        colour: "#d3125f",
    },
} as const;


const BatteryChart = ({ chartType, seriesData, resetAllTimescale, resetTimescale }: {
    chartType: BatteryChartType;
    seriesData: ChartData;
    resetAllTimescale: () => void;
    resetTimescale: (chartType: BatteryChartType) => void;
}) => {
    const selectedConfig = chartTypeConfig[chartType];

    const chartRef = useRef<ReactECharts>(null);
    
    const selectedData = seriesData[selectedConfig.field];

    const latestValue =
        selectedData.value[selectedData.value.length - 1] ?? 0;
    
    const chartOption = useMemo(() => {
        const data = selectedData.time.map((time, index) => [time, selectedData.value[index]]);

        return {
            ...chartConfig,
            yAxis: {
                ...chartConfig.yAxis,
                name: `${selectedConfig.label} (${selectedConfig.unit})`,
                min: selectedConfig.min,
                max: selectedConfig.max,
                interval: selectedConfig.interval,
            },

            ...(selectedConfig.visualMap && {visualMap: selectedConfig.visualMap,

            }),

            series: [
                {
                    ...chartConfig.series,
                    name: selectedConfig.label,
                    lineStyle: { ...chartConfig.series.lineStyle, color: selectedConfig.colour },
                    data,
                },
            ],
        };
    }, [seriesData, selectedConfig]);

    const exportChart = useCallback(() => {
        const chartInstance = chartRef.current?.getEchartsInstance?.();

        if (chartInstance) {
            const url = chartInstance.getDataURL({
                type: "png",
                pixelRatio: 2,
                backgroundColor: "transparent",
            });
            const link = document.createElement("a");
            link.href = url;
            link.download = `battery-${selectedConfig.field}-${Date.now()}.png`;
            link.click();
        } else return;
    }, []);

    return (
        <>
            <div className="flex items-center justify-between mb-4">
                <p className="text-lg font-medium">
                    {selectedConfig.label}: {(latestValue).toFixed(2)} {selectedConfig.unit}
                </p>

                <div className="flex items-center gap-2">
                    <Button size="sm" variant="flat" isIconOnly onPress={exportChart}>
                        <Download size={16} />
                    </Button>
                    <Button size="sm" variant="flat" onPress={() => resetTimescale(chartType)}>
                        Reset {selectedConfig.label} timescale
                    </Button>
                    <Button size="sm" variant="flat" onPress={resetAllTimescale}>
                        Reset all timescales
                    </Button>
                </div>
            </div>
            <div className="w-full" style={{ height: 240 }}>
                <ReactECharts
                    ref={chartRef}
                    option={chartOption}
                    style={{ height: "100%", width: "100%" }}
                    lazyUpdate={true}
                    opts={{ renderer: "canvas" }}
                />
            </div>
        </>
    );
};

export default BatteryChart;
