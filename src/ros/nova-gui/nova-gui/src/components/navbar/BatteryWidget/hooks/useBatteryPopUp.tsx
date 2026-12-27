import { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { RootState } from "../../../../redux/RootState.ts";

import toast from "react-hot-toast";

export const useBatteryPopUp = () => {
    const batteryLevel = useSelector((state: RootState) => state.batteryStore.percentage);

    const notifFlag = useRef(false);

    useEffect(() => {
        if (batteryLevel <= 20 && !notifFlag.current) {
            toast.error(`Battery level is low: ${batteryLevel.toFixed(2)}%`, {
                duration: 5000,
            });
            notifFlag.current = true;
        }

        if (batteryLevel > 20) {
            notifFlag.current = false;
        }
    }, [batteryLevel]);   
};