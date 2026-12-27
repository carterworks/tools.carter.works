const TABLE = 64;

/** Compiles the solver. `source` is a fetch response, or bytes outside the browser. */
export async function loadSolver(source) {
  const { instance } =
    source instanceof Response || source instanceof Promise
      ? await WebAssembly.instantiateStreaming(source)
      : await WebAssembly.instantiate(source);
  instance.exports.__wasm_call_ctors?.();
  return instance.exports;
}

/**
 * One window of fog. `nx` by `ny` wind cells of `h` metres, with fog `detail` times finer.
 * `nx` has to be a multiple of 8: the solver splits each row into red and black halves and takes them four at a time.
 */
export class Fog {
  #wasm;
  #at = {};

  constructor(wasm, { nx, ny, detail, h }) {
    if (nx % 8) throw new Error(`nx must be a multiple of 8, got ${nx}`);
    this.#wasm = wasm;
    this.nx = nx;
    this.ny = ny;
    this.detail = detail;
    this.h = h;
    this.width = nx * h;
    this.height = ny * h;
    this.swirl = 0.42;
    this.dye = 0.9;

    const cells = nx * ny;
    const half = (nx / 2 + 4) * ny;
    const fine = cells * detail * detail;
    this.#allocate("table", TABLE, 4);
    for (const name of ["u", "v", "est", "a", "b"]) this.#allocate(name, cells, 4);
    for (const name of ["red", "black", "dred", "dblack", "ored", "oblack"]) this.#allocate(name, half, 4);
    for (const name of ["rho", "fest", "low", "high", "fout", "rest"]) this.#allocate(name, fine, 4);
    for (const name of ["solid", "spin"]) this.#allocate(name, cells, 1);
    this.#allocate("fog", fine, 1);
  }

  #allocate(name, length, size) {
    const pointer = this.#wasm.blood_alloc(length * size, 16) >>> 0;
    if (!pointer) {
      this.free();
      throw new Error("Out of memory for the fog grid");
    }
    this.#at[name] = { pointer, length, size };
    this.view(name).fill(0);
  }

  /** Read again after every allocation: growing the memory detaches old views. */
  view(name) {
    const { pointer, length, size } = this.#at[name];
    const Table = size === 1 ? Uint8Array : Float32Array;
    return new Table(this.#wasm.memory.buffer, pointer, length);
  }

  #slices(...names) {
    return names.flatMap((name) => [this.#at[name].pointer, this.#at[name].length]);
  }

  start(x, y, yaw) {
    for (const name of ["u", "v", "red", "black"]) this.view(name).fill(0);
    this.#wasm.fog_start(...this.#slices("table"), x, y, yaw);
    this.#wasm.fog_bed(
      ...this.#slices("rho", "rest"),
      this.nx * this.detail,
      this.ny * this.detail,
      this.h / this.detail,
    );
  }

  /** The same scene with fog on a coarser grid. Frees this one. */
  coarser(detail) {
    const { nx, ny, h, swirl } = this;
    const next = new Fog(this.#wasm, { nx, ny, detail, h });
    next.swirl = swirl;
    next.start(0, 0, 0);
    for (const name of ["table", "u", "v", "red", "black"]) next.view(name).set(this.view(name));
    const from = this.view("rho");
    const to = next.view("rho");
    const wide = nx * this.detail;
    const ratio = this.detail / detail;
    for (let j = 0; j < ny * detail; j++) {
      const y = (j + 0.5) * ratio - 0.5;
      const row = Math.floor(y) * wide;
      const down = y % 1;
      for (let i = 0; i < nx * detail; i++) {
        const x = (i + 0.5) * ratio - 0.5;
        const o = row + Math.floor(x);
        const across = x % 1;
        const near = from[o] + across * (from[o + 1] - from[o]);
        const far = from[o + wide] + across * (from[o + wide + 1] - from[o + wide]);
        to[j * nx * detail + i] = near + down * (far - near);
      }
    }
    next.paint();
    this.free();
    return next;
  }

  step(dt, target) {
    this.#wasm.fog_step(
      ...this.#slices("table", "u", "v", "solid", "est", "a", "b", "red", "black", "dred", "dblack", "ored", "oblack"),
      ...this.#slices("rho", "fest", "low", "high", "fout", "rest"),
      this.nx,
      this.ny,
      this.detail,
      this.h,
      dt,
      target.x,
      target.y,
      this.swirl,
      this.dye,
    );
  }

  paint() {
    this.#wasm.fog_paint(...this.#slices("fog", "spin", "rho", "u", "v"), this.nx, this.ny, this.h);
  }

  /** Root mean square of what the air gains or loses per cell in a step of `dt`. Zero is incompressible. */
  leak(dt) {
    return this.#wasm.fog_leak(...this.#slices("u", "v", "solid"), this.nx, this.ny, dt / this.h);
  }

  get car() {
    const [x, y, yaw, vx, vy, spin] = this.view("table");
    return { x, y, yaw, vx, vy, spin };
  }

  free() {
    for (const { pointer, length, size } of Object.values(this.#at)) this.#wasm.blood_free(pointer, length * size);
    this.#at = {};
  }
}
