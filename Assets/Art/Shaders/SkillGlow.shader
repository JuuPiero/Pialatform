Shader "Lumera/Skill Glow"
{
    Properties
    {
        _MainTex ("Sprite", 2D) = "white" {}
        _GlowColor ("Glow Color", Color) = (0.6, 1, 0.85, 1)
        _CoreColor ("Core Color", Color) = (1, 1, 1, 1)
        _Intensity ("Intensity", Range(0, 3)) = 1.4
        _GlowSize ("Glow Size (px)", Range(0, 8)) = 3
        _GlowStrength ("Glow Strength", Range(0, 2)) = 0.9
        _Shimmer ("Shimmer", Range(0, 1)) = 0.35
        _ShimmerSpeed ("Shimmer Speed", Float) = 9
    }
    Pipeline 2D
    Blend Additive
    // platforms that can't run the program (the 3DS PICA): drawn as a plain sprite
    Fallback "Sprites/Additive"

    GLSLPROGRAM
    // Skill / ultimate / hit effects: drawn additively and unlit. The sprite's bright parts turn white-hot
    // (_CoreColor), the rest takes the element's _GlowColor; a halo spreads _GlowSize texels around the
    // shape and a moving shimmer band runs across it. URP's bloom picks the bright result up.
    float haloAt(vec2 uv, float r) {
        vec2 d = _MainTex_TexelSize.xy * r;
        float sum = 0.0;
        for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.785398 + 0.39;
            vec2 o = vec2(cos(a), sin(a)) * d;
            sum += mainTex(uv + o).a + mainTex(uv + o * 0.5).a;
        }
        return sum / 16.0;
    }

    vec4 frag(vec2 uv) {
        vec4 c = mainTex(uv);
        float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        float halo = haloAt(uv, _GlowSize) * (1.0 - c.a);
        float band = 0.5 + 0.5 * sin(_Time.y * _ShimmerSpeed - (uv.x + uv.y * 0.6) * 14.0);
        float shimmer = 1.0 - _Shimmer + _Shimmer * 2.0 * band;
        vec3 core = mix(_GlowColor.rgb * lum * 1.6, _CoreColor.rgb, smoothstep(0.55, 0.95, lum));
        vec3 rgb = core * c.a * _Intensity * shimmer + _GlowColor.rgb * halo * _GlowStrength;
        float a = clamp(c.a + halo * _GlowStrength, 0.0, 1.0);
        // additive: alpha only scales the color (premultiplied by the engine)
        return vec4(rgb / max(a, 0.001), a);
    }
    ENDGLSL
}
