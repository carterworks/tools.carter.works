const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;

uniform sampler2D fog;
uniform sampler2D spin;
uniform sampler2D sprite;
uniform vec2 screen;
uniform vec2 corner;
uniform float metre;
uniform vec2 room;
uniform vec2 cells;
uniform vec4 car;
uniform float showSpin;
out vec4 colour;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float thread(float d) {
  float body = max(0.0, d - 0.12);
  return body * (0.35 + 1.6 * body);
}
float dense(vec2 p) { return thread(1.5 * texture(fog, p / room).r); }

// Bilinear magnification shows the grid as diamonds on a large screen. Four taps make it a smooth cubic.
float smoothFog(vec2 p) {
  vec2 q = p / room * cells - 0.5;
  vec2 i = floor(q), f = q - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 near = w0 + w1, far = w2 + w3;
  vec2 a = (i - 0.5 + w1 / near) / cells, b = (i + 1.5 + w3 / far) / cells;
  return 1.5 * (near.y * (near.x * texture(fog, a).r + far.x * texture(fog, vec2(b.x, a.y)).r)
    + far.y * (near.x * texture(fog, vec2(a.x, b.y)).r + far.x * texture(fog, b).r));
}

float veil(vec2 from, vec2 to, float amount) {
  float sum = 0.0;
  for (int k = 0; k < 10; k++) sum += dense(mix(from, to, (float(k) + 0.5) / 10.0));
  return exp(-amount * distance(from, to) * sum / 10.0);
}

vec2 ahead(vec2 v) { return vec2(v.x * car.z - v.y * car.w, v.x * car.w + v.y * car.z); }

vec3 lamps(vec2 p) {
  vec3 sum = vec3(0.0);
  for (float side = -1.0; side < 2.0; side += 2.0) {
    vec2 front = car.xy + ahead(vec2(1.2, 0.46 * side));
    vec2 aim = ahead(normalize(vec2(1.0, 0.05 * side)));
    vec2 e = p - front;
    float r = length(e) + 1e-4;
    float cone = smoothstep(0.84, 1.0, dot(e, aim) / r) * smoothstep(0.0, 0.3, r);
    if (cone > 0.001) sum += vec3(1.0, 0.78, 0.46) * cone * 3.4 / (0.7 + 0.28 * r * r) * veil(front, p, 0.9);
    vec2 back = car.xy + ahead(vec2(-1.28, 0.49 * side));
    float d = length(p - back);
    float behind = smoothstep(-0.15, 0.5, dot(p - back, ahead(vec2(-1.0, 0.0))) / (d + 0.05));
    sum += vec3(1.0, 0.07, 0.03) * behind * 0.34 / (0.12 + 1.5 * d * d);
  }
  return sum;
}

