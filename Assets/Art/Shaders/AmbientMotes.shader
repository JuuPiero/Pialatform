Shader "Lumera/Ambient Motes"
{
    Properties
    {
        _MainTex ("Quad", 2D) = "white" {}
        _View ("View Rect (x, y, w, h, world)", Vector) = (0, 0, 20, 12)
        _Parallax ("Parallax (0 = world, 1 = glued to the camera)", Float) = 0.3
        _CellSize ("Cell Size (world units per mote cell)", Float) = 2.2
        _Density ("Density (share of cells with a mote)", Range(0, 1)) = 0.45
        _Size ("Mote Radius (pixels)", Float) = 1.6
        _Seed ("Seed", Float) = 0
        _ColorA ("Color A", Color) = (0.55, 1, 0.75, 1)
        _ColorB ("Color B", Color) = (0.45, 0.85, 1, 1)
        _Intensity ("Intensity", Range(0, 4)) = 1
        _PixelsPerUnit ("Pixels Per Unit", Float) = 16
    }
    Pipeline 2D
    Blend Additive
    // platforms that can't run the program (the 3DS PICA): not drawn (procedural, no art)
    Fallback Off

    GLSLPROGRAM
    // Drifting spores / fireflies of a region, drawn on one quad that AmbientMotes keeps over the view (_View = the
    // world rect it covers). Motes live in a grid of cells scrolled by the camera × (1 - _Parallax), so a layer seems
    // to lie at some depth; each cell holds at most one mote that wanders around its centre, pulses and fades in / out
    // on its own clock. Snapped to the pixel grid: round pixel-art dots with a soft halo.
    vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))) + _Seed * 17.13;
        return fract(sin(p) * 43758.5453);
    }

    vec4 frag(vec2 uv) {
        float ppu = max(_PixelsPerUnit, 1.0);
        vec2 world = _View.xy + uv * _View.zw;
        world = (floor(world * ppu) + 0.5) / ppu;
        // layer space: the camera (view centre) moves it by (1 - parallax)
        vec2 centre = _View.xy + _View.zw * 0.5;
        vec2 p = world - centre * _Parallax;
        float t = _Time.y;
        // slow upward drift of the whole layer
        p.y -= t * 0.12;
        float cs = max(_CellSize, 0.1);
        vec2 cell = floor(p / cs);
        float glow = 0.0;
        float mixAB = 0.0;
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                vec2 c = cell + vec2(float(i), float(j));
                vec2 h = hash2(c);
                if (h.x > _Density) continue;
                vec2 h2 = hash2(c + 41.7);
                // wander: two slow sines per axis, phase per mote
                vec2 off = vec2(sin(t * (0.3 + h2.x * 0.4) + h.y * 6.28), cos(t * (0.25 + h2.y * 0.35) + h.x * 6.28)) * 0.35;
                vec2 pos = (c + 0.5 + (h2 - 0.5) * 0.4 + off) * cs;
                float d = length(p - pos) * ppu;
                // own life: fade in, glow, fade out, rest
                float life = fract(t * (0.08 + h.y * 0.07) + h2.x);
                float on = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.55, 0.75, life));
                float pulse = 0.65 + 0.35 * sin(t * (2.0 + h2.y * 3.0) + h.x * 20.0);
                float r = _Size * (0.7 + h2.y * 0.6);
                float core = step(d, r);
                float halo = exp(-d * d / (r * r * 9.0)) * 0.35;
                float g = (core + halo) * on * pulse;
                if (g > glow) mixAB = h2.x;
                glow = max(glow, g);
            }
        }
        // fade near the quad's border
        vec2 e = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(1.0), vec2(0.96), uv);
        float a = clamp(glow * _Intensity * e.x * e.y, 0.0, 1.0);
        vec3 rgb = mix(_ColorA.rgb, _ColorB.rgb, step(0.5, mixAB));
        return vec4(mix(rgb, vec3(1.0), step(0.95, a) * 0.5), a);
    }
    ENDGLSL
}
