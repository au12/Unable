import { DEG } from "../sim/math.ts";

/** Where the picture is taken from. Positions stay in full precision here; the chip only ever sees offsets from the camera. */
export class Camera {
  x = 0;
  y = 0;
  z = 100;
  /** Unit vectors: right, up and forward, in east-north-up. */
  readonly r = new Float64Array([1, 0, 0]);
  readonly u = new Float64Array([0, 0, 1]);
  readonly f = new Float64Array([0, 1, 0]);
  /** Vertical field of view, radians. */
  fov = 42 * DEG;
  aspect = 2;
  /** How far the middle of the picture is pushed to the right, as a share of half its width. */
  shift = 0;
  near = 2.5;
  far = 46_000;
  /** World offsets from the camera to clip space, column major. */
  readonly vp = new Float32Array(16);
  private readonly planes = new Float64Array(16);

  /** Look along a heading and pitch with a bank, radians. Heading is clockwise from north. */
  aim(heading: number, pitch: number, bank: number) {
    const sh = Math.sin(heading);
    const ch = Math.cos(heading);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const sb = Math.sin(bank);
    const cb = Math.cos(bank);
    this.f[0] = sh * cp;
    this.f[1] = ch * cp;
    this.f[2] = sp;
    const rx = ch;
    const ry = -sh;
    const ux = -sh * sp;
    const uy = -ch * sp;
    const uz = cp;
    // Banking right lowers the right side.
    this.r[0] = rx * cb - ux * sb;
    this.r[1] = ry * cb - uy * sb;
    this.r[2] = -uz * sb;
    this.u[0] = ux * cb + rx * sb;
    this.u[1] = uy * cb + ry * sb;
    this.u[2] = uz * cb;
  }

  /** Look at a point with the horizon level. */
  lookAt(x: number, y: number, z: number) {
    const dx = x - this.x;
    const dy = y - this.y;
    const dz = z - this.z;
    this.aim(Math.atan2(dx, dy), Math.atan2(dz, Math.hypot(dx, dy)), 0);
  }

  update() {
    const t = 1 / Math.tan(this.fov / 2);
    const a = t / this.aspect;
    const n = this.near;
    const f = this.far;
    const k = -(f + n) / (f - n);
    const w = (-2 * f * n) / (f - n);
    const { r, u, vp } = this;
    const F = this.f;
    for (let i = 0; i < 3; i++) {
      vp[i * 4] = r[i] * a + F[i] * this.shift;
      vp[i * 4 + 1] = u[i] * t;
      vp[i * 4 + 2] = -F[i] * k;
      vp[i * 4 + 3] = F[i];
    }
    vp[12] = 0;
    vp[13] = 0;
    vp[14] = w;
    vp[15] = 0;
    // Side planes for culling: the normals point inward.
    const hx = Math.hypot(1, a);
    const hy = Math.hypot(1, t);
    for (let i = 0; i < 3; i++) {
      this.planes[i] = (F[i] * (1 + this.shift) + r[i] * a) / hx;
      this.planes[4 + i] = (F[i] * (1 - this.shift) - r[i] * a) / hx;
      this.planes[8 + i] = (F[i] + u[i] * t) / hy;
      this.planes[12 + i] = (F[i] - u[i] * t) / hy;
    }
  }

  /** Could a ball be in the picture? */
  sees(x: number, y: number, z: number, radius: number): boolean {
    const dx = x - this.x;
    const dy = y - this.y;
    const dz = z - this.z;
    const p = this.planes;
    for (let i = 0; i < 16; i += 4) if (p[i] * dx + p[i + 1] * dy + p[i + 2] * dz < -radius) return false;
    return true;
  }

  /** Project a direction or offset from the camera to -1..1 screen units. Returns false behind the camera. */
  project(dx: number, dy: number, dz: number, out: { x: number; y: number }): boolean {
    const { r, u, f } = this;
    const w = dx * f[0] + dy * f[1] + dz * f[2];
    if (w <= 1e-6) return false;
    const t = 1 / Math.tan(this.fov / 2);
    out.x = ((dx * r[0] + dy * r[1] + dz * r[2]) / w) * (t / this.aspect) + this.shift;
    out.y = ((dx * u[0] + dy * u[1] + dz * u[2]) / w) * t;
    return true;
  }
}
