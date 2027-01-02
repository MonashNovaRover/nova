import React, {
  LegacyRef,
  useEffect,
  useRef,
} from "react";

import { CameraFilters } from "../CameraComponent";
import { VideoUpscaler } from "./VideoUpscaler";

export interface CameraVideoProps {
  videoRef: LegacyRef<HTMLVideoElement> | undefined;
  filters: CameraFilters;
  shaderFiles?: string[];
}

const CameraVideo: React.FC<CameraVideoProps> = ({
  videoRef,
  filters,
  shaderFiles = [],
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const shaderKey = Array.isArray(shaderFiles)
    ? shaderFiles.join("|")
    : "";

  const scaling = filters.flipCamera
    ? "scaleX(-1)"
    : "scaleX(1)";

  const rotation = `rotate(${filters.rotation}deg)`;

  useEffect(() => {
    if (!shaderKey) return;

    const video = containerRef.current?.querySelector("video");
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    let renderer: VideoUpscaler | undefined;
    let stopped = false;
    let frameId = 0;
    let usingVideoFrameCallback = false;

    canvas.style.visibility = "hidden";

    const render = () => {
      if (stopped) return;

      if (
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.videoWidth &&
        video.videoHeight
      ) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const width = Math.max(1, Math.round(rect.width * dpr));
        const height = Math.max(1, Math.round(rect.height * dpr));

        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }

        if (renderer) {
          try {
            renderer.render(video);
            canvas.style.visibility = "visible";
          } catch (error) {
            console.error("Shader rendering failed:", error);
            canvas.style.visibility = "hidden";
          }
        }
      }

      if (stopped) return;

      if ("requestVideoFrameCallback" in video) {
        usingVideoFrameCallback = true;
        frameId = video.requestVideoFrameCallback(render);
      } else {
        frameId = requestAnimationFrame(render);
      }
    };

    const initialize = async () => {
      try {
        const files = shaderKey.split("|").filter(Boolean);

        const instance = await VideoUpscaler.create(canvas, files);

        if (stopped) {
          instance.dispose();
          return;
        }

        renderer = instance;

        if ("requestVideoFrameCallback" in video) {
          usingVideoFrameCallback = true;
          frameId = video.requestVideoFrameCallback(render);
        } else {
          frameId = requestAnimationFrame(render);
        }
      } catch (error) {
        console.error("Shader initialization failed:", error);

        // Keep the original camera visible.
        canvas.style.visibility = "hidden";
      }
    };

    void initialize();

    return () => {
      stopped = true;

      if (usingVideoFrameCallback) {
        video.cancelVideoFrameCallback(frameId);
      } else {
        cancelAnimationFrame(frameId);
      }

      renderer?.dispose();
    };
  }, [shaderKey]);

  const hasShaders = shaderKey.length > 0;

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full"
    >
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        controls={false}
        className="z-0 w-full h-full object-cover"
        style={{
          transform: `${scaling} ${rotation}`,
          filter: `
            contrast(${filters.contrast}%)
            brightness(${filters.brightness}%)
            invert(${filters.invertCamera ? 1 : 0})
          `,
          visibility: "visible",
        }}
      />

      {hasShaders && (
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
