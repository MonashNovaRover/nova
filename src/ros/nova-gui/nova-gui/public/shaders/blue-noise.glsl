// Blue Noise Dithering
// Single pass, designed for realtime video.
//
//!HOOK SCALED
//!BIND HOOKED
//!BIND blue_noise
//!DESC blue-noise-dither

#define DITHER_STRENGTH 0.5

#define NOISE_SHIFT_X 0.754877666
#define NOISE_SHIFT_Y 0.569840296

uniform float random;

vec4 hook()
{
    vec4 color = HOOKED_texOff(0);

    // Screen-space coordinates.
    vec2 noiseSize = vec2(64.0, 64.0);

    vec2 noiseUV = mod(
        gl_FragCoord.xy,
        noiseSize
    ) / noiseSize;

    // Random deterministic offset
    vec2 temporalOffset = fract(
        vec2(
            random * NOISE_SHIFT_X,
            random * NOISE_SHIFT_Y
        )
    );

    // Shift the noise pattern over time
    noiseUV = fract(noiseUV + temporalOffset);

    // Independent RGB blue-noise values
    vec3 noise = texture(
        blue_noise,
        noiseUV
    ).rgb;

    // Center noise around zero
    noise -= 0.5;


    // Add sub-quantization noise
    // 0.5 = half an 8-bit code value
    color.rgb += noise * (DITHER_STRENGTH / 255.0);

    return color;
}
