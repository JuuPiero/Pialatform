Shader "Lumera/World Fx"
{
    Properties
    {
        _MainTex ("Quad", 2D) = "white" {}
        _Mode ("Mode (0 splash, 1 pillar, 2 shockwave, 3 sparkle, 4 slash, 5 impact, 6 soul, 7 nova)", Float) = 0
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

    // melee swing: a crescent swept top → bottom around a centre behind the blade (x = -0.55), brightest at the
    // head and on the outer edge, the trail thinning behind it (the quad is mirrored for left-facing attacks)
    float slash(vec2 p, float t) {
        vec2 q = p - vec2(-0.55, 0.0);
        float d = length(q);
        float ang = atan(q.y, q.x);
        float swing = 1.0 - pow(1.0 - min(t * 2.4, 1.0), 3.0);
        float head = mix(1.25, -1.25, swing);
        float behind = ang - head;
        float along = clamp(behind / 1.7, 0.0, 1.0);
        float trail = step(-0.08, behind) * step(behind, 1.7) * (1.0 - along);
        float r = 1.0;
        float w = 0.05 + 0.15 * (1.0 - along);
        float x = (d - r) / w;
        float band = exp(-x * x) * trail;
        float y = (d - r - w * 0.55) / (w * 0.3);
        float edge = exp(-y * y) * trail;
        float sparkHead = exp(-dot(p - vec2(-0.55 + cos(head), sin(head)), p - vec2(-0.55 + cos(head), sin(head))) * 60.0) * step(t, 0.45);
        float fade = 1.0 - smoothstep(0.35, 1.0, t);
        return (band * 1.3 + edge * 1.6 + sparkHead * 2.0) * fade;
    }

    // a hit: a white-hot flash, a quick ring and a few rays of random angle
    float impact(vec2 p, float t) {
        float d = length(p);
        float v = exp(-d * d * 16.0) * (1.0 - smoothstep(0.0, 0.45, t)) * 2.2;
        v += ring(d, 0.12 + t * 0.7, 0.04 + 0.05 * t) * (1.0 - t) * 1.1;
        float ang = atan(p.y, p.x);
        for (int i = 0; i < 6; i++) {
            float fi = float(i);
            float ai = hash(fi) * 6.28318;
            float da = abs(mod(ang - ai + 3.14159, 6.28318) - 3.14159);
            float reach = 0.25 + 0.7 * sqrt(t) * (0.6 + 0.4 * hash(fi + 7.0));
            float ray = exp(-da * da * 260.0 * (d + 0.08)) * step(d, reach) * smoothstep(reach - 0.6, reach, d);
            v += ray * (1.0 - t) * 1.5;
        }
        return v;
    }

    // a defeated enemy: the core collapses, a ring escapes and wisps rise and sway
    float soul(vec2 p, float t) {
        float d = length(p + vec2(0.0, 0.35));
        float v = exp(-d * d * 9.0 / (0.15 + 0.6 * (1.0 - t))) * (1.0 - smoothstep(0.0, 0.5, t)) * 1.6;
        v += ring(d, t * 0.8, 0.05) * (1.0 - t) * 0.9;
        for (int i = 0; i < 14; i++) {
            float fi = float(i);
            float x0 = (hash(fi) - 0.5) * 0.7;
            float speed = 0.7 + hash(fi + 3.0) * 0.8;
            float tt = t * speed;
            float y = -0.35 + tt * 1.25;
            float x = x0 * (1.0 + tt) + sin(tt * 7.0 + fi * 1.7) * 0.07;
            float r = 0.05 * (1.0 - tt * 0.6) + 0.015;
            v += dot2(p, vec2(x, y), r) * (1.0 - t) * 1.4;
        }
        return v;
    }

    // ultimate: a bright expanding ring with an echo and a fading core
    float nova(vec2 p, float t) {
        float d = length(p);
        float e = 1.0 - pow(1.0 - t, 3.0);
        float v = ring(d, e * 0.92, 0.03 + 0.07 * t) * (1.0 - t) * 1.8;
        v += ring(d, e * 0.7, 0.02 + 0.05 * t) * (1.0 - t) * 0.8;
        v += exp(-d * d * 10.0) * (1.0 - smoothstep(0.0, 0.3, t)) * 2.0;
        return v;
    }

    // an attack wind-up: a four-point flare that pops, turns a little and fades (red = can't be parried)
    float glint(vec2 p, float t) {
        float pop = sin(min(t * 1.6, 1.0) * 3.14159);
        float a = t * 0.8;
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
        float sx = exp(-q.y * q.y * 900.0) * exp(-abs(q.x) * 3.2);
        float sy = exp(-q.x * q.x * 900.0) * exp(-abs(q.y) * 3.2);
        float diag = exp(-pow(abs(q.x) - abs(q.y), 2.0) * 1400.0) * exp(-length(q) * 7.0) * 0.6;
        float core = exp(-dot(p, p) * 60.0);
        return (sx + sy + diag) * pop * 1.6 + core * pop * 2.0;
    }

    // a blocked hit: a curved ward plate on the +x side, shimmering hex cells, flaring then fading
    float ward(vec2 p, float t) {
        vec2 q = p - vec2(-0.9, 0.0);
        float d = length(q);
        float ang = atan(q.y, q.x);
        float r = 1.25 + 0.08 * t;
        float span = smoothstep(1.05, 0.7, abs(ang));
        float plate = exp(-pow((d - r) / 0.09, 2.0)) * span;
        // hex-ish cells along the plate
        vec2 c = vec2(ang * 6.0, (d - r) * 18.0);
        vec2 f = abs(fract(c) - 0.5);
        float cell = smoothstep(0.42, 0.5, max(f.x, f.y)) * exp(-pow((d - r) / 0.16, 2.0)) * span;
        float flare = 1.0 - smoothstep(0.0, 0.35, t);
        float fade = 1.0 - smoothstep(0.25, 1.0, t);
        return (plate * 1.6 + cell * 0.9) * fade + plate * flare * 1.5;
    }

    // a parry: two blades crossing (an X of light), a hard ring and sparks thrown out
    float clash(vec2 p, float t) {
        float d = length(p);
        float flash = 1.0 - smoothstep(0.0, 0.3, t);
        vec2 q = abs(mat2(0.7071, -0.7071, 0.7071, 0.7071) * p);
        float x = (exp(-q.y * q.y * 700.0) * exp(-q.x * 2.4) + exp(-q.x * q.x * 700.0) * exp(-q.y * 2.4)) * flash * 2.2;
        float v = x + exp(-d * d * 30.0) * flash * 3.0;
        float e = 1.0 - pow(1.0 - t, 2.5);
        v += ring(d, 0.1 + e * 0.85, 0.015 + 0.03 * t) * (1.0 - t) * 2.0;
        for (int i = 0; i < 12; i++) {
            float fi = float(i);
            float ai = hash(fi) * 6.28318;
            float sp = 0.55 + hash(fi + 5.0) * 0.45;
            vec2 at = vec2(cos(ai), sin(ai)) * e * sp - vec2(0.0, t * t * 0.35);
            v += dot2(p, at, 0.035 * (1.0 - t) + 0.008) * (1.0 - t) * 1.6;
        }
        return v;
    }

    // charging: motes drawn into the centre along spirals, a ring tightening, the core growing
    float gather(vec2 p, float t) {
        float d = length(p);
        float v = exp(-d * d * (40.0 - 30.0 * t)) * t * 1.6;
        v += ring(d, 0.95 - 0.8 * t, 0.025) * (0.3 + 0.7 * t) * 0.9;
        for (int i = 0; i < 10; i++) {
            float fi = float(i);
            float ph = fract(t * 1.6 + hash(fi));
            float rr = 0.95 * (1.0 - ph);
            float ai = hash(fi + 11.0) * 6.28318 + ph * 2.5;
            v += dot2(p, vec2(cos(ai), sin(ai)) * rr, 0.03 + 0.02 * ph) * ph * 1.4;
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
        else if (_Mode < 3.5) v = sparkle(p, t);
        else if (_Mode < 4.5) v = slash(p, t);
        else if (_Mode < 5.5) v = impact(p, t);
        else if (_Mode < 6.5) v = soul(p, t);
        else if (_Mode < 7.5) v = nova(p, t);
        else if (_Mode < 8.5) v = glint(p, t);
        else if (_Mode < 9.5) v = ward(p, t);
        else if (_Mode < 10.5) v = clash(p, t);
        else v = gather(p, t);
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
