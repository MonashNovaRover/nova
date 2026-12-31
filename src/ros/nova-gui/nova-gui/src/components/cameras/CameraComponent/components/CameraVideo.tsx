
import React, { LegacyRef, useEffect, useRef } from "react";
import { CameraFilters } from "../CameraComponent.tsx";
import { VideoUpscaler } from "./VideoUpscaler";

export interface CameraVideoProps {
  videoRef: LegacyRef<HTMLVideoElement> | undefined;
  filters: CameraFilters;
  upscaleFilter?: "mitchell" | "catmull-rom" | "b-spline" | "native";
  antiRinging?: number;
}

const CameraVideo: React.FC<CameraVideoProps> = ({
  videoRef,
  filters,
  upscaleFilter = "catmull-rom",
  antiRinging = 0.25,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const scaling = filters.flipCamera ? "scaleX(-1)" : "scaleX(1)";
  const rotation = `rotate(${filters.rotation}deg)`;

  useEffect(() => {
    if (upscaleFilter === "native") return;

    const video = containerRef.current?.querySelector("video");
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    let renderer: VideoUpscaler;

    try {
      renderer = new VideoUpscaler(canvas);
    } catch (error) {
      console.error("WebGL initialization failed:", error);
      return;
    }

    let stopped = false;
    let frameId = 0;
    let usingVideoFrameCallback = false;

    const render = () => {
      if (stopped) return;

      if (
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const width = Math.max(1, Math.round(rect.width * dpr));
        const height = Math.max(1, Math.round(rect.height * dpr));

        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }

        try {
          renderer.render(
            video,
            upscaleFilter,
            filters.brightness / 100,
            filters.contrast / 100,
            filters.invertCamera,
            antiRinging,
          );

          canvas.style.visibility = "visible";
        } catch (error) {
          console.error("Upscaling failed:", error);
        }
      }

      if (!stopped) {
        if ("requestVideoFrameCallback" in video) {
          usingVideoFrameCallback = true;
          frameId = video.requestVideoFrameCallback(render);
        } else {
          frameId = requestAnimationFrame(render);
        }
      }
    };

    canvas.style.visibility = "hidden";

    if ("requestVideoFrameCallback" in video) {
      frameId = video.requestVideoFrameCallback(render);
    } else {
      frameId = requestAnimationFrame(render);
    }

    return () => {
      stopped = true;

      if (usingVideoFrameCallback) {
        video.cancelVideoFrameCallback(frameId);
      } else {
        cancelAnimationFrame(frameId);
      }

      renderer.dispose();
    };
  }, [
    upscaleFilter,
    filters.brightness,
    filters.contrast,
    filters.invertCamera,
    antiRinging,
  ]);

  return (
    <div ref={containerRef} className="relative w-full h-full">
      <video
        style={{
          transform: `${scaling} ${rotation}`,
          filter: `
            contrast(${filters.contrast}%)
            brightness(${filters.brightness}%)
            invert(${filters.invertCamera ? 1 : 0})
          `,
          visibility: upscaleFilter === "native" ? "visible" : "hidden",
        }}
        controls={false}
        autoPlay
        loop
        muted
        playsInline
        ref={videoRef}
        className="z-0 w-full h-full object-cover"
      />

      {upscaleFilter !== "native" && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 z-10 w-full h-full object-cover"
          style={{
            transform: `${scaling} ${rotation}`,
            visibility: "hidden",
          }}
        />
      )}
    </div>
  );
};

export default CameraVideo;
