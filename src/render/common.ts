/**
 * Light shared by every shader. The numbers match tools/world/imagery.py, which baked the same
 * sun and sky into the ground.
 */
export const COMMON = /* glsl */ `
precision highp float;
precision highp int;
precision mediump sampler2DArray;
// The same for every shader, once a frame. Plain values and not a uniform block: Safari fills a table for a block at
// every single draw, and in Apple's simulator that table took the whole graphics process down.
uniform vec4 u_frame[7];
#define vp mat4(u_frame[0], u_frame[1], u_frame[2], u_frame[3])
#define cam u_frame[4]   // position, time
#define sun u_frame[5]   // direction to the sun, one over how far you can see
#define view u_frame[6]  // picture size in pixels, one over that
const vec3 SUNC = vec3(1.0, 0.80, 0.56);
const vec3 SKYC = vec3(0.60, 0.74, 1.0);

// Clear and cold, a pale band at the horizon, and a low sun in the haze to the southwest.
vec3 sky(vec3 d) {
  float h = max(d.z, 0.0);
  float mu = max(dot(d, sun.xyz), 0.0);
  vec3 c = mix(vec3(0.60, 0.67, 0.76), vec3(0.115, 0.215, 0.44), 1.0 - exp(-h * 3.4));
  float low = exp(-h * 5.5);
  float m2 = mu * mu, m4 = m2 * m2, m8 = m4 * m4, m16 = m8 * m8, m64 = m16 * m16 * m16 * m16;
  c += vec3(0.36, 0.215, 0.075) * m8 * (0.30 + 0.70 * low);
  c += vec3(0.95, 0.66, 0.36) * (0.16 * m16 * m16 + 0.55 * m64 * m64);
  c = mix(c, c * vec3(1.02, 0.97, 0.95), low);
  return c;
}
vec3 air(vec3 c, vec3 rel) {
  float d = length(rel);
  vec3 v = rel / d;
  // Haze is thickest low down.
  float f = 1.0 - exp(-d * sun.w * (0.35 + 0.65 * exp(-max(cam.z, 0.0) / 900.0)));
  return mix(c, sky(vec3(v.xy, max(v.z, 0.0) * 0.6 + 0.015)), f);
}
// To the screen. Bright things keep their color for as long as they can, then go white.
vec3 show(vec3 c) {
  c = c / (1.0 + c * 0.18);
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.7) {
    float k = 0.7 + 0.3 * (1.0 - exp((0.7 - m) / 0.42));
    c = mix(c * (k / m), vec3(k), smoothstep(1.2, 4.2, m) * 0.75);
  }
  return pow(max(c, 0.0), vec3(1.0 / 2.2));
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

/** 15:30 on 15 January 2009: 228 degrees around, 11.9 up. */
export const SUN: readonly [number, number, number] = [-0.7295, -0.6522, 0.2062];
