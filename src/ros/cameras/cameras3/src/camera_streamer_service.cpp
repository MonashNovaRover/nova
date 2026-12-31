#include <chrono>
#include <functional>
#include <memory>
#include <string>
#include <iostream>
#include <fstream>
#include <vector>
#include <algorithm>
#include <unordered_map>
#include <any>
#include <thread>
#include <cmath>
#include <filesystem>

#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/empty.hpp"
#include <gst/gst.h> 
#include <gst/video/video.h>
#include <stdlib.h>

#include <camera_msgs/srv/camera_operation.hpp>
#include <camera_msgs/srv/camera_capture.hpp>
#include <camera_msgs/srv/camera_profile_selection.hpp>
#include <camera_msgs/srv/camera_zoom_selection.hpp>
#include <camera_msgs/srv/get_camera_stream_stats.hpp>
#include <camera_msgs/srv/get_ip_list.hpp>
#include <camera_msgs/msg/camera.hpp>
#include <camera_msgs/msg/cameras.hpp>

#include "cameras/globals.hpp"
#include "pipelines/properties.hpp"
#include "pipelines/pipelines.hpp"
#include "properties/common.hpp"

#include "properties/sources.hpp"
#include "properties/sinks.hpp"

#include "properties/capsfilters.hpp"
#include "properties/cpufilters.hpp"
#include "properties/decoders.hpp"
#include "properties/encoders.hpp"

#include "cameras/colors.hpp"

using namespace std::placeholders;

enum CameraState {STOP = 0, START = 1, PAUSE = 2};

class CameraStreamer : public rclcpp::Node
{
  public: CameraStreamer()
    : Node("camera_streamer", 
      rclcpp::NodeOptions()
        .allow_undeclared_parameters(true)
        .automatically_declare_parameters_from_overrides(true)
    )
  {
    start_service_ = this->create_service<camera_msgs::srv::CameraOperation>(
      SERVICE_START,
      std::bind(&CameraStreamer::operation_callback, 
        this, _1, _2, CameraState::START)
    );
    stop_service_ = this->create_service<camera_msgs::srv::CameraOperation>(
      SERVICE_STOP,
      std::bind(&CameraStreamer::operation_callback, 
        this, _1, _2, CameraState::STOP)
    );
    pause_service_ = this->create_service<camera_msgs::srv::CameraOperation>(
      SERVICE_PAUSE,
      std::bind(&CameraStreamer::operation_callback, 
        this, _1, _2, CameraState::PAUSE)
    );
    capture_service_ = this->create_service<camera_msgs::srv::CameraCapture>(
      SERVICE_CAPTURE,
      std::bind(&CameraStreamer::capture_callback,
        this, _1, _2)
    );
    profile_service_ = this->create_service<camera_msgs::srv::CameraProfileSelection>(
      SERVICE_PROFILE,
      std::bind(&CameraStreamer::profile_callback,
        this, _1, _2)
    );
    zoom_service_ = this->create_service<camera_msgs::srv::CameraZoomSelection>(
      SERVICE_ZOOM,
      std::bind(&CameraStreamer::zoom_callback,
        this, _1, _2)
    );
    stats_service_ = this->create_service<camera_msgs::srv::GetCameraStreamStats>(
      SERVICE_STATS,
      std::bind(&CameraStreamer::stats_callback, 
        this, _1, _2)
    );
    ips_service_ = this->create_service<camera_msgs::srv::GetIPList>(
      SERVICE_IPS,
      std::bind(&CameraStreamer::ips_callback,
        this, _1, _2)
    );

    subscription_ = this->create_subscription<camera_msgs::msg::Cameras>(
      TOPIC_CAMERAS, discover_qos, std::bind(&CameraStreamer::topic_callback, this, _1));

    RCLCPP_INFO(this->get_logger(), "%sCameras3 Streamer Running...%s", C_QUIET, C_RESET);
  }

