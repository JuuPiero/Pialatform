Shader "Lumera/World Fx"
{
    Properties
    {
        _MainTex ("Quad", 2D) = "white" {}
        _Mode ("Mode (0 splash, 1 pillar, 2 shockwave, 3 sparkle)", Float) = 0
        _Progress ("Progress", Range(0, 1)) = 0
        _Seed ("Seed", Float) = 0
        _Core ("Core Color", Color) = (1, 1, 1, 1)
        _Intensity ("Intensity", Range(0, 4)) = 1.6
    }
    Pipeline 2D
    Blend Additive
    // platforms that can't run the program (the 3DS PICA): not drawn (procedural, no art)
    Fallback Off

    GLSLPROGRAM
    // Procedural one-shot effects of the world (no sprite art: the quad's uv is the canvas). ShaderFx sets _Mode /
    // _Progress (0 → 1 over the effect's life) / _Seed / _Core (its color) per instance through a property block.
    // Additive: URP's bloom picks up the bright cores.
    float hash(float n) { return fract(sin(n * 12.9898 + _Seed * 78.233) * 43758.5453); }

    // a soft dot of radius r at c
    float dot2(vec2 p, vec2 c, float r) {
        float d = length(p - c) / r;
        return exp(-d * d * 2.5);
    }

    // thin ring of radius r and width w
    float ring(float d, float r, float w) {
        float x = (d - r) / w;
        return exp(-x * x);
    }

    // 4-point star flare
    float star(vec2 p, float size) {
        vec2 a = abs(p) / size;
        float cross = exp(-a.x * 18.0) * exp(-a.y * 1.6) + exp(-a.y * 18.0) * exp(-a.x * 1.6);
        return cross + exp(-dot(a, a) * 6.0) * 1.2;
    }

    // water: an elliptic ripple on the surface (y = -0.55) and droplets thrown up in arcs
    float splash(vec2 p, float t) {
        vec2 q = vec2(p.x, (p.y + 0.55) * 3.2);
        float d = length(q);
        float v = ring(d, t * 0.95, 0.05 + 0.05 * t) * (1.0 - t) * 1.3;
        v += ring(d, t * 0.6, 0.04) * (1.0 - t) * 0.7;
        for (int i = 0; i < 9; i++) {
            float fi = float(i);
            float dir = (hash(fi) - 0.5) * 1.6;
            float up = 1.3 + hash(fi + 17.0) * 1.1;
            float tt = t * 1.25;
            vec2 c = vec2(dir * tt, -0.55 + up * tt - 2.3 * tt * tt);
            float alive = step(tt, 1.0) * step(-0.6, c.y);
            v += dot2(p, c, 0.045 + 0.02 * hash(fi + 5.0)) * alive * (1.0 - t) * 1.4;
        }
        return v;
    }

    // waypoint: a beam rising from the base (y = -1) that narrows away, a ground ring and climbing motes
    float pillar(vec2 p, float t) {
        float h = (p.y + 1.0) * 0.5;
        float grow = smoothstep(0.0, 0.25, t);
        float width = 0.12 * (1.0 - t * 0.7) * (1.0 - h * 0.6);
        float beam = exp(-pow(p.x / max(width, 0.01), 2.0)) * step(h, grow) * (1.0 - h) * (1.0 - smoothstep(0.55, 1.0, t));
        beam += exp(-pow(p.x / max(width * 3.5, 0.01), 2.0)) * 0.18 * (1.0 - h) * (1.0 - t);
        vec2 base = vec2(p.x, (p.y + 0.92) * 5.0);
        float rings = ring(length(base), t * 1.1, 0.08) * (1.0 - t) * 1.2;
        float motes = 0.0;
        for (int i = 0; i < 12; i++) {
            float fi = float(i);
            float x = (hash(fi) - 0.5) * 0.9;
            float speed = 0.6 + hash(fi + 3.0) * 0.9;
            float y = -1.0 + fract(t * speed + hash(fi + 9.0)) * 2.0 * t;
            float tw = 0.5 + 0.5 * sin(_Time.y * 9.0 + fi * 2.1);
            motes += dot2(p, vec2(x + sin(y * 4.0 + fi) * 0.05, y), 0.035) * tw * (1.0 - t);
        }
        return beam * 0.75 + rings + motes * 1.3;
    }

    // gate: a wide flat shockwave and sparks bouncing outwards along the floor (y = -0.8)
    float shockwave(vec2 p, float t) {
        vec2 q = vec2(p.x, (p.y + 0.8) * 4.0);
        float d = length(q);
        float v = ring(d, t * 1.05, 0.06 + 0.12 * t) * (1.0 - t) * 1.2;
        v += exp(-d * d * 8.0) * (1.0 - smoothstep(0.0, 0.35, t)) * 1.5;
        for (int i = 0; i < 14; i++) {
            float fi = float(i);
            float side = hash(fi) < 0.5 ? -1.0 : 1.0;
            float sp = 0.4 + hash(fi + 2.0) * 0.6;
            float bounce = abs(sin(t * (5.0 + hash(fi + 4.0) * 4.0))) * (1.0 - t) * 0.35 * hash(fi + 6.0);
            vec2 c = vec2(side * sp * t, -0.8 + bounce);
            v += dot2(p, c, 0.03) * (1.0 - t) * 1.6;
        }
        return v;
    }

    // pickup: a 4-point flare that pops and spins down, with a burst of radial streaks
    float sparkle(vec2 p, float t) {
        float a = t * 2.0;
        mat2 r = mat2(cos(a), -sin(a), sin(a), cos(a));
        float pop = sin(min(t * 2.2, 1.0) * 3.14159);
        float v = star(r * p, 0.55 * pop + 0.05) * (1.0 - t);
        float d = length(p);
        float ang = atan(p.y, p.x);
        for (int i = 0; i < 8; i++) {
            float fi = float(i);
            float ai = fi * 0.785398 + hash(fi) * 0.3;
            float da = abs(mod(ang - ai + 3.14159, 6.28318) - 3.14159);
            float head = t * 0.95;
            float streak = exp(-da * da * 400.0 * d) * smoothstep(head - 0.35, head, d) * step(d, head);
            v += streak * (1.0 - t) * 1.2;
        }
        return v;
    }

    vec4 frag(vec2 uv) {
        vec2 p = uv * 2.0 - 1.0;
        float t = clamp(_Progress, 0.0, 1.0);
        float v;
        if (_Mode < 0.5) v = splash(p, t);
        else if (_Mode < 1.5) v = pillar(p, t);
        else if (_Mode < 2.5) v = shockwave(p, t);
        else v = sparkle(p, t);
        // fade towards the quad's border so nothing is clipped hard
        vec2 e = smoothstep(vec2(1.0), vec2(0.85), abs(p));
        v *= e.x * e.y * _Intensity;
        float a = clamp(v, 0.0, 1.0);
        // the effect color (_Core, per instance), white-hot where dense
        vec3 rgb = mix(_Core.rgb, vec3(1.0), smoothstep(1.2, 3.0, v));
        return vec4(rgb, a);
    }
    ENDGLSL
}
