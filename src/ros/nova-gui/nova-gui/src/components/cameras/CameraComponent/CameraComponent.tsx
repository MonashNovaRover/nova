import {
  Button,
  Card,
  CardFooter,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from "@heroui/react";
import React, { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Camera as CameraIcon, Settings } from "react-feather";
import { StreamingState, useCameraStream } from "../hooks/useCameraStream.ts";
import { CameraSettingsForm } from "./components/CameraSettingsForm.tsx";
import CameraVideo, {CameraVideoProps} from "./components/CameraVideo.tsx";
import {defaultCamFilters, initialisedFilters} from "../../../views/shared/CamerasPage/CameraFilterConstants.ts";
import { BooleanChip } from "./components/BooleanChip.tsx";
import humanizeString from "humanize-string";
import { ExternalLink } from "react-feather";
import toast from "react-hot-toast";
import CameraSessionStartStopButton from "./components/CameraSessionStartStopButton.tsx";
import { useGenericStore } from "../../../hooks/useGenericStore.ts";
import { Site } from "../../../redux/models/genericStores/CurrentSiteStore.ts";
import { CameraProfileEvents, emitCameraFiltersReadyEvent } from "../../../utils/cameraProfileEvents.ts";
import { CameraProfilesState } from "../../../redux/models/CameraProfilesState.ts";
import {useBifrost} from "../../../redux/actions/bifrost/useBifrostAction.ts";
import { RosService } from "../../../ros/services/rosService.ts";
import { IRosCameraMsgsCameraCaptureResponse } from "../../../ros/rosTypes.ts";
import html2canvas from "html2canvas";

const ASPECT_RATIO = 4 / 3;

/// Subset of props needed to call the camera components from the serialMappedCameraComponent function
export interface BaseCameraComponentProps {
  cameraSerial: string;
  autostart?: boolean;
}

export interface CameraComponentProps extends BaseCameraComponentProps {
  // Children to pass to the settings form
  settingsFormChildren?: ReactNode

  // Camera video component to pass in
  cameraVideoComponent?: (props: CameraVideoProps) => React.ReactNode

  // Called when the streaming state changes
  onStreamingStateChange?: (s: StreamingState) => void

  // Custom function to generate screenshot filename
  getScreenshotName?: (cameraName: string, timestamp: number) => string
}

export interface CameraFilters {
  flipCamera: boolean;
  invertCamera: boolean;
  rotation: number; // between -180 to 180
  contrast: number; // between 0 and 200
  brightness: number; // between 0 and 200
}

const getInitialFilters = (cameraSerial: string): CameraFilters => {
  return defaultCamFilters[cameraSerial] || initialisedFilters;
}

export const CameraComponent = (props: CameraComponentProps) => {
  const { cameraSerial, autostart: allCamerasStarted, getScreenshotName, onStreamingStateChange } = props;
  const cameraName = humanizeString(cameraSerial);
  const cardRef = useRef<HTMLDivElement>(null);
  const screenshotRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [filters, setFilters] = useState(getInitialFilters(cameraSerial));
  const [currentSite, _] = useGenericStore<Site>("currentSite");
  const [sourceCaptureBySerial] = useGenericStore<Record<string, boolean>>("sourceCapture");
  const sourceCapture = sourceCaptureBySerial[cameraSerial] ?? false;
  const [cameraProfiles] = useGenericStore<CameraProfilesState>("cameraProfiles");
  const zoomBifrost = useBifrost({ service: RosService.ZOOM_CAM });
  const captureBifrost = useBifrost({service: RosService.CAPTURE_CAM})

  const saveImage = useCallback((image: Blob) => {
    const timestamp = Date.now();
    const extension = image.type.split("/")[1];
    const filename = getScreenshotName
      ? getScreenshotName(cameraName, timestamp)
      : `site${(currentSite + 1).toString()}-${cameraSerial}-${timestamp}.${extension}`;

    const url = URL.createObjectURL(image);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [cameraSerial, currentSite, cameraName, getScreenshotName]);

  const {
    streamingState,
    sendSessionStartMessage,
    isCameraOnline,
    closeSession,
    ownPeerId,
  } = useCameraStream(cameraSerial, videoRef, allCamerasStarted, saveImage);


  // Use ref to always have latest profiles without recreating event listeners
  const cameraProfilesRef = useRef(cameraProfiles);
  useEffect(() => {
    cameraProfilesRef.current = cameraProfiles;
  }, [cameraProfiles]);

  // Listen for save profile events
  useEffect(() => {
    const handleSaveProfile = () => {
      // Send current filters when save is requested
      emitCameraFiltersReadyEvent(cameraSerial, filters);
    };

    window.addEventListener(CameraProfileEvents.SAVE_PROFILE, handleSaveProfile);

    return () => {
      window.removeEventListener(CameraProfileEvents.SAVE_PROFILE, handleSaveProfile);
    };
  }, [cameraSerial, filters]);

  // Listen for load profile events
  useEffect(() => {
    const handleLoadProfile = (event: Event) => {
      const customEvent = event as CustomEvent<{ profileName: string }>;
      const { profileName } = customEvent.detail;

      // Use ref to get current profiles without recreating listener
      const currentProfiles = cameraProfilesRef.current.profiles;

      const profile = currentProfiles[profileName];
      if (profile) {
        if (profile.cameras[cameraSerial]) {
          // Load filters for this camera
          const loadedFilters = profile.cameras[cameraSerial];
          setFilters(loadedFilters);
        }
      }
    };

    window.addEventListener(CameraProfileEvents.LOAD_PROFILE, handleLoadProfile);

    return () => {
      window.removeEventListener(CameraProfileEvents.LOAD_PROFILE, handleLoadProfile);
    };
  }, [cameraSerial]);

  useEffect(() => {
    if (onStreamingStateChange)
      onStreamingStateChange(streamingState)
  }, [streamingState, onStreamingStateChange]);

  const openCameraInTab = () =>
    window.open(
      `/cameras/${cameraSerial}`,
      "_blank",
      "rel=noopener noreferrer"
    );

  const takeScreenshot = useCallback(async () => {
    try {
      const element = screenshotRef.current;

      const canvas = await html2canvas(element as HTMLElement, {
        backgroundColor: null,
        useCORS: true,
        logging: false,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b))
      );
      if (!blob) {
        toast("Unable to Take a Screenshot");
        return;
      }

      saveImage(blob);
    } catch (err) {
      toast(`Unable to Take a Screenshot: ${err}`);
    }
  }, [saveImage]);

  const takeCapture = useCallback(() => {
    if (!ownPeerId) {
      toast.error(`Not connected to camera signalling for ${cameraName}`);
      return;
    }
    captureBifrost.callService({ serial: cameraSerial, id: ownPeerId }, {
      errorToastMessage: `Failed to request capture for ${cameraName}`,
      handleResponse: (response) => {
        const { success } = response as IRosCameraMsgsCameraCaptureResponse;
        if (!success) toast.error(`Unable to capture ${cameraName}`);
      },
    });
  }, [cameraName, captureBifrost, cameraSerial, ownPeerId]);

  const takePhoto = () => {
      if (streamingState !== StreamingState.STREAMING) {
        toast.error(`${cameraName} is not streaming!`, { id: `${cameraSerial}-not-streaming` });
        return;
      }
      if (sourceCapture) takeCapture();
      else takeScreenshot();
    };

  useEffect(() => {
    const handleMouseEnter = () => {
      setIsHovered(true);
    };

    const handleMouseLeave = () => {
      setIsHovered(false);
    };

    const cardElement = cardRef.current;
    if (cardElement) {
      cardElement.addEventListener("mouseenter", handleMouseEnter);
      cardElement.addEventListener("mouseleave", handleMouseLeave);
    }

    return () => {
      if (cardElement) {
        cardElement.removeEventListener("mouseenter", handleMouseEnter);
        cardElement.removeEventListener("mouseleave", handleMouseLeave);
      }
    };
  }, []);

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (!isHovered) return;

      // Ctrl + mouse wheel
      if (e.ctrlKey) {
        e.preventDefault();

        const rect = cardRef.current?.getBoundingClientRect();
        if (rect) {
          const magnitude = -e.deltaY/120;
          const x = ((e.clientX - rect.left)/rect.width - 0.5)*2;
          const y = ((e.clientY - rect.top)/rect.height - 0.5)*2;

          console.log("Within card:", x, y, magnitude);
          zoomBifrost.callService({
            serial: cameraSerial,
            zoom: magnitude,
            zoom_longitude: x,
            zoom_latitude: y,
          }, {
            responseToast: false,
          })
        }
      }
    };

    window.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      window.removeEventListener("wheel", handleWheel);
    };
  }, [isHovered, cameraSerial, zoomBifrost]);

  const VideoComponent = props.cameraVideoComponent;
  const cameraVideo = VideoComponent
    // eslint-disable-next-line react-hooks/refs
    ? VideoComponent({videoRef, filters})
    : <CameraVideo videoRef={videoRef} filters={filters} />;
  return (
    <Card className={` aspect-[${ASPECT_RATIO}] `} ref={cardRef}>
      <div ref={screenshotRef}>{cameraVideo}</div>

      {/* Overlay */}
      <div className="absolute top-0 right-0 w-full h-full flex flex-col justify-center items-center">
        {streamingState === StreamingState.STOPPED && (
          <div className="flex flex-col gap-1 items-center">
            <div className="font-bold text-xl">{cameraName}</div>
            <BooleanChip
              boolean={isCameraOnline}
              trueText="Online"
              falseText="Offline"
              variant="dot"
              size="md"
            />
          </div>
        )}
        {streamingState === StreamingState.LOADING && <Spinner />}
      </div>

      <CardFooter className="absolute z-1 bottom-0 bg-gradient-to-t from-black/80 to-black/0">
        <div className="w-full flex flex-row justify-between px-1 items-center">
          <div className="text-lg font-semibold py-1">{cameraName}</div>
          {(isHovered || isSettingsOpen) && (
            <div className="flex flex-ow gap-2">
              <CameraSessionStartStopButton streamingState={streamingState}
                sendSessionStartMessage={sendSessionStartMessage}
                                            closeSession={closeSession}/>
              <Button isIconOnly size="sm" onPress={takePhoto}>
                <CameraIcon size="15px"/>
              </Button>
              <Button isIconOnly size="sm" onPress={openCameraInTab}>
                <ExternalLink size="15px" />
              </Button>
              <Popover
                placement="bottom"
                size="lg"
                isOpen={isSettingsOpen}
                onOpenChange={(open) => setSettingsOpen(open)}
              >
                <PopoverTrigger>
                  <Button isIconOnly size="sm">
                    <Settings size="15px" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[360px] dark text-foreground">
                  <div className="px-1 py-2 w-full">
                    <CameraSettingsForm
                      cameraFilters={filters}
                      setCameraFilters={setFilters}
                      cameraSerial={cameraSerial}
                    >
                      {props.settingsFormChildren}
                    </CameraSettingsForm>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          )}
        </div>
      </CardFooter>
    </Card>
  );
};