  ~CameraStreamer()
  {
      RCLCPP_INFO(this->get_logger(), "%sShutting down CameraStreamer...%s", C_QUIET, C_RESET);

      for (auto &entry : pipelines) {
          std::unique_ptr<Pipeline> &pipeline = entry.second;

          if (pipeline->gst_pipeline) {
              // Set pipeline to NULL state before cleanup
              gst_element_set_state(pipeline->gst_pipeline, GST_STATE_NULL);

              // Unref the capture channels and GStreamer pipeline
              clear_capture_channels(pipeline);
              gst_object_unref(pipeline->gst_pipeline);
              pipeline->gst_pipeline = nullptr;

              RCLCPP_INFO(this->get_logger(), "%sPipeline for %s%s%s stopped and released%s", C_QUIET, C_TITLE, pipeline->camera->serial.c_str(), C_QUIET, C_RESET);
          }
      }

      // Unref shared clock if created
      if (shared_clock) {
        gst_object_unref(shared_clock);
      }
  }

  rclcpp::Service<camera_msgs::srv::CameraOperation>::SharedPtr start_service_;
  rclcpp::Service<camera_msgs::srv::CameraOperation>::SharedPtr stop_service_;
  rclcpp::Service<camera_msgs::srv::CameraOperation>::SharedPtr pause_service_;
  rclcpp::Service<camera_msgs::srv::CameraCapture>::SharedPtr capture_service_;
  rclcpp::Service<camera_msgs::srv::CameraProfileSelection>::SharedPtr profile_service_;
  rclcpp::Service<camera_msgs::srv::CameraZoomSelection>::SharedPtr zoom_service_;
  rclcpp::Service<camera_msgs::srv::GetCameraStreamStats>::SharedPtr stats_service_;
  rclcpp::Service<camera_msgs::srv::GetIPList>::SharedPtr ips_service_;
  rclcpp::Subscription<camera_msgs::msg::Cameras>::SharedPtr subscription_;
  std::unordered_map<std::string, std::unique_ptr<Pipeline>> pipelines;
  const std::unordered_set<std::string> profiles = {"default", "super", "still", "snail", "emergency"};

  // Initialize shared clock
  GstClock *shared_clock = gst_system_clock_obtain();
  
