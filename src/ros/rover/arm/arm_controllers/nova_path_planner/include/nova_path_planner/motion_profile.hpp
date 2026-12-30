#ifndef NOVA_PATH_PLANNER__MOTION_PROFILE_HPP_
#define NOVA_PATH_PLANNER__MOTION_PROFILE_HPP_

#include <algorithm>
#include <cmath>
#include <vector>

namespace nova_path_planner
{
/**
 * Timing of a point-to-point move.
 */
struct MotionProfile
{
  enum class Easing
  {
    Smoothstep,
    //TODO: maybe add better easing functions like trapezoidal
  };

  Easing easing;
  double duration;

  double ease(const double time_fraction) const noexcept
  {
    const double x = std::clamp(time_fraction, 0.0, 1.0);
    switch (easing) {
      case Easing::Smoothstep:
        return x * x * (3.0 - 2.0 * x);
    }
    return x;
  }

  /// How much faster than its average velocity the easing moves at its peak
  static constexpr double peak_to_average_velocity(const Easing easing) noexcept
  {
    switch (easing) {
      case Easing::Smoothstep:
        return 1.5;
    }
    return 1.0;
  }
};


inline std::vector<double> sample_progress(const MotionProfile & motion_profile, const double frequency)
{
  const int point_count = std::max(2, static_cast<int>(std::ceil(motion_profile.duration * frequency)) + 1);
  const int point_count_minus_one = point_count - 1;

  // one path progress value per tick, going from 0 (start) to 1 (goal)
  std::vector<double> progress_samples(point_count);
  for (int i = 0; i < point_count; ++i) {
    progress_samples[i] = motion_profile.ease(static_cast<double>(i) / static_cast<double>(point_count_minus_one));
  }
  return progress_samples;
}
}  // namespace nova_path_planner

#endif  // NOVA_PATH_PLANNER__MOTION_PROFILE_HPP_
