import { useEffect, useState, useRef} from "react";
import { useSelector } from "react-redux";
import { RootState } from "../../../../redux/RootState.ts";

import { ChartData, BatteryChartType } from "../BatteryTypes.tsx";

export const useBatteryData = () => {

    const [seriesData, setSeriesData] = useState<ChartData>({
        voltage: { time: [], value: [] },
        current: { time: [], value: [] },
        percentage: { time: [], value: [] },
    });

    //'refresh' battery state.
    const batteryStatus = useSelector(
        (state:RootState) => state.batteryStore
    );

    const addPoint = (currentData: number[], newValue: number) => {
        return [...currentData, newValue];
    };

    const startTimes = useRef({
        voltage: null as number | null,
        current: null as number | null,
        percentage: null as number | null,
    });

    //Update existing data
    useEffect(() => {

        if (!batteryStatus?.header.stamp) return;
            
        const timestamp =
            batteryStatus.header.stamp.sec * 1000 +
            batteryStatus.header.stamp.nanosec / 1e6;

        const getElapsedTime = (metric: keyof typeof startTimes.current) => {
            if (startTimes.current[metric] === null) {
                startTimes.current[metric] = timestamp;
            }

            return (timestamp - startTimes.current[metric]!) / 1000;
        };


        setSeriesData((allData) => ({
            voltage: { ...allData.voltage, time: addPoint(allData.voltage.time, getElapsedTime('voltage')), value: addPoint(allData.voltage.value, batteryStatus.voltage) },
            current: { ...allData.current, time: addPoint(allData.current.time, getElapsedTime('current')), value: addPoint(allData.current.value, batteryStatus.current * -1) },
            percentage: { ...allData.percentage, time: addPoint(allData.percentage.time, getElapsedTime('percentage')), value: addPoint(allData.percentage.value, batteryStatus.percentage) },
        }));
        
    }, [batteryStatus]);

    
    const resetAllTimescale = () => {
        setSeriesData({ voltage: { time: [], value: [] }, current: { time: [], value: [] }, percentage: { time: [], value: [] } });
        startTimes.current = { voltage: null, current: null, percentage: null };
    }

    const resetTimescale = (chartType: BatteryChartType) => {
        
        const metric = chartType.toLowerCase() as "voltage" | "current" | "percentage";

        setSeriesData((allData) => ({
            ...allData,
            [metric]: { time: [], value: [] },
        }));

        startTimes.current[metric] = null;
    };
    
    return { seriesData, resetAllTimescale, resetTimescale };

}
