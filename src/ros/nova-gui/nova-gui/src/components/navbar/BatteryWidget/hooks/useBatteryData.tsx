import { useEffect, useState} from "react";
import { useSelector } from "react-redux";
import { RootState } from "../../../../redux/RootState.ts";

import { ChartData, BatteryChartType } from "../BatteryTypes.tsx";

export const useBatteryData = () => {

    const [seriesData, setSeriesData] = useState<ChartData>(() =>{

        const savedData = localStorage.getItem("batterySeriesData");
        
        if (savedData) {
            try {
                return JSON.parse(savedData) as ChartData;
            } catch (error) {
                console.error("Error parsing saved battery data:", error);
            }
        }
        return {
            voltage: { time: [], value: [] },
            current: { time: [], value: [] },
            percentage: { time: [], value: [] },
            startTimes: { voltage: null, current: null, percentage: null },
        };
    });

    //'refresh' battery state.
    const batteryStatus = useSelector(
        (state:RootState) => state.batteryStore
    );

    const addPoint = (currentData: number[], newValue: number) => {
        return [...currentData, newValue];
    };

    //Update existing data
    useEffect(() => {

        if (!batteryStatus?.header.stamp) return;
            
        const timestamp =
            batteryStatus.header.stamp.sec * 1000 +
            batteryStatus.header.stamp.nanosec / 1e6


        setSeriesData((allData) => {
            
            const startTimes = { ...allData.startTimes };

            const getElapsedTime = (metric: keyof typeof startTimes) => {
                if (startTimes[metric] === null) {
                    startTimes[metric] = timestamp;
                }

                return (timestamp - startTimes[metric]!) / 1000;
            };

            return {
                voltage: { ...allData.voltage, time: addPoint(allData.voltage.time, getElapsedTime('voltage')), value: addPoint(allData.voltage.value, batteryStatus.voltage) },
                current: { ...allData.current, time: addPoint(allData.current.time, getElapsedTime('current')), value: addPoint(allData.current.value, batteryStatus.current * -1) },
                percentage: { ...allData.percentage, time: addPoint(allData.percentage.time, getElapsedTime('percentage')), value: addPoint(allData.percentage.value, batteryStatus.percentage) },
                startTimes
            };
        });
        
    }, [batteryStatus]);

    //Update localStorage whenever seriesData changes
    useEffect(() => {
        localStorage.setItem("batterySeriesData", JSON.stringify(seriesData));
    }, [seriesData]);

    
    const resetAllTimescale = () => {
        setSeriesData({ voltage: { time: [], value: [] }, 
                        current: { time: [], value: [] }, 
                        percentage: { time: [], value: [] }, 
                        startTimes: { voltage: null, current: null, percentage: null } });
        
        localStorage.removeItem("batterySeriesData");
    }

    const resetTimescale = (chartType: BatteryChartType) => {
        
        const metric = chartType.toLowerCase() as "voltage" | "current" | "percentage";

        setSeriesData((allData) => ({
            ...allData,
            [metric]: { time: [], value: [] },
            startTimes: {...allData.startTimes, [metric]: null}
        }));

    };
    
    return { seriesData, resetAllTimescale, resetTimescale };

}
