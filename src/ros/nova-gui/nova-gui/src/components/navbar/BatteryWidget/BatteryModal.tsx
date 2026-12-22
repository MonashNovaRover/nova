import { Modal, ModalBody, ModalContent, ModalHeader, Tab, Tabs } from "@heroui/react";

// import { useEffect } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../redux/RootState";
import { useUIActions } from "../../../redux/actions/useUIActions.ts";

import BatteryChart, { BatteryChartType } from "./BatteryChart.tsx";

export const BatteryModal = () => {

    const uiActions = useUIActions();

    const batteryStatus = useSelector(
        (state:RootState) => state.batteryStore
    );

    const modalOpen = useSelector(
        (state: RootState) => state.uiState.batteryModalOpen
    );

    const onClose = () => uiActions.setBatteryModalOpen(false);

    return (
        <Modal
            isOpen={modalOpen}
            className="dark text-foreground"
            onClose={onClose}
            size="5xl"
        >
            <ModalContent>
                <ModalHeader className="text-xl font-semibold pb-2">
                    Battery Status
                </ModalHeader>

                <ModalBody className="pt-0">
                    <Tabs
                        variant="underlined"
                        classNames={{
                            tabList: "gap-6 w-full relative rounded-none p-0 border-b border-divider",
                            panel: "!pt-0 !px-0",
                        }}
                    >
                        <Tab title = "Percentage">                            
                            <BatteryChart chartType={BatteryChartType.PERCENTAGE} />
                        </Tab>
                        <Tab title = "Voltage">                            
                            <BatteryChart chartType={BatteryChartType.VOLTAGE} />
                        </Tab>
                        <Tab title = "Current">                            
                            <BatteryChart chartType={BatteryChartType.CURRENT} />
                        </Tab>
                    </Tabs>
                </ModalBody>
            </ModalContent>
        </Modal>
    );
}