  private: void start_pipeline(const std::unique_ptr<Pipeline>& pipeline)
  {

    // Get pipeline properties and use them to create the pipeline
    if (pipeline->camera->pipeline_type == "v4lfallback")
    {
      std::unique_ptr<v4lfallbackPipelineProperties> props = get_v4lfallback_pipeline_properties(this, pipeline->camera);
      pipeline->gst_pipeline = v4lfallback_pipeline(this, props);
      pipeline->capture_mime = props->capture_mime;
    } else if (pipeline->camera->pipeline_type == "h264software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 4);
      pipeline->gst_pipeline = v4lsoftware_pipeline(this, props, 4);
      pipeline->zoom = props->zoom;
      pipeline->zoom_longitude = props->zoom_longitude;
      pipeline->zoom_latitude = props->zoom_latitude;
      pipeline->capture_mime = props->capture_mime;
    } else if (pipeline->camera->pipeline_type == "h265software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 5);
      pipeline->gst_pipeline = v4lsoftware_pipeline(this, props, 5);
      pipeline->zoom = props->zoom;
      pipeline->zoom_longitude = props->zoom_longitude;
      pipeline->zoom_latitude = props->zoom_latitude;
      pipeline->capture_mime = props->capture_mime;
    } else if (pipeline->camera->pipeline_type == "h264passthrough") {
      std::unique_ptr<h264passthroughPipelineProperties> props = get_h264passthrough_pipeline_properties(this, pipeline->camera);
      pipeline->gst_pipeline = h264passthrough_pipeline(this, props);
    } else if (pipeline->camera->pipeline_type == "rtsppassthrough") {
      std::unique_ptr<rtsppassthroughPipelineProperties> props = get_rtsppassthrough_pipeline_properties(this, pipeline->camera);
      pipeline->gst_pipeline = rtsppassthrough_pipeline(this, props);
    } else if (pipeline->camera->pipeline_type == "vp8software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 8);
      pipeline->gst_pipeline = v4lsoftware_pipeline(this, props, 8);
      pipeline->zoom = props->zoom;
      pipeline->zoom_longitude = props->zoom_longitude;
      pipeline->zoom_latitude = props->zoom_latitude;
      pipeline->capture_mime = props->capture_mime;
    } else if (pipeline->camera->pipeline_type == "vp9software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 9);      
      pipeline->gst_pipeline = v4lsoftware_pipeline(this, props, 9);
      pipeline->zoom = props->zoom;
      pipeline->zoom_longitude = props->zoom_longitude;
      pipeline->zoom_latitude = props->zoom_latitude;
      pipeline->capture_mime = props->capture_mime;
    }

    // Use shared clock
    gst_pipeline_set_clock(GST_PIPELINE(pipeline->gst_pipeline), shared_clock);

    // Manage data channels for captures
    GstElement* webrtc_sink = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "webrtc_sink");
    if (webrtc_sink) {

      // Create a data channel whenever a new consumer is added 
      g_signal_connect(webrtc_sink, "consumer-added", G_CALLBACK(+[](GstElement*, gchar* id, GstElement* webrtcbin, gpointer user_data)
      {
        Pipeline* pipeline = static_cast<Pipeline*>(user_data);
        GObject* channel = nullptr;
        GObject* old_channel = nullptr;
        g_signal_emit_by_name(webrtcbin, "create-data-channel", "capture", nullptr, &channel);
        {
          std::lock_guard<std::mutex> lock(pipeline->capture_channels_mutex);
          CaptureChannel& entry = pipeline->capture_channels[id];
          old_channel = entry.channel;
          entry.webrtcbin = webrtcbin;
          entry.channel = channel;
        }
        g_clear_object(&old_channel);
        RCLCPP_DEBUG(rclcpp::get_logger("camera_streamer"), "%sconsumer-added for %s%s%s id=%s channel=%p%s", C_QUIET, C_TITLE, pipeline->camera->serial.c_str(), C_QUIET, id, (void*)channel, C_RESET);
      }), pipeline.get());

      // Remove data channel whenever a consumer is removed
      g_signal_connect(webrtc_sink, "consumer-removed", G_CALLBACK(+[](GstElement*, gchar* id, GstElement* webrtcbin, gpointer user_data)
      {
        Pipeline* pipeline = static_cast<Pipeline*>(user_data);
        GObject* channel = nullptr;
        {
          std::lock_guard<std::mutex> lock(pipeline->capture_channels_mutex);
          auto it = pipeline->capture_channels.find(id);
          // Only remove if it belongs to this session since ids aren't unique across sessions
          if (it != pipeline->capture_channels.end() && it->second.webrtcbin == webrtcbin) {
            channel = it->second.channel;
            pipeline->capture_channels.erase(it);
          }
        }
        g_clear_object(&channel);
        RCLCPP_DEBUG(rclcpp::get_logger("camera_streamer"), "%sconsumer-removed for %s%s%s id=%s%s", C_QUIET, C_TITLE, pipeline->camera->serial.c_str(), C_QUIET, id, C_RESET);
      }), pipeline.get());

      gst_object_unref(webrtc_sink);
    }
  }

  private: void save_capture(const std::string& serial, const std::string& mime, const guint8* data, gsize size)
  {
    std::string capture_dir;
    if (!this->get_parameter("capture_dir", capture_dir) || capture_dir.empty()) return;

    // file format when saved is specified by mime
    auto timestamp = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
    std::string ext = mime.substr(mime.find('/') + 1);
    std::filesystem::path path = std::filesystem::path(capture_dir) / (serial + "-" + std::to_string(timestamp) + "." + ext);

    std::error_code ec;
    std::filesystem::create_directories(capture_dir, ec);
    std::ofstream file(path, std::ios::binary);
    file.write(reinterpret_cast<const char*>(data), size);
    if (!file) {
      RCLCPP_ERROR(this->get_logger(), "%sFailed to save capture for %s%s%s to %s%s", C_FAIL, C_TITLE, serial.c_str(), C_FAIL, path.c_str(), C_RESET);
      return;
    }
    RCLCPP_INFO(this->get_logger(), "%sSaved capture for %s%s%s to %s%s", C_QUIET, C_TITLE, serial.c_str(), C_QUIET, path.c_str(), C_RESET);
  }

  private: void clear_capture_channels(const std::unique_ptr<Pipeline>& pipeline)
  {
    std::lock_guard<std::mutex> lock(pipeline->capture_channels_mutex);
    for (auto& [id, entry] : pipeline->capture_channels) g_clear_object(&entry.channel);
    pipeline->capture_channels.clear();
  }

  private: void change_profile_properties(const std::unique_ptr<Pipeline>& pipeline)
  {
    // get pipeline properties and use them to create the pipeline
    if (pipeline->camera->pipeline_type == "v4lfallback") {
      std::unique_ptr<v4lfallbackPipelineProperties> props = get_v4lfallback_pipeline_properties(this, pipeline->camera);
      set_v4lfallback_pipeline_properties(pipeline->gst_pipeline, props);
    } else if (pipeline->camera->pipeline_type == "h264software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 4);
      props->zoom = pipeline->zoom;
      props->zoom_longitude = pipeline->zoom_longitude;
      props->zoom_latitude = pipeline->zoom_latitude;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 4);
    } else if (pipeline->camera->pipeline_type == "h265software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 5);
      props->zoom = pipeline->zoom;
      props->zoom_longitude = pipeline->zoom_longitude;
      props->zoom_latitude = pipeline->zoom_latitude;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 5);
    } else if (pipeline->camera->pipeline_type == "h264passthrough") {
      std::unique_ptr<h264passthroughPipelineProperties> props = get_h264passthrough_pipeline_properties(this, pipeline->camera);
      set_h264passthrough_pipeline_properties(pipeline->gst_pipeline, props);
    } else if (pipeline->camera->pipeline_type == "rtsppassthrough") {
      std::unique_ptr<rtsppassthroughPipelineProperties> props = get_rtsppassthrough_pipeline_properties(this, pipeline->camera);
      set_rtsppassthrough_pipeline_properties(pipeline->gst_pipeline, props);
    } else if (pipeline->camera->pipeline_type == "vp8software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 8);
      props->zoom = pipeline->zoom;
      props->zoom_longitude = pipeline->zoom_longitude;
      props->zoom_latitude = pipeline->zoom_latitude;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 8);
    } else if (pipeline->camera->pipeline_type == "vp9software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 9);
      props->zoom = pipeline->zoom;
      props->zoom_longitude = pipeline->zoom_longitude;
      props->zoom_latitude = pipeline->zoom_latitude;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 9);
    }

    gst_bin_recalculate_latency(GST_BIN(pipeline->gst_pipeline));
  }

  private: void get_pipeline_type(const std::unique_ptr<Pipeline>& pipeline)
  {

    // Get pipeline type
    const std::string default_string = "v4lfallback";

    // Get serial first
    if (this->get_parameter<std::string>((std::string(PIPELINE_PREFIX) + "." + pipeline->camera->serial + ".pipeline_type").c_str(), pipeline->camera->pipeline_type)) return;

    if (!pipeline->camera->profile.empty()) {

      // Get type from serial
      if (this->get_parameter<std::string>((std::string(PROFILE_PREFIX) + "." + pipeline->camera->original_serial + "." + pipeline->camera->profile + ".pipeline_type").c_str(), pipeline->camera->pipeline_type)) return;

      // Get type from unknown
      if (this->get_parameter<std::string>((std::string(PROFILE_PREFIX) + "." + std::string(UNKNOWN_PROFILE_PREFIX) + "." + pipeline->camera->profile + ".pipeline_type").c_str(), pipeline->camera->pipeline_type)) return;
    }

    // Get default last
    if (this->get_parameter<std::string>((std::string(DEFAULT_PREFIX) + "." + pipeline->camera->original_serial + ".pipeline_type").c_str(), pipeline->camera->pipeline_type)) return;
    pipeline->camera->pipeline_type = default_string;
  }

  private: void topic_callback(const camera_msgs::msg::Cameras msg)
  {
    for (camera_msgs::msg::Camera camera : msg.cameras) {
      // Make the pipeline if it doesn't exist
      if (this->pipelines.find(camera.serial) == pipelines.end()) {
        std::unique_ptr<Pipeline> pipeline = std::make_unique<Pipeline>();
        pipeline->camera = std::make_unique<camera_msgs::msg::Camera>();
        pipeline->camera->serial = camera.serial;
        pipeline->camera->node = camera.node;
        pipeline->camera->original_serial = camera.original_serial;

        // Get pipeline
        get_profile(this, pipeline->camera);

        // Get pipeline_type
        this->get_pipeline_type(pipeline);
        this->start_pipeline(pipeline);
        
        bool autostart = false;
        this->get_parameter("autostart", autostart);

        // auto start if true
        if (autostart) {
          gst_element_set_state(pipeline->gst_pipeline, GST_STATE_PLAYING);
        }
        this->pipelines[camera.serial] = std::move(pipeline);
      }
    }
  }


  private: void operation_callback(
    const std::shared_ptr<camera_msgs::srv::CameraOperation::Request> request,
    std::shared_ptr<camera_msgs::srv::CameraOperation::Response> response,
    CameraState state)
  {
    response->success = true;
    switch (state) {
      case CameraState::START:
        for (std::string serial : request->serials) {
          if (this->pipelines.find(serial) != pipelines.end()) {
            std::unique_ptr<Pipeline>& pipeline = pipelines[serial];
            if (this->pipelines[serial]->gst_pipeline != nullptr) {
            // gstreamer play pipeline if paused
              RCLCPP_INFO(this->get_logger(), "%sResuming %s%s%s", C_QUIET, C_TITLE, serial.c_str(), C_RESET);

              // Turn on usb camera source
              GstElement *source_v4l = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "source_v4l");
              gst_element_set_state(source_v4l, GST_STATE_PLAYING);
              gst_object_unref(source_v4l);

              GstElement *source_valve = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "source_valve");
              g_object_set(source_valve, "drop", false, NULL);
              gst_object_unref(source_valve);
              gst_element_set_state(pipeline->gst_pipeline, GST_STATE_PLAYING);
            } else {
              // start pipeline if the gst bin doesn't exist yet
              this->get_pipeline_type(pipeline);
              this->start_pipeline(pipeline);
              gst_element_set_state(pipeline->gst_pipeline, GST_STATE_PLAYING);
            }
          } else {
          // otherwise report error
            RCLCPP_ERROR(this->get_logger(), "%sIssue with pipeline of: %s%s%s", C_QUIET, C_FAIL, serial.c_str(), C_RESET);
            response->success = false;
          }
        }
        break;
      case CameraState::STOP:
        for (std::string serial : request->serials) {
          if (this->pipelines.find(serial) != pipelines.end() && this->pipelines[serial]->gst_pipeline != nullptr) {
            std::unique_ptr<Pipeline>& pipeline = pipelines[serial];

            GstElement *source_valve = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "source_valve");
            g_object_set(source_valve, "drop", true, NULL);
            gst_object_unref(source_valve);
            gst_element_set_state(pipeline->gst_pipeline, GST_STATE_NULL);

            GstStateChangeReturn ret = gst_element_get_state(pipeline->gst_pipeline, nullptr, nullptr, GST_CLOCK_TIME_NONE);

            clear_capture_channels(pipeline);
            gst_object_unref(pipeline->gst_pipeline);
            pipeline->gst_pipeline = nullptr;

            RCLCPP_INFO(this->get_logger(), "%sStopping %s%s%s", C_QUIET, C_TITLE, serial.c_str(), C_RESET);
          } else {
            RCLCPP_INFO(this->get_logger(), "%sIssue with pipeline of: %s%s%s", C_QUIET, C_FAIL, serial.c_str(), C_RESET);
            response->success = false;
          }
        }
        break;
      case CameraState::PAUSE:
        for (std::string serial : request->serials) {
          if (this->pipelines.find(serial) != pipelines.end() && this->pipelines[serial]->gst_pipeline != nullptr) {
            std::unique_ptr<Pipeline>& pipeline = pipelines[serial];

            // Close source valve
            GstElement *source_valve = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "source_valve");
            g_object_set(source_valve, "drop", true, NULL);
            gst_object_unref(source_valve);
            gst_element_set_state(pipeline->gst_pipeline, GST_STATE_PAUSED);


            // Turn off usb camera source
            GstElement *source_v4l = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "source_v4l");
            gst_element_set_state(source_v4l, GST_STATE_READY);
            gst_object_unref(source_v4l);


            RCLCPP_INFO(this->get_logger(), "%sPausing %s%s%s", C_QUIET, C_TITLE, serial.c_str(), C_RESET);
          } else {
            RCLCPP_INFO(this->get_logger(), "%sIssue with pipeline of: %s%s%s", C_QUIET, C_FAIL, serial.c_str(), C_RESET);
            response->success = false;
          }
        }
        break;
    }
  }

  private: void capture_callback(
    const std::shared_ptr<camera_msgs::srv::CameraCapture::Request> request,
    std::shared_ptr<camera_msgs::srv::CameraCapture::Response> response)
  {
    response->success = false;

    std::string serial = request->serial;
    std::string id = request->id;
    auto it = this->pipelines.find(serial);
    if (it == pipelines.end() || !it->second->gst_pipeline) return;
    std::unique_ptr<Pipeline>& pipeline = it->second;

    GObject* target_channel = nullptr;
    {
      std::lock_guard<std::mutex> lock(pipeline->capture_channels_mutex);
      auto it = pipeline->capture_channels.find(id);
      if (it == pipeline->capture_channels.end() || !it->second.channel) {
        RCLCPP_ERROR(this->get_logger(),"%sNo capture channel for %s%s%s with id=%s%s",
          C_FAIL, C_TITLE, serial.c_str(), C_FAIL, id.c_str(), C_RESET);
        return;
      }
      target_channel = it->second.channel;
      g_object_ref(target_channel);
    }
    
    // Get the latest frame held in the capture sink
    GstSample* frame = nullptr;
    GstElement* capture_sink = gst_bin_get_by_name(GST_BIN(pipeline->gst_pipeline), "capture_sink");
    if (capture_sink) {
      g_object_get(capture_sink, "last-sample", &frame, NULL);
      gst_object_unref(capture_sink);
    }
    if (!frame) {
      RCLCPP_ERROR(this->get_logger(), "%s%s%s's pipeline has no capture frame%s", C_FAIL, serial.c_str(), C_QUIET, C_RESET);
      g_object_unref(target_channel);
      return;
    }

    // If frame is raw, convert to specified format before sending
    std::string mime = gst_structure_get_name(gst_caps_get_structure(gst_sample_get_caps(frame), 0));
    if (mime == "video/x-raw") {
      mime = pipeline->capture_mime;
      GstCaps* caps = gst_caps_from_string(mime.c_str());
      GError* err = nullptr;
      GstSample* encoded = gst_video_convert_sample(frame, caps, GST_SECOND, &err);
      gst_caps_unref(caps);
      gst_sample_unref(frame);
      if(!encoded) {
        RCLCPP_ERROR(this->get_logger(), "%sFailed to convert capture frame for %s%s%s%s%s%s", C_QUIET, C_FAIL, serial.c_str(), C_QUIET, err ? ":" : "", err ? err->message : "", C_RESET);
        if (err) g_error_free(err);
        g_object_unref(target_channel);
        return;
      }
      frame = encoded;
    }

    // Send frame size, mime, and data over the data channel
    GstBuffer* buffer = gst_sample_get_buffer(frame);
    GstMapInfo map;
    if (buffer && gst_buffer_map(buffer, &map, GST_MAP_READ)) {
      RCLCPP_DEBUG(this->get_logger(), "%sMapped frame size of capture for %s%s%s: %zu bytes %s", C_QUIET, C_TITLE, serial.c_str(), C_QUIET, map.size, C_RESET);

      // Save locally first in case of network issues
      save_capture(serial, mime, map.data, map.size);

      // Send byte count and mime
      std::string frame_header = "{\"num_bytes\": " + std::to_string(map.size) + ", \"mime\": \"" + mime + "\"}";
      g_signal_emit_by_name(target_channel, "send-string", frame_header.c_str());
      
      // Send the data in chunks
      const size_t chunk_size = 16 * 1024;
      for (size_t offset = 0; offset < map.size; offset += chunk_size) {
        GBytes* bytes = g_bytes_new(map.data + offset, std::min(chunk_size, map.size - offset));
        g_signal_emit_by_name(target_channel, "send-data", bytes);
        g_bytes_unref(bytes);
      }

      gst_buffer_unmap(buffer, &map);
      gst_sample_unref(frame);
      g_object_unref(target_channel);
    } else {
      RCLCPP_ERROR(this->get_logger(), "%sFailed to map capture buffer for %s%s%s%s", C_QUIET, C_FAIL, serial.c_str(), C_QUIET, C_RESET);
      gst_sample_unref(frame);
      g_object_unref(target_channel);
      return;
    }

    RCLCPP_INFO(this->get_logger(), "%sSent capture for %s%s%s as %s%s", C_QUIET, C_TITLE, serial.c_str(), C_QUIET, mime.c_str(), C_RESET);
    response->success = true;
  }

  private: void profile_callback(
    const std::shared_ptr<camera_msgs::srv::CameraProfileSelection::Request> request,
    std::shared_ptr<camera_msgs::srv::CameraProfileSelection::Response> response)
  {
    response->success = true;
    for (std::string serial : request->serials) { 
      if (this->pipelines.find(serial) != pipelines.end() && this->pipelines[serial]->gst_pipeline != nullptr) {
        std::unique_ptr<Pipeline>& pipeline = pipelines[serial];

        bool correct_camera = false;

        // From presets
        std::string task;
        if (this->get_parameter("task", task)) {
          if (this->get_parameter<std::string>((std::string(PRESET_PREFIX) + "." + task + "." + request->profile + "." + pipeline->camera->serial).c_str(), pipeline->camera->profile)){
            correct_camera = true;
          }
        }

        // Set directly
        if (!correct_camera) {
          std::string validate_profile;
          if (profiles.find(request->profile) != profiles.end()) {
            pipeline->camera->profile = request->profile;
          } else {
            RCLCPP_ERROR(this->get_logger(), "%sWrong profile %s%s%s given to pipeline of: %s%s%s", C_QUIET, C_FAIL, request->profile.c_str(), C_QUIET, C_FAIL, serial.c_str(), C_RESET);
            response->success = false;
            return;
          }
        }

        // Change a subset of properties that can be changed in runtime
        change_profile_properties(pipeline);

        response->success = true;

        // auto start if true
        RCLCPP_INFO(this->get_logger(), "%sApplied %s%s%s to profile: %s%s%s", C_QUIET, C_TITLE, pipeline->camera->serial.c_str(), C_QUIET, C_MODE, pipeline->camera->profile.c_str(), C_RESET);
      }
    }
  }

  private: void zoom_callback(
    const std::shared_ptr<camera_msgs::srv::CameraZoomSelection::Request> request,
    std::shared_ptr<camera_msgs::srv::CameraZoomSelection::Response> response)  
  {
    response->success = true;
    std::string serial = request->serial;
    auto it = this->pipelines.find(serial);
    if (it == pipelines.end() || !it->second || !it->second->gst_pipeline) {
      response->success = false;
      return;
    }
    
    std::unique_ptr<Pipeline>& pipeline = it->second;

    if (
        (pipeline->camera->pipeline_type != "h264software") &&
        (pipeline->camera->pipeline_type != "h265software") &&
        (pipeline->camera->pipeline_type != "vp8software") &&
        (pipeline->camera->pipeline_type != "vp9software")
      ) {
      response->success = false;
      return;
    }

    double new_zoom;

    if (request->zoom > 0) {
      new_zoom = pipeline->zoom * std::pow(2.0, request->zoom * 1.5);
    } else {
      new_zoom = pipeline->zoom * std::pow(2.0, request->zoom * 1.5);
    }

    new_zoom = std::clamp(new_zoom, 1.0, 64.0);
    
    // World coordinates currently under the cursor
    const double worldX = pipeline->zoom_longitude + request->zoom_longitude / pipeline->zoom;
    const double worldY = pipeline->zoom_latitude + request->zoom_latitude / pipeline->zoom;

    // Compute new centre so the same world point stays under the cursor
    double centreX = worldX - request->zoom_longitude / new_zoom;
    double centreY = worldY - request->zoom_latitude / new_zoom;

    // Clamp so the viewport never leaves the image
    const double limit = 1.0 - 1.0 / new_zoom;
    centreX = std::clamp(centreX, -limit, limit);
    centreY = std::clamp(centreY, -limit, limit);

    if (pipeline->camera->pipeline_type == "h264software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 4);
      pipeline->zoom = props->zoom = new_zoom;
      pipeline->zoom_longitude = props->zoom_longitude = (new_zoom == 1.0) ? 0.0 : centreX;
      pipeline->zoom_latitude = props->zoom_latitude = (new_zoom == 1.0) ? 0.0 : centreY;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 4);
    }

    else if (pipeline->camera->pipeline_type == "h265software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 5);
      pipeline->zoom = props->zoom = new_zoom;
      pipeline->zoom_longitude = props->zoom_longitude = (new_zoom == 1.0) ? 0.0 : centreX;
      pipeline->zoom_latitude = props->zoom_latitude = (new_zoom == 1.0) ? 0.0 : centreY;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 5);
    }

    else if (pipeline->camera->pipeline_type == "vp8software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 8);
      pipeline->zoom = props->zoom = new_zoom;
      pipeline->zoom_longitude = props->zoom_longitude = (new_zoom == 1.0) ? 0.0 : centreX;
      pipeline->zoom_latitude = props->zoom_latitude = (new_zoom == 1.0) ? 0.0 : centreY;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 8);
    }

    else if (pipeline->camera->pipeline_type == "vp9software") {
      std::unique_ptr<v4lsoftwarePipelineProperties> props = get_v4lsoftware_pipeline_properties(this, pipeline->camera, 9);
      pipeline->zoom = props->zoom = new_zoom;
      pipeline->zoom_longitude = props->zoom_longitude = (new_zoom == 1.0) ? 0.0 : centreX;
      pipeline->zoom_latitude = props->zoom_latitude = (new_zoom == 1.0) ? 0.0 : centreY;
      set_v4lsoftware_pipeline_properties(pipeline->gst_pipeline, props, 9);
    }

    RCLCPP_DEBUG(this->get_logger(), "%sApplied %s%.2f%sx zoom at: (%s%.2f %.2f%s) to %s%s%s", C_QUIET, C_TITLE, pipeline->zoom, C_QUIET, C_MODE, pipeline->zoom_longitude, pipeline->zoom_latitude, C_QUIET, C_MODE, serial.c_str(), C_RESET);

  }

  private: void stats_callback(
    const std::shared_ptr<camera_msgs::srv::GetCameraStreamStats::Request>,
    std::shared_ptr<camera_msgs::srv::GetCameraStreamStats::Response> response)  
  {
    /* TODO: convert this python into c++ (its not used for now anyway)
      result = {
        serial: self._camera_bins[serial].webrtc_stats
        for serial in (request.serials if request.serials else self._camera_bins.keys())
        if serial in self._camera_bins
      }
      response.result_json = json.dumps(result, indent=None if request.indent == 0 else request.indent)
    */
    response->result_json = "NOT IMPLEMENTED";
  }

  private: void ips_callback(
    const std::shared_ptr<camera_msgs::srv::GetIPList::Request>,
    std::shared_ptr<camera_msgs::srv::GetIPList::Response> response)  
  {
    /* TODO: Convert this python to c++ (its not used for now anyway)
      if_addrs = psutil.net_if_addrs()
      if_stats = psutil.net_if_stats()
      addresses = {
        interface: address
        for interface, addresses in if_addrs.items()
        if (
            address := next(
                (address.address for address in addresses if address.family == AddressFamily.AF_INET),
                None,
            )
        )
        is not None
      }

      def key(entry: tuple[str, str]) -> int:
        interface = entry[0]
        address = entry[1]
        flags = set(if_stats[interface].flags.split(","))
        if "loopback" in flags:  # Local
            return 0
        elif address.startswith("192.168.1"):  # Nova radios
            return 1
        elif address.startswith("192.168.0"):  # Nova Wi-Fi
            return 2
        else:  # Other
            return 3

      response.ips = [address for interface, address in sorted(addresses.items(), key=key)]
      return response
    */
   std::vector<std::string> ips;
   response->ips = ips;
  }
};

int main(int argc, char * argv[])
{
  gst_init(&argc, &argv);
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<CameraStreamer>());
  rclcpp::shutdown();
  return 0;
}

