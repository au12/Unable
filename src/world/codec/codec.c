// Turns terrain pictures into the compressed form a graphics chip reads directly: BC1 on computers,
// ETC2 on phones. Small and quick rather than perfect. Built by tools/codec.sh into codec.wasm.
//
//   buf()                       where to put pixels (RGBA) and where to read blocks from
//   encode(size, etc)           encodes a square picture and its whole mip chain, returns bytes
#include <stdint.h>
#include <wasm_simd128.h>

#define MAXN 512
static uint8_t px[MAXN * MAXN * 4 + 64] __attribute__((aligned(16)));
static uint8_t blocks[MAXN * MAXN * 3 / 4 + 256] __attribute__((aligned(16)));

__attribute__((export_name("pixels"))) uint8_t *pixels(void) { return px; }
__attribute__((export_name("result"))) uint8_t *result(void) { return blocks; }

static inline int clampi(int v, int a, int b) { return v < a ? a : v > b ? b : v; }
static inline int absi(int v) { return v < 0 ? -v : v; }

// ---- BC1: the box around the block's colors, pulled in a little, along its better diagonal.
static void bc1(const uint8_t *p, int stride, uint8_t *out) {
  int lo[3] = {255, 255, 255}, hi[3] = {0, 0, 0}, mean[3] = {0, 0, 0};
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) {
      const uint8_t *q = p + y * stride + x * 4;
      for (int c = 0; c < 3; c++) {
        int v = q[c];
        if (v < lo[c]) lo[c] = v;
        if (v > hi[c]) hi[c] = v;
        mean[c] += v;
      }
    }
  int covR = 0, covB = 0;
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) {
      const uint8_t *q = p + y * stride + x * 4;
      int g = q[1] * 16 - mean[1];
      covR += (q[0] * 16 - mean[0]) / 4 * (g / 4);
      covB += (q[2] * 16 - mean[2]) / 4 * (g / 4);
    }
  if (covR < 0) { int t = lo[0]; lo[0] = hi[0]; hi[0] = t; }
  if (covB < 0) { int t = lo[2]; lo[2] = hi[2]; hi[2] = t; }
  for (int c = 0; c < 3; c++) {
    int in = (hi[c] - lo[c]) / 16;
    hi[c] -= in; lo[c] += in;
  }
#define P565(v) (((clampi(v[0], 0, 255) * 31 + 127) / 255) << 11 | ((clampi(v[1], 0, 255) * 63 + 127) / 255) << 5 | ((clampi(v[2], 0, 255) * 31 + 127) / 255))
  uint32_t a = P565(hi), b = P565(lo);
  if (a < b) { uint32_t t = a; a = b; b = t; }
  uint32_t idx = 0;
  if (a != b) {
    int A[3] = {(int)(a >> 11) * 255 / 31, (int)(a >> 5 & 63) * 255 / 63, (int)(a & 31) * 255 / 31};
    int B[3] = {(int)(b >> 11) * 255 / 31, (int)(b >> 5 & 63) * 255 / 63, (int)(b & 31) * 255 / 31};
    int d[3] = {A[0] - B[0], A[1] - B[1], A[2] - B[2]};
    int len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    // Distance along the line in sixths: 0..1 is b, 1..3 a third, 3..5 two thirds, above is a.
    for (int y = 3; y >= 0; y--)
      for (int x = 3; x >= 0; x--) {
        const uint8_t *q = p + y * stride + x * 4;
        int t = ((q[0] - B[0]) * d[0] + (q[1] - B[1]) * d[1] + (q[2] - B[2]) * d[2]) * 6;
        int k = t < len ? 1 : t < 3 * len ? 3 : t < 5 * len ? 2 : 0;
        idx = idx << 2 | (uint32_t)k;
      }
  }
  out[0] = a; out[1] = a >> 8; out[2] = b; out[3] = b >> 8;
  out[4] = idx; out[5] = idx >> 8; out[6] = idx >> 16; out[7] = idx >> 24;
}

// ---- ETC1, which every ETC2 chip reads: two halves, each one color plus one of eight step tables.
static const int16_t TAB[8][2] = {{2, 8}, {5, 17}, {9, 29}, {13, 42}, {18, 60}, {24, 80}, {33, 106}, {47, 183}};

typedef struct { int err, t; uint32_t bits; } Half;

static Half half(const int16_t *luma, int base) {
  // luma: eight brightness values. Everything is judged on brightness, which is what the eye checks.
  int d[8], top = 0;
  for (int i = 0; i < 8; i++) { d[i] = luma[i] - base; if (absi(d[i]) > top) top = absi(d[i]); }
  int t0 = 0;
  while (t0 < 7 && TAB[t0][1] < top) t0++;
  Half best = {1 << 30, 0, 0};
  for (int t = t0 > 0 ? t0 - 1 : 0; t <= t0; t++) {
    int a = TAB[t][0], b = TAB[t][1], mid = (a + b) / 2, e = 0;
    uint32_t bits = 0;
    for (int i = 0; i < 8; i++) {
      int m = absi(d[i]), big = m > mid, r = m - (big ? b : a);
      e += r * r;
      bits |= (uint32_t)((d[i] < 0) << 1 | big) << (i * 2);
    }
    if (e < best.err) { best.err = e; best.t = t; best.bits = bits; }
  }
  return best;
}

