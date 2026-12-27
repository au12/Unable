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
const vec3 SUNC = vec3(1.0, 0.74, 0.46);
const vec3 SKYC = vec3(0.60, 0.74, 1.0);

// What the distance fades into: cold blue with the sun behind you, gold toward it.
vec3 far(float mu) {
  float m2 = mu * mu, m4 = m2 * m2;
  // Straight from blue to gold leads through pink. A little green on the way keeps it air.
  float k = m4 * (0.35 + 0.65 * m4), g = m2 * (1.0 - k);
  return mix(vec3(0.335, 0.45, 0.62), vec3(0.88, 0.57, 0.27), k) + vec3(-0.03, 0.055, -0.03) * g;
}
// Clear and cold, a pale band at the horizon, and a low sun in the haze to the southwest.
vec3 sky(vec3 d) {
  float h = max(d.z, 0.0);
  float mu = max(dot(d, sun.xyz), 0.0);
  float low = exp(-h * 4.6);
  vec3 c = mix(vec3(0.050, 0.125, 0.335), far(mu), low);
  float m2 = mu * mu, m4 = m2 * m2, m8 = m4 * m4, m16 = m8 * m8, m32 = m16 * m16;
  c += vec3(-0.035, 0.030, -0.02) * m4 * (1.0 - low) * (1.0 - m8);
  c += vec3(0.16, 0.125, 0.035) * m8 * (1.0 - low) + vec3(0.90, 0.48, 0.18) * m32 * (0.22 + 0.5 * m32 * m32);
  return c;
}
// Haze: thickest low down, and it takes the blue first, so near things keep their colors and far ones turn blue.
vec3 air(vec3 c, vec3 rel) {
  float d = length(rel);
  vec3 f = exp(-d * sun.w * (0.35 + 0.65 * exp(-max(cam.z, 0.0) / 900.0)) * vec3(0.72, 1.0, 1.42));
  return c * f + far(max(dot(rel, sun.xyz) / d, 0.0)) * (1.0 - f);
}
// The ground's photographs were lit once, evenly. This parts sun from shade again: gold on what is bright, blue in what is dark.
vec3 dusk(vec3 c) {
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  return c * mix(vec3(0.42, 0.50, 0.68), vec3(1.17, 1.00, 0.82), smoothstep(0.05, 0.60, l)) * (1.0 - 0.42 * smoothstep(0.40, 1.0, l));
}
// To the screen: a film curve with a toe for deep shade and a long shoulder for the sun, after Narkowicz (2015).
vec3 show(vec3 c) {
  c *= 0.86;
  return pow(clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0), vec3(1.0 / 2.2));
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

/** 15:30 on 15 January 2009: 228 degrees around, 11.9 up. */
export const SUN: readonly [number, number, number] = [-0.7295, -0.6522, 0.2062];
