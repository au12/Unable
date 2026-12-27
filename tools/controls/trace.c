// Draws the levers, wheels and buttons under the thumbs as a cockpit has them: painted metal, molded plastic, rubber.
// Every part is a formula for how far away its surface is, and light is followed from the eye until it finds the sun
// or the sky. One part a run, as raw RGBA. tools/controls/make.py runs it and packs the pictures.
//   gcc -O3 -march=native -ffast-math -o trace trace.c -lm -lpthread
//   trace PART LOOK FRAME WIDTH HEIGHT X0 Y0 SCALE SAMPLES > part.rgba
// Units: the panel under a thumb is 60 wide. X runs right, Y up the screen, Z out of the panel at the eye.
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef struct { float x, y, z; } V;
typedef struct { float d; int m; } H;
static V v3(float x, float y, float z) { return (V){x, y, z}; }
static V add(V a, V b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
static V sub(V a, V b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
static V mul(V a, float k) { return v3(a.x * k, a.y * k, a.z * k); }
static V had(V a, V b) { return v3(a.x * b.x, a.y * b.y, a.z * b.z); }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V norm(V a) { return mul(a, 1 / sqrtf(dot(a, a) + 1e-12f)); }
static V cross(V a, V b) { return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
static float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static float mixf(float a, float b, float t) { return a + (b - a) * t; }
static V mixv(V a, V b, float t) { return add(mul(a, 1 - t), mul(b, t)); }
static float ss(float a, float b, float x) { x = clampf((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
static float rnd(uint32_t *s) { *s ^= *s << 13; *s ^= *s >> 17; *s ^= *s << 5; return (*s >> 8) * (1.f / 16777216.f); }
static float hsh(int x, int y, int z) { uint32_t h = x * 374761393u + y * 668265263u + z * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; return ((h ^ (h >> 16)) & 0xffffff) / 16777216.f; }
static float noise(V p) {
  int i = floorf(p.x), j = floorf(p.y), k = floorf(p.z);
  float a = p.x - i, b = p.y - j, c = p.z - k, r = 0;
  a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
  for (int q = 0; q < 8; q++) r += hsh(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2)) * (q & 1 ? a : 1 - a) * (q >> 1 & 1 ? b : 1 - b) * (q >> 2 ? c : 1 - c);
  return r;
}

enum { PAINT = 1, METAL, RUBBER, WHITE, PIT, RED, MOLD, GLASS, BUTTON };
static int part, look, frame, W, HH, spp;
static float X0, Y0, S, ct, st;

static float box(V p, V b, float r) {
  V q = v3(fabsf(p.x) - b.x + r, fabsf(p.y) - b.y + r, fabsf(p.z) - b.z + r);
  V o = v3(fmaxf(q.x, 0), fmaxf(q.y, 0), fmaxf(q.z, 0));
  return sqrtf(dot(o, o)) + fminf(fmaxf(q.x, fmaxf(q.y, q.z)), 0) - r;
}
static float box2(float x, float y, float w, float h, float r) {
  float a = fabsf(x) - w + r, b = fabsf(y) - h + r, c = fmaxf(a, 0), d = fmaxf(b, 0);
  return sqrtf(c * c + d * d) + fminf(fmaxf(a, b), 0) - r;
}
static float smin(float a, float b, float k) { float h = fmaxf(k - fabsf(a - b), 0) / k; return fminf(a, b) - h * h * k * 0.25f; }
static float smax(float a, float b, float k) { return -smin(-a, -b, k); }
static H put(H a, float d, int m) { return d < a.d ? (H){d, m} : a; }

/** How tall each panel is, and its slots: seen straight on, y down from the top as the page counts. */
static float tall(void) { return part == 0 || part == 1 ? 192 : part == 2 || part == 3 ? 132 : part == 7 ? 88 : 46; }
static float wide(void) { return part == 7 ? 46 : 60; }
static float slot(float x, float y) {
  if (part == 0) return fminf(box2(x + 11, y - 113, 2.1f, 48, 2), box2(x - 11, y - 113, 2.1f, 48, 2));
  if (part == 1) {
    float d = box2(x + 13, y - 106, 2.3f, 66, 2.2f);
    // The gate: at every stop the lever drops sideways into its own pocket.
    for (int i = 0; i < 5; i++) d = fminf(d, box2(x + 10.5f, y - (46 + 30 * i), 5, 2.7f, 1.6f));
    return d;
  }
  if (part == 2) return box2(x + 13, y - 79, 2.3f, 38, 2.2f);
  if (part == 3) return box2(x + 11, y - 82, 12.5f, 43, 2.5f);
  if (part == 7) return box2(x + 9, y - 51, 2.2f, 24, 2.1f);
  return 1e3f;
}
/** What is painted on: ticks in white. */
static float ticks(float x, float y) {
  float d = 1e3f;
  if (part == 0) for (int i = 0; i <= 10; i++) {
    float w = i % 5 ? 1.7f : 2.7f, yy = 69 + 8.8f * i;
    d = fminf(d, fminf(box2(x + 27.6f - w, y - yy, w, .42f, .1f), box2(x - 27.6f + w, y - yy, w, .42f, .1f)));
  }
  if (part == 1) for (int i = 0; i < 5; i++) d = fminf(d, box2(x + .9f, y - (46 + 30 * i), 1.6f, .5f, .1f));
  if (part == 2) for (int i = 0; i <= 4; i++) d = fminf(d, box2(x + 4.6f, y - (47 + 16 * i), i % 2 ? 1.6f : 2.8f, .45f, .1f));
  if (part == 3) for (int i = 0; i <= 8; i++) d = fminf(d, box2(x - 6.6f, y - (46 + 9 * i), i % 4 ? 1.6f : 2.8f, i == 4 ? .8f : .45f, .1f));
  return d;
}
static const float SCREW = 5.2f;

static H panel(V p) {
  H h = {1e3f, 0};
  float x = p.x, t = tall(), w = wide(), y = t / 2 - p.y * ct, z = p.z;
  float d = box2(x, y - t / 2, w / 2, t / 2, 4.2f);
  // A rounded edge, where the paint wears first.
  d = smax(d, z, 1.5f);
  d = fmaxf(d, -18 - z);
  float s = slot(x, y);
  int m = PAINT;
  if (s < 2.4f && part != 9) {
    // A machined lip, and then the dark.
    float lip = fmaxf(s - 1.3f, -(z + 0.55f));
    d = smax(d, -lip, 0.4f);
    float hole = fmaxf(s, -(z + 13));
    if (-hole > d) d = -hole;
    if (s < 1.35f) m = z < -1.4f ? PIT : METAL;
  }
  // Windows for a number: a shallow frame with dark glass.
  if (part == 0 || part == 3) {
    float g = box2(x, y - 28.5f, 20, 7.5f, 1.6f);
    float cutout = fmaxf(g, -(z + 0.9f));
    if (-cutout > d) { d = -cutout; }
    if (g < 0.05f) m = GLASS;
  }
  h = (H){d, m};
  // Quarter-turn fasteners in the corners.
  float q = part == 7 ? 4.6f : SCREW, sx = fabsf(x) - (w / 2 - q), sy = y < t / 2 ? y - q : t - q - y;
  if (part < 8) {
    float r = sqrtf(sx * sx + sy * sy);
    if (r < 5) {
      float bowl = fmaxf(r - 3.0f, -(z + 0.7f));
      h.d = smax(h.d, -bowl, 0.35f);
      float head = fmaxf(r - 2.55f, z + 0.12f);
      float a = 0.5f + hsh((int)(x > 0), (int)(y > t / 2), part) * 2.2f;
      float u = sx * cosf(a) + sy * sinf(a), v = -sx * sinf(a) + sy * cosf(a);
      head = fmaxf(head, -fmaxf(box2(u, v, 2.1f, .42f, .05f), -(z + 1.0f)));
      h = put(h, head, METAL);
    }
  }
  if (part == 3) {
    // The wheel stands out of its slot. Ribs, and rubber between two thin rims.
    float R = 48, cy = (t / 2 - 82) / ct, cz = -33, dy = p.y - cy, dz = z - cz, rr = sqrtf(dy * dy + dz * dz), a = atan2f(dy, dz);
    float step = 0.115f, f = a / step + frame / 8.f, k = f - floorf(f) - 0.5f;
    float rib = 1.5f * ss(0.36f, 0.20f, fabsf(k));
    float body = smax(rr - (R - 1.5f + rib), fabsf(x + 11) - 7.6f, 0.9f) * 0.75f;
    h = put(h, body, RUBBER);
    float rim = smax(rr - (R - 0.1f), fabsf(fabsf(x + 11) - 9.3f) - 1.1f, 0.7f);
    h = put(h, rim, METAL);
  }
  if (part == 7) for (int i = 0; i < 3; i++) {
    // Three lamps in their own bezels.
    float lx = x - 9, ly = y - (31 + 15 * i), r = sqrtf(lx * lx + ly * ly);
    h = put(h, fmaxf(fabsf(r - 4.7f) - 0.75f, fabsf(z - 0.2f) - 0.9f) - 0.15f, METAL);
    h = put(h, fmaxf(r - 4.2f, fabsf(z) - 0.3f), GLASS);
  }
  return h;
}

static H thrust(V p) {
  H h = {1e3f, 0};
  // Two levers side by side, as there are two engines. One thumb takes both.
  float s = p.x > 0 ? 1 : -1, x = fabsf(p.x) - 11, y = p.y + 7, z = p.z;
  h = put(h, box(v3(x, y + 1, z - 5), v3(1.4f, 6, 14), 0.8f), METAL);
  V q = v3(x, y - (z - 15) * 0.10f, z - 16);
  float body = box(q, v3(9.6f, 15.5f, 10.5f), 5.2f);
  // The palm rides in a shallow hollow, the thumb against the lower lip.
  V c = v3(q.x, q.y + 0.5f, q.z - 38);
  float hollow = sqrtf(c.x * c.x * 0.55f + c.y * c.y + c.z * c.z) - 29.4f;
  body = smax(body, -hollow, 2.2f);
  // Ridges on the outer side and across the lower lip.
  float g = q.y / 2.6f, k = fabsf(g - floorf(g) - 0.5f);
  float side = ss(6.0f, 8.4f, s * p.x > 11 ? x : -9) * ss(11.5f, 9.5f, fabsf(q.y));
  body += 0.75f * ss(0.30f, 0.12f, k) * side;
  h = put(h, body * 0.85f, MOLD);
  // A seam where the two halves of the molding meet, and the red button of the autothrust on the outer side.
  V b = v3(x - 9.1f, q.y - 4.5f, q.z - 3.0f);
  float btn = sqrtf(b.y * b.y + b.z * b.z) - 3.1f;
  h = put(h, smax(btn, fabsf(b.x) - 1.6f, 0.9f), RED);
  return h;
}
static H flap(V p) {
  H h = {1e3f, 0};
  float x = p.x, y = p.y + 5, z = p.z;
  h = put(h, box(v3(x + 0.5f, y - 1, z - 3), v3(1.5f, 4.2f, 10), 0.8f), METAL);
  h = put(h, smax(sqrtf((x + .5f) * (x + .5f) + (y - 1) * (y - 1) * 0.6f) - 4.2f, fabsf(z - 5.5f) - 1.6f, 0.8f), METAL);
  // The knob is a little wing: thick and round in front, thin behind. Hands know it in the dark.
  float c = clampf((11 - y) / 23, 0, 1), q = 1 - c;
  float th = 23 * 1.9f * (0.2969f * sqrtf(c + 1e-4f) - 0.126f * c - 0.3516f * c * c + 0.2843f * c * c * c - 0.1015f * c * c * c * c);
  float dz = fabsf(z - 12.5f - 1.2f * q) - th - 0.5f, dy = fmaxf(y - 10.8f, -12 - y);
  float half = 14.6f - 2.4f * c * c;
  float wing = smax(smax(dz * 0.62f, dy, 1.2f), fabsf(x) - half, 3.2f);
  h = put(h, wing * 0.8f, MOLD);
  // A fence at each end keeps the fingers on it.
  h = put(h, smax(smax(dz * 0.62f - 0.55f, dy - .2f, 1.2f), fabsf(fabsf(x) - half + 3.6f) - 0.7f, 0.5f) * 0.8f, RUBBER);
  return h;
}
static H brake(V p) {
  H h = {1e3f, 0};
  float x = p.x, y = p.y + 6, z = p.z;
  h = put(h, box(v3(x + 0.5f, y, z - 6), v3(1.5f, 3.6f, 14), 0.8f), METAL);
  V q = v3(x, y, z - 15.5f);
  float body = box(q, v3(14.6f, 7.4f, 6.2f), 4.6f);
  float g = q.x / 2.5f, k = fabsf(g - floorf(g) - 0.5f);
  body += 0.7f * ss(0.30f, 0.12f, k) * ss(11.8f, 10.2f, fabsf(q.x)) * ss(1.0f, 3.4f, q.z);
  h = put(h, body * 0.85f, MOLD);
  return h;
}
static H tire(V p) {
  H h = {1e3f, 0};
  h = put(h, box(v3(p.x, p.y + 4, p.z - 4), v3(1.5f, 3.4f, 9), 0.8f), METAL);
  // A small wheel, as every airliner has on this lever. Its face is turned to whoever looks for it.
  V q = v3(p.x, p.y + 4, p.z - 12);
  float y = q.y * .93f - q.z * .36f, z = q.y * .36f + q.z * .93f, x = q.x;
  float r = sqrtf(x * x + y * y), a = atan2f(y, x) / .2618f, k = fabsf(a - floorf(a) - .5f);
  float tor = sqrtf((r - 7.2f) * (r - 7.2f) + z * z * .62f) - 3.3f;
  tor += .5f * ss(.34f, .2f, k) * ss(8.6f, 9.8f, r);
  h = put(h, tor * .7f, RUBBER);
  h = put(h, smax(r - 5.2f, fabsf(z) - 2.6f + .10f * r, .8f), MOLD);
  float b = atan2f(y, x) / 1.0472f, u = (b - floorf(b) - .5f) * 1.0472f, hx = r * cosf(u) - 3.1f, hy = r * sinf(u);
  h = put(h, smax(sqrtf(hx * hx + hy * hy) - .62f, fabsf(z) - 3.0f, .2f), PIT);
  h = put(h, smax(r - 1.5f, fabsf(z) - 3.4f, .6f), METAL);
  return h;
}
static H button(V p) {
  float x = p.x, y = tall() / 2 - p.y * ct, z = p.z;
  H h = {smax(box2(x, y - 23, 30, 23, 4), z, 1.4f), PAINT};
  h.d = fmaxf(h.d, -10 - z);
  float in = box2(x, y - 23, 26, 19, 2.6f);
  h.d = fmaxf(h.d, -fmaxf(in, -(z + 3)));
  h = put(h, smax(box2(x, y - 23, 24.9f, 17.9f, 2.4f), fabsf(z + 1) - 2.4f, 1.5f), BUTTON);
  // Finger guards left and right.
  h = put(h, box(v3(fabsf(x) - 28, p.y, z), v3(1.1f, 11, 2.2f), 0.9f), METAL);
  return h;
}
static H map(V p) {
  switch (part) {
    case 4: return thrust(p);
    case 5: return flap(p);
    case 6: return brake(p);
    case 8: return tire(p);
    case 9: return button(p);
    default: return panel(p);
  }
}
static V normal(V p, float e) {
  float a = map(v3(p.x + e, p.y - e, p.z - e)).d, b = map(v3(p.x - e, p.y - e, p.z + e)).d, c = map(v3(p.x - e, p.y + e, p.z - e)).d, d = map(v3(p.x + e, p.y + e, p.z + e)).d;
  return norm(v3(a - b - c + d, -a - b + c + d, -a + b - c + d));
}
static float march(V o, V d, float far, int *m) {
  float t = 0;
  for (int i = 0; i < 160 && t < far; i++) {
    H h = map(add(o, mul(d, t)));
    if (h.d < 0.006f) { *m = h.m; return t; }
    t += h.d * 0.92f;
  }
  return -1;
}

static V SUN;
static const V SUNC = {4.6f, 3.75f, 2.75f};
static V sky(V d) {
  // The light of a cockpit in the afternoon: windows ahead and above, darkness behind.
  float up = clampf(d.z, 0, 1), ahead = clampf(d.y * 0.6f + 0.5f, 0, 1);
  V c = mixv(v3(0.10f, 0.11f, 0.13f), v3(0.62f, 0.76f, 0.98f), ss(0.0f, 0.9f, up) * (0.35f + 0.65f * ahead));
  // One softer patch of bright glass, for the shine on worn metal.
  float w = ss(0.55f, 0.95f, dot(d, norm(v3(0.25f, 0.75f, 0.62f))));
  return add(c, mul(v3(1.0f, 0.93f, 0.82f), w * 0.9f));
}
typedef struct { V a; float rough, spec; int metal; } M;
static M skin(int m, V p, V n) {
  float g1 = noise(mul(p, 0.45f)), g2 = noise(mul(p, 1.9f)), g3 = noise(v3(p.x * 6, p.y * 6, p.z * 6));
  // Where an edge is convex the hands and the years have been at it.
  float e = 0.55f, bend = 0;
  if (m == PAINT || m == MOLD || m == BUTTON || m == RED) bend = map(sub(p, mul(n, -e))).d - e + (map(add(p, mul(norm(cross(n, v3(.3f, .8f, .5f))), e))).d + map(sub(p, mul(norm(cross(n, v3(.3f, .8f, .5f))), e))).d) * 1.6f + (map(add(p, mul(norm(cross(n, v3(.8f, -.4f, .2f))), e))).d + map(sub(p, mul(norm(cross(n, v3(.8f, -.4f, .2f))), e))).d) * 1.6f;
  M o = {v3(.5f, .5f, .5f), 0.6f, 0.04f, 0};
  float dirt = 0.88f + 0.24f * g1;
  switch (m) {
    case PAINT: {
      V c = look ? v3(.030f, .031f, .032f) : v3(.024f, .042f, .062f);
      c = mul(c, dirt * (0.95f + 0.1f * g3));
      float wear = ss(0.62f, 0.95f, bend + (g2 - 0.5f) * 0.9f + (g1 - .5f) * .9f);
      // Single scratches, almost all of them the way the levers go.
      float s = noise(v3(p.x * 5.0f, p.y * 0.16f, 7)); 
      wear = fmaxf(wear, ss(0.90f, 0.94f, s) * ss(.45f, .6f, g1) * 0.35f);
      o = (M){mixv(c, v3(.24f, .24f, .235f), wear * 0.8f), mixf(0.72f, 0.42f, wear), 0.03f, 0};
      float y = tall() / 2 - p.y * ct;
      if (p.z > -0.3f && ticks(p.x, y) < 0) o = (M){mul(v3(.52f, .54f, .53f), 0.85f + .25f * g2), 0.6f, 0.04f, 0};
      break;
    }
    case METAL: o = (M){mul(v3(.40f, .40f, .39f), 0.72f + 0.35f * g2 + 0.12f * noise(v3(p.x * 9, p.y * .8f, p.z * 2))), 0.34f, 0, 1}; break;
    case RUBBER: o = (M){mul(v3(.030f, .031f, .033f), dirt * (.8f + .5f * g3)), 0.7f, 0.035f, 0}; break;
    case PIT: o = (M){v3(.006f, .007f, .008f), 0.9f, 0.002f, 0}; break;
    case RED: o = (M){v3(.36f, .022f, .016f), 0.45f, 0.04f, 0}; break;
    case GLASS: o = (M){v3(.006f, .008f, .010f), 0.8f, 0.004f, 0}; break;
    case BUTTON: o = (M){mul(v3(.012f, .015f, .018f), dirt), 0.7f, 0.012f, 0}; break;
    case MOLD: {
      V c = look ? v3(.50f, .50f, .49f) : v3(.215f, .228f, .235f);
      float wear = ss(0.25f, 0.8f, bend + (g2 - .5f) * .8f);
      if (look) o = (M){mul(v3(.50f, .49f, .475f), .7f + .3f * g2 + .16f * noise(v3(p.x * 1.2f, p.y * 9, p.z * 9))), 0.36f, 0, 1};
      else o = (M){mul(mixv(c, v3(.36f, .355f, .34f), wear * .6f), dirt * (0.95f + 0.1f * g3)), mixf(0.55f, 0.36f, wear), 0.045f, 0};
      break;
    }
  }
  return o;
}
static V spread(V n, float u, float v, float pw) {
  float c = powf(u, 1 / (pw + 1)), s = sqrtf(fmaxf(0, 1 - c * c)), a = 6.2831853f * v;
  V t = norm(cross(fabsf(n.x) > .5f ? v3(0, 1, 0) : v3(1, 0, 0), n)), b = cross(n, t);
  return norm(add(mul(n, c), add(mul(t, s * cosf(a)), mul(b, s * sinf(a)))));
}
static V sunward(uint32_t *s) { return norm(add(SUN, mul(v3(rnd(s) - .5f, rnd(s) - .5f, rnd(s) - .5f), 0.10f))); }

static V light(V o, V d, uint32_t *s, int deep, V p0, int m0) {
  V sum = {0, 0, 0}, k = {1, 1, 1};
  V p = p0;
  int m = m0;
  for (int b = 0; b < deep; b++) {
    V n = normal(p, m == METAL ? .05f : .08f);
    M a = skin(m, p, n);
    // Fine grain in everything that was painted or molded.
    float amp = m == PAINT ? .055f : m == MOLD ? .045f : m == RUBBER ? .10f : m == METAL ? .05f : m == BUTTON ? .06f : .02f;
    V g = mul(p, m == METAL ? 5.f : 3.4f);
    if (m == METAL) g.y *= .25f;
    n = norm(add(n, mul(v3(noise(g) - .5f, noise(add(g, v3(31, 7, 3))) - .5f, noise(add(g, v3(5, 41, 9))) - .5f), amp * 2)));
    V q = add(p, mul(n, .03f));
    // The sun, if it can be seen from here.
    V l = sunward(s);
    float nl = dot(n, l);
    int hit = 0;
    float seen = nl > 0 && march(q, l, 120, &hit) < 0 ? 1 : 0;
    V hv = norm(sub(l, d));
    float pw = 2 / (a.rough * a.rough * a.rough * a.rough) - 2, nh = fmaxf(dot(n, hv), 0);
    float lobe = (pw + 8) / 25.13f * powf(nh, pw), fr = a.spec + (1 - a.spec) * powf(1 - fmaxf(dot(hv, l), 0), 5);
    if (seen > 0) {
      V c = a.metal ? mul(a.a, fminf(lobe, 9) * .8f) : add(mul(a.a, 1), v3(fr * lobe, fr * lobe, fr * lobe));
      sum = add(sum, had(k, had(c, mul(SUNC, nl * (a.metal ? .55f : 1)))));
    }
    // And on, to whatever else lights it.
    float pf = a.metal ? 1 : clampf(a.spec + .5f * powf(1 - fmaxf(-dot(n, d), 0), 5), .04f, .5f);
    if (rnd(s) < pf) {
      V r = sub(d, mul(n, 2 * dot(d, n)));
      d = spread(r, rnd(s), rnd(s), pw * .5f);
      if (dot(d, n) < 0) return sum;
      if (a.metal) k = had(k, a.a);
    } else {
      d = spread(n, rnd(s), rnd(s), 1);
      k = had(k, a.a);
    }
    float t = march(q, d, 160, &m);
    // Under the levers lies the panel, whether it is in this picture or not.
    if (part >= 4 && part != 7 && part != 9 && d.z < -.01f) {
      float f = -q.z / d.z;
      if (f > 0 && (t < 0 || f < t)) return add(sum, had(k, v3(.05f, .06f, .07f)));
    }
    if (t < 0) return add(sum, had(k, sky(d)));
    p = add(q, mul(d, t));
  }
  return sum;
}

static float *out;
static void *work(void *arg) {
  long id = (long)arg;
  V d = v3(0, st, -ct), U = v3(0, ct, st);
  int loose = part >= 4 && part != 7 && part != 9;
  for (int j = id; j < HH; j += 2) for (int i = 0; i < W; i++) {
    uint32_t s = (j * 7919 + i) * 2654435761u + 17 + frame * 977;
    for (int w = 0; w < 6; w++) rnd(&s);
    V c = {0, 0, 0};
    float a = 0, dark = 0;
    for (int q = 0; q < spp; q++) {
      float x = X0 + (i + rnd(&s)) / S, y = Y0 - (j + rnd(&s)) / S;
      V o = add(add(v3(x, 0, 0), mul(U, y)), mul(d, -90));
      int m = 0;
      float t = march(o, d, 260, &m);
      if (loose) {
        float f = -o.z / d.z;
        if (t < 0 || t > f) {
          // Bare panel: how much of the sun and the sky does the lever keep from it?
          V p = add(o, mul(d, f + -.02f));
          int z;
          V l = sunward(&s), k = spread(v3(0, 0, 1), rnd(&s), rnd(&s), 1);
          float all = SUN.z * 3.7f + .62f, got = 0;
          if (march(p, l, 120, &z) < 0) got += SUN.z * 3.7f;
          if (march(p, k, 120, &z) < 0) got += .62f;
          dark += 1 - got / all;
          continue;
        }
      } else if (t < 0) continue;
      a += 1;
      V r = light(o, d, &s, 4, add(o, mul(d, t)), m);
      c = add(c, v3(fminf(r.x, 6), fminf(r.y, 6), fminf(r.z, 6)));
    }
    float *f = out + (j * W + i) * 4;
    float al = a / spp, sh = dark / spp * .92f;
    f[0] = c.x / spp; f[1] = c.y / spp; f[2] = c.z / spp;
    f[3] = al + sh;
  }
  return 0;
}
static float tone(float x) { x *= 1.05f; x = x / (1 + x * .28f); return x <= .0031308f ? 12.92f * x : 1.055f * powf(clampf(x, 0, 1), 1 / 2.4f) - .055f; }
int main(int n, char **v) {
  if (n < 10) return fprintf(stderr, "trace PART LOOK FRAME WIDTH HEIGHT X0 Y0 SCALE SAMPLES\n"), 1;
  part = atoi(v[1]); look = atoi(v[2]); frame = atoi(v[3]); W = atoi(v[4]); HH = atoi(v[5]);
  X0 = atof(v[6]); Y0 = atof(v[7]); S = atof(v[8]); spp = atoi(v[9]);
  ct = cosf(.38f); st = sinf(.38f);
  SUN = norm(v3(.52f, .40f, .75f));
  out = calloc(W * HH * 4, sizeof *out);
  pthread_t th[2];
  for (long i = 0; i < 2; i++) pthread_create(th + i, 0, work, (void *)i);
  for (int i = 0; i < 2; i++) pthread_join(th[i], 0);
  for (int i = 0; i < W * HH; i++) {
    float *f = out + i * 4, a = clampf(f[3], 0, 1);
    uint8_t b[4];
    for (int k = 0; k < 3; k++) b[k] = a > .002f ? (uint8_t)(clampf(tone(f[k] / fmaxf(a, .002f)), 0, 1) * 255 + .5f) : 0;
    b[3] = (uint8_t)(a * 255 + .5f);
    fwrite(b, 1, 4, stdout);
  }
  return 0;
}