static void etc(const uint8_t *p, int stride, uint8_t *out) {
  int16_t L[16];
  int sum[4][3] = {{0}};  // quadrants: x>=2 | (y>=2)<<1
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) {
      const uint8_t *q = p + y * stride + x * 4;
      L[y * 4 + x] = (int16_t)((q[0] * 77 + q[1] * 151 + q[2] * 28) >> 8);
      int *s = sum[(x >> 1) | (y >> 1) << 1];
      s[0] += q[0]; s[1] += q[1]; s[2] += q[2];
    }
  int bestErr = 1 << 30;
  uint32_t hiw = 0, low = 0;
  for (int flip = 0; flip < 2; flip++) {
    int c[2][3];
    for (int k = 0; k < 3; k++) {
      // Left and right halves, or top and bottom.
      c[0][k] = sum[0][k] + (flip ? sum[1][k] : sum[2][k]);
      c[1][k] = sum[3][k] + (flip ? sum[2][k] : sum[1][k]);
    }
    int q5[2][3], diff = 1;
    for (int h = 0; h < 2; h++) for (int k = 0; k < 3; k++) q5[h][k] = (c[h][k] * 31 + 1020) / 2040;
    for (int k = 0; k < 3; k++) { int v = q5[1][k] - q5[0][k]; if (v < -4 || v > 3) diff = 0; }
    int col[2][3];
    uint32_t w = 0;
    if (diff) {
      for (int h = 0; h < 2; h++) for (int k = 0; k < 3; k++) col[h][k] = q5[h][k] << 3 | q5[h][k] >> 2;
      for (int k = 0; k < 3; k++) w |= (uint32_t)(q5[0][k] << 3 | ((q5[1][k] - q5[0][k]) & 7)) << (24 - 8 * k);
      w |= 2;
    } else {
      for (int h = 0; h < 2; h++) for (int k = 0; k < 3; k++) { int v = (c[h][k] * 15 + 1020) / 2040; col[h][k] = v * 17; }
      for (int k = 0; k < 3; k++) w |= (uint32_t)(col[0][k] / 17 << 4 | col[1][k] / 17) << (24 - 8 * k);
    }
    int16_t part[2][8];
    int at[2][8], n[2] = {0, 0};
    for (int i = 0; i < 16; i++) {
      int h = flip ? (i >> 3) : ((i & 3) >> 1);
      part[h][n[h]] = L[i]; at[h][n[h]++] = i;
    }
    int err = 0;
    uint32_t lo = 0;
    for (int h = 0; h < 2; h++) {
      Half r = half(part[h], (col[h][0] * 77 + col[h][1] * 151 + col[h][2] * 28) >> 8);
      err += r.err;
      w |= (uint32_t)r.t << (h ? 2 : 5);
      for (int i = 0; i < 8; i++) {
        int y = at[h][i] >> 2, x = at[h][i] & 3, bit = x * 4 + y;  // columns first
        uint32_t v = r.bits >> (i * 2) & 3;
        lo |= (v & 1) << bit | (v >> 1) << (bit + 16);
      }
    }
    if (err < bestErr) { bestErr = err; hiw = w | (uint32_t)flip; low = lo; }
  }
  out[0] = hiw >> 24; out[1] = hiw >> 16; out[2] = hiw >> 8; out[3] = hiw;
  out[4] = low >> 24; out[5] = low >> 16; out[6] = low >> 8; out[7] = low;
}

static void shrink(int n) {
  // Halve the picture in place, four pixels to one.
  for (int y = 0; y < n / 2; y++) {
    const uint8_t *a = px + y * 2 * n * 4, *b = a + n * 4;
    uint8_t *o = px + y * (n / 2) * 4;
    int x = 0;
    for (; x + 4 <= n / 2; x += 4) {
      v128_t a0 = wasm_v128_load(a + x * 8), a1 = wasm_v128_load(a + x * 8 + 16), b0 = wasm_v128_load(b + x * 8), b1 = wasm_v128_load(b + x * 8 + 16);
      v128_t e = wasm_u8x16_avgr(a0, b0), f = wasm_u8x16_avgr(a1, b1);
      v128_t ev = wasm_i32x4_shuffle(e, f, 0, 2, 4, 6), od = wasm_i32x4_shuffle(e, f, 1, 3, 5, 7);
      wasm_v128_store(o + x * 4, wasm_u8x16_avgr(ev, od));
    }
    for (; x < n / 2; x++)
      for (int c = 0; c < 4; c++) o[x * 4 + c] = (uint8_t)((a[x * 8 + c] + a[x * 8 + 4 + c] + b[x * 8 + c] + b[x * 8 + 4 + c] + 2) >> 2);
  }
}

__attribute__((export_name("encode"))) int encode(int n, int isEtc) {
  uint8_t *o = blocks;
  for (;;) {
    if (n >= 4) {
      for (int y = 0; y < n; y += 4)
        for (int x = 0; x < n; x += 4, o += 8) {
          const uint8_t *p = px + (y * n + x) * 4;
          if (isEtc) etc(p, n * 4, o); else bc1(p, n * 4, o);
        }
    } else {
      uint8_t t[64];
      for (int i = 0; i < 16; i++) for (int c = 0; c < 4; c++) t[i * 4 + c] = px[(((i >> 2) % n) * n + (i & 3) % n) * 4 + c];
      if (isEtc) etc(t, 16, o); else bc1(t, 16, o);
      o += 8;
    }
    if (n == 1) break;
    shrink(n);
    n >>= 1;
  }
  return (int)(o - blocks);
}
