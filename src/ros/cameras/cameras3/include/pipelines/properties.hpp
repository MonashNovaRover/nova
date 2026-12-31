#ifndef PROPERTIES_HEADER
#define PROPERTIES_HEADER

#include <string>
#include <map>
#include <memory>
#include <mutex>
#include <gst/gst.h>
#define PIPELINE_PREFIX         "serial_pipelines"
#define PROFILE_PREFIX          "profiles"
#define PRESET_PREFIX           "presets"
#define UNKNOWN_PROFILE_PREFIX  "unknown"
#define DEFAULT_PREFIX          "defaults"

struct Properties
{
  std::string serial;
  std::string node;
  std::string original_serial;
};

struct v4lProperties
{
  std::string device;
  std::string io_mode;

  int brightness;
  int contrast;
  int saturation;
  int gain;
  int gamma;
  int sharpness;
  int exposure;
  int backlight_compensation;

  bool strict_devname;
};

struct capsProperties
{
  std::string format;
  std::string mime;

  int downrate;
  int downscale;
  int height;
  int framerate;
  int framerate_denominator;
  int width;
};

struct h264PassthroughProperties
{
  bool payload_quirk;
};

struct softwareEncProperties
{
  int cpu_used;
  int deadline;
  int gop;
  int encoder_denoise;
  int threads;
};

struct webRTCProperties
{
  std::string congestion_control;
  std::string video_caps;

  int bitrate;

  bool do_fec;
  bool do_retransmission;
};

struct decodeProperties
{
  std::string decoder;
  std::string jpegdec_method;
};

struct zoomProperties
{
  double zoom;
  double zoom_longitude;
  double zoom_latitude;
};

struct cpuFiltersProperties
{
  std::string chroma_resampler;
  std::string dither;
  std::string method;

  bool crop43;
};

struct clockProperties
{
  bool show_clock;
};

struct rossinkProperties
{
  std::string ros_format;
  std::string ros_topic;

  bool rossink;
};

struct capturesinkProperties
{
  std::string capture_mime;

  bool capturesink;
};

struct rtspProperties
{
  std::string url;
  std::string rtsp_protocol;
  
  int latency;
};

struct CaptureChannel
{
  GstElement* webrtcbin;
  GObject* channel;
};

struct Pipeline
{
  GstElement* gst_pipeline;
  std::unique_ptr<camera_msgs::msg::Camera> camera;

  double zoom;
  double zoom_longitude;
  double zoom_latitude;

  std::string capture_mime;

  std::map<std::string, CaptureChannel> capture_channels;
  std::mutex capture_channels_mutex;
};

#endif
