Shader "Lumera/Water Sheen"
{
    Properties
    {
        _MainTex ("Quad", 2D) = "white" {}
        _Rect ("World Rect (x, y, w, h)", Vector) = (0, 0, 1, 1)
        _Depth ("Depth of the top edge (tiles below the surface)", Float) = 0
        _Surface ("Top edge is the surface", Float) = 0
        _Tint ("Tint", Color) = (0.55, 0.95, 1, 1)
        _Caustics ("Caustics", Range(0, 2)) = 0.4
        _Line ("Surface Line", Range(0, 3)) = 1.2
        _PixelsPerUnit ("Pixels Per Unit", Float) = 16
    }
    Pipeline 2D
    Blend Additive
    // platforms that can't run the program (the 3DS PICA): not drawn (procedural, no art)
    Fallback Off

    GLSLPROGRAM
    // Light on the water, drawn over the water tiles by LevelView: one quad per horizontal run of water cells. The
    // pattern is computed in world space (_Rect = the quad's world rect) so neighbouring quads join without seams,
    // snapped to the tileset's pixel grid so it stays pixel art. Caustics fade with depth below the surface; runs
    // whose top edge is the surface get a wavy bright line with glints drifting along it.

    // caustic net: the max of three rotated, moving sine fields, sharpened into thin bright ridges
    float caustic(vec2 p, float t) {
        float v = 0.0;
        vec2 q = p;
        for (int i = 0; i < 3; i++) {
            float fi = float(i);
            q = mat2(0.8, -0.6, 0.6, 0.8) * q + vec2(t * (0.35 + fi * 0.12), t * 0.21);
            v += abs(sin(q.x * 1.7 + sin(q.y * 1.3 + t + fi)) * sin(q.y * 1.9 + sin(q.x * 1.1 - t * 0.8)));
        }
        v /= 3.0;
        return pow(1.0 - v, 6.0);
    }

    float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

    vec4 frag(vec2 uv) {
        float ppu = max(_PixelsPerUnit, 1.0);
        vec2 w = _Rect.xy + uv * _Rect.zw;
        w = (floor(w * ppu) + 0.5) / ppu;
        float t = _Time.y;
        float top = _Rect.y + _Rect.w;
        // depth below the water surface, in tiles
        float depth = _Depth + (top - w.y);

        float v = caustic(w * 1.6, t * 0.9) * _Caustics * exp(-depth * 0.45);

        if (_Surface > 0.5) {
            float wave = sin(w.x * 2.1 + t * 1.8) * 0.045 + sin(w.x * 5.3 - t * 2.6) * 0.02;
            float d = (top - 0.14 + wave) - w.y;
            float line = exp(-d * d * 900.0) * _Line;
            // glints: short sparks sliding along the line
            float cell = floor(w.x * 0.8);
            float slide = fract(t * (0.15 + hash(cell) * 0.2) + hash(cell + 7.0));
            float gx = (cell + slide) / 0.8;
            float glint = exp(-pow((w.x - gx) * 6.0, 2.0)) * exp(-d * d * 500.0) * (0.5 + 0.5 * sin(t * 6.0 + cell * 3.1));
            // a soft lighter band just under the surface
            float band = smoothstep(0.45, 0.0, d) * step(0.0, d) * 0.18;
            v += line + glint * 1.4 + band;
        }
        v = floor(v * 6.0 + 0.35) / 6.0; // a few levels: pixel-art banding
        float a = clamp(v, 0.0, 1.0);
        return vec4(_Tint.rgb, a);
    }
    ENDGLSL
}
