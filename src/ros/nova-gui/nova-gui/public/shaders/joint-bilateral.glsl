
//!DESC Joint Bilateral Chroma
//!HOOK SCALED
//!BIND HOOKED

#define SPATIAL_SIGMA 1.0
#define LUMA_SIGMA 0.04

#define sqr(x) ((x) * (x))

vec3 rgbToYUV(vec3 rgb)
{
    float Y = dot(rgb, vec3(0.2126, 0.7152, 0.0722));

    float U = (rgb.b - Y) / 1.8556;
    float V = (rgb.r - Y) / 1.5748;

    return vec3(Y, U, V);
}

vec3 yuvToRGB(vec3 yuv)
{
    float Y = yuv.x;
    float U = yuv.y;
    float V = yuv.z;

    return vec3(
        Y + 1.5748 * V,
        Y - 0.1873 * U - 0.4681 * V,
        Y + 1.8556 * U
    );
}

vec4 hook()
{
    vec2 uv = HOOKED_pos;

    vec2 texel = HOOKED_pt;

    vec3 center = rgbToYUV(HOOKED_tex(uv).rgb);

    vec2 chromaSum = vec2(0.0);
    float weightSum = 0.0;

    for (int y = -1; y <= 1; y++)
    {
        for (int x = -1; x <= 1; x++)
        {
            vec2 offset = vec2(float(x), float(y));

            vec3 sampleColor = rgbToYUV(
                HOOKED_tex(uv + offset * texel).rgb
            );

            float spatialDistance = dot(offset, offset);
            float lumaDifference = sampleColor.x - center.x;

            float spatialWeight = exp(
                -spatialDistance / (2.0 * sqr(SPATIAL_SIGMA))
            );

            float lumaWeight = exp(
                -sqr(lumaDifference) / (2.0 * sqr(LUMA_SIGMA))
            );

            float weight = spatialWeight * lumaWeight;

            chromaSum += sampleColor.yz * weight;
            weightSum += weight;
        }
    }

    vec2 chroma = chromaSum / max(weightSum, 0.00001);

    vec3 result = yuvToRGB(vec3(center.x, chroma));

    return vec4(result, 1.0);
}
