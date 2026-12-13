Shader "Lumera/Character"
{
    Properties
    {
        _MainTex ("Diffuse", 2D) = "white" {}
        _Color ("Tint", Color) = (1, 1, 1, 1)
        [Header(Echo rim)]
        _RimColor ("Rim Color", Color) = (0.55, 0.85, 1, 1)
        _RimStrength ("Rim Strength", Range(0, 2)) = 0.8
        _RimWidth ("Rim Width (px)", Range(0.5, 3)) = 1.2
        _HaloStrength ("Outer Halo", Range(0, 1)) = 0.35
        _Pulse ("Pulse Speed", Float) = 2.2
        _Outline ("Rim Amount", Range(0, 1)) = 0
        [Header(Hit flash)]
        _FlashColor ("Flash Color", Color) = (1, 1, 1, 1)
        _Flash ("Flash", Range(0, 1)) = 0
    }
    Pipeline 2D
    Blend Alpha

    GLSLPROGRAM
    // Lumera's character look: lit by the 2D lights like URP's Sprite-Lit-Default, plus an "Echo" rim drawn
    // after lighting (it glows in dark rooms), a thin halo outside the silhouette and a white hit flash
    // (_Flash, set per renderer by ActorView through a MaterialPropertyBlock). The rim and halo show only as much
    // as _Outline (0 out of combat; ActorView raises it in combat / when the ultimate is ready).
    uniform sampler2D _ShapeLightTexture0;
    uniform sampler2D _ShapeLightTexture1;
    uniform sampler2D _ShapeLightTexture2;
    uniform sampler2D _ShapeLightTexture3;
    uniform vec4 _ShapeLightParams;
    uniform vec4 _ShapeLightLayers0;
    uniform vec4 _ShapeLightLayers1;
    uniform vec4 _ShapeLightLayers2;
    uniform vec4 _ShapeLightLayers3;
    uniform vec4 _ShapeLightLayout;

    // Sprite-Lit-Default's light lookup (no mask texture: masked styles read 1).
    vec3 lit2D(vec3 color) {
        if (_ShapeLightParams.w < 0.5) return color;
        int li = int(clamp(pia_SortingLayer, 0.0, 15.0) + 0.5);
        vec4 row = li < 4 ? _ShapeLightLayers0 : li < 8 ? _ShapeLightLayers1 : li < 12 ? _ShapeLightLayers2 : _ShapeLightLayers3;
        float e = row[li % 4];
        float band = floor(e / 16.0 + 0.001);
        float bits = e - band * 16.0;
        bool s0 = mod(bits, 2.0) >= 1.0, s1 = mod(floor(bits / 2.0), 2.0) >= 1.0;
        bool s2 = mod(floor(bits / 4.0), 2.0) >= 1.0, s3 = bits >= 8.0;
        vec2 p = vTargetUV;
        p.y = (band + p.y) * _ShapeLightLayout.y;
        float k = _ShapeLightParams.z;
        vec3 modulate = vec3(0.0), additive = vec3(0.0);
        if (s0) modulate += texture(_ShapeLightTexture0, p).rgb * k;
        if (s1) additive += texture(_ShapeLightTexture1, p).rgb * k;
        if (s2) modulate += texture(_ShapeLightTexture2, p).rgb * k;
        if (s3) additive += texture(_ShapeLightTexture3, p).rgb * k;
        if (!s0 && !s2) modulate = vec3(1.0);
        return color * modulate + additive;
    }

    // alpha of the 8 neighbours at `r` texels: (smallest, largest)
    vec2 neighbourAlpha(vec2 uv, float r) {
        vec2 d = _MainTex_TexelSize.xy * r;
        float lo = 1.0, hi = 0.0;
        for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.785398;
            float s = mainTex(uv + vec2(cos(a), sin(a)) * d).a;
            lo = min(lo, s);
            hi = max(hi, s);
        }
        return vec2(lo, hi);
    }

    vec4 frag(vec2 uv) {
        vec4 c = mainTex(uv) * _Color;
        vec2 n = neighbourAlpha(uv, _RimWidth);
        float pulse = 0.82 + 0.18 * sin(_Time.y * _Pulse);
        if (c.a < 0.02) {
            if (_Outline <= 0.001) return vec4(0.0);
            // outside the silhouette: a soft halo where a neighbour is opaque
            float halo = n.y * _HaloStrength * pulse * _Outline;
            return vec4(_RimColor.rgb, halo * 0.6);
        }
        vec3 rgb = lit2D(c.rgb);
        // inside, near the edge: the rim (unlit, so it reads in the dark)
        float edge = clamp(1.0 - n.x, 0.0, 1.0);
        rgb += _RimColor.rgb * edge * _RimStrength * pulse * _Outline;
        rgb = mix(rgb, _FlashColor.rgb, clamp(_Flash, 0.0, 1.0));
        return vec4(rgb, c.a);
    }
    ENDGLSL
}
