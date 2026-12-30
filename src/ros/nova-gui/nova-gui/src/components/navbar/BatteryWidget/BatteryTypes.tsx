export enum BatteryChartType {
    PERCENTAGE = "Percentage",
    VOLTAGE = "Voltage",
    CURRENT = "Current"
}

export interface TypeConfig {
    label: string;
    unit: string;
    field: "percentage" | "voltage" | "current";
    min?: number;
    max?: number;
    interval?: number;
    visualMap?: object;
    colour?: string;
}

export interface MetricData {
    time: number[];
    value: number[];
}

export interface ChartData {
    voltage: MetricData;
    current: MetricData;
    percentage: MetricData;
    startTimes: {
        voltage: number | null;
        current: number | null;
        percentage: number | null;
    };
}