void main() {
  vec2 p = corner + vec2(gl_FragCoord.x, screen.y - gl_FragCoord.y) / metre;
  vec2 texel = room / cells;
  float d = smoothFog(p);
  vec2 slope = vec2(smoothFog(p + vec2(texel.x, 0.0)) - smoothFog(p - vec2(texel.x, 0.0)),
    smoothFog(p + vec2(0.0, texel.y)) - smoothFog(p - vec2(0.0, texel.y))) / (2.0 * texel);
  vec2 local = p - car.xy;
  local = vec2(local.x * car.z + local.y * car.w, local.y * car.z - local.x * car.w);

  vec2 moon = normalize(vec2(-0.55, -0.83));
  float rim = 0.5 - 0.5 * dot(slope, moon) / sqrt(1.0 + dot(slope, slope));
  float shade = veil(p, p + 1.1 * moon, 1.5);
  vec3 light = lamps(p);

  float soil = 0.55 + 0.3 * noise(p * 3.1) + 0.25 * noise(p * 9.7) + 0.25 * noise(p * 31.0);
  float under = smoothstep(0.55, -0.15, length(max(abs(local) - vec2(1.1, 0.68), 0.0)));
  vec3 ground = vec3(0.007, 0.013, 0.014) * soil * (1.0 - 0.75 * under);
  ground += 0.055 * soil * light;

  float body = thread(d);
  float cover = 1.0 - exp(-2.3 * body);
  vec3 sky = mix(vec3(0.018, 0.040, 0.052), vec3(0.34, 0.48, 0.52), shade * shade * (0.15 + 0.85 * rim));
  vec3 seen = mix(ground, sky + light * (0.35 + 0.65 * rim), cover);

  if (showSpin > 0.5) {
    float turn = (255.0 * texture(spin, p / room).r - 128.0) / 127.0;
    float amount = 1.0 - exp(-5.0 * max(0.0, abs(turn) - 0.012));
    vec3 hue = turn > 0.0 ? vec3(1.0, 0.45, 0.12) : vec3(0.1, 0.62, 1.0);
    seen = mix(vec3(0.02, 0.03, 0.035) + 0.12 * cover, hue, amount * (0.55 + 0.45 * cover));
  }

  seen = 1.0 - exp(-1.5 * seen);
  seen = pow(seen, vec3(1.0 / 2.2));

  vec2 at = local / vec2(3.0, 2.25) + 0.5;
  if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) {
    vec4 s = texture(sprite, at);
    seen = seen * (1.0 - s.a) + 0.86 * s.rgb;
    for (float side = -1.0; side < 2.0; side += 2.0) {
      seen += vec3(1.0, 0.85, 0.6) * exp(-90.0 * dot(local - vec2(1.17, 0.46 * side), local - vec2(1.17, 0.46 * side)));
      seen += vec3(1.0, 0.1, 0.05) * exp(-130.0 * dot(local - vec2(-1.2, 0.49 * side), local - vec2(-1.2, 0.49 * side)));
    }
  }
  colour = vec4(seen + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** Draws one frame of fog, its lights and the car. Positions are in metres from the grid's top left. */
export class View {
  #gl;
  #at = {};
  #fog;
  #spin;

  constructor(canvas, sprite) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This demo needs WebGL 2.");
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      gl.attachShader(program, compile(gl, type, source));
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error([gl.getProgramInfoLog(program), ...logs].filter(Boolean).join("\n"));
    }
    gl.useProgram(program);
    for (const name of ["fog", "spin", "sprite", "screen", "corner", "metre", "room", "cells", "car", "showSpin"]) {
      this.#at[name] = gl.getUniformLocation(program, name);
    }
    this.#gl = gl;
    this.#fog = this.#texture(0, gl.LINEAR);
    this.#spin = this.#texture(1, gl.LINEAR);
    this.#texture(2, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sprite);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.uniform1i(this.#at.fog, 0);
    gl.uniform1i(this.#at.spin, 1);
    gl.uniform1i(this.#at.sprite, 2);
  }

  #texture(unit, shrink) {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, shrink);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  #upload(unit, width, height, bytes) {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  }

  draw(sim, window, showSpin) {
    const gl = this.#gl;
    const { width, height } = gl.canvas;
    const { x, y, yaw } = sim.car;
    const wide = sim.nx * sim.detail;
    const high = sim.ny * sim.detail;
    this.#upload(0, wide, high, sim.view("fog"));
    if (showSpin) this.#upload(1, sim.nx, sim.ny, sim.view("spin"));
    gl.viewport(0, 0, width, height);
    gl.uniform2f(this.#at.screen, width, height);
    gl.uniform2f(this.#at.corner, window.x, window.y);
    gl.uniform1f(this.#at.metre, window.metre);
    gl.uniform2f(this.#at.room, sim.width, sim.height);
    gl.uniform2f(this.#at.cells, wide, high);
    gl.uniform4f(this.#at.car, x, y, Math.cos(yaw), Math.sin(yaw));
    gl.uniform1f(this.#at.showSpin, showSpin ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
