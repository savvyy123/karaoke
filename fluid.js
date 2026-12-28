// WebGL2 の流体。白い紙の上でインクが混ざる。
// インクは OKLab で「明るさ・色み×2・量」を持ち、混ざったあとで鮮やかさを補正する。
const MAX_SPLATS = 16;

const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 o;
uniform float aspect;
vec2 pos() { return vec2(uv.x * aspect, uv.y); }
`;

// 力を加える：うねり・漂い・細かい渦・噴き出し・渦の強調
const FORCE = HEAD + `
uniform sampler2D vel;
uniform vec2 px;
uniform float dt, time, drag, swell, drift, curlAmt;
uniform int count;
uniform vec4 jets[${MAX_SPLATS}];   // xy = 場所, zw = 力
uniform float jetRadius;

float hash(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 e = vec2(0, 1);
  return mix(
    mix(mix(hash(i), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
    mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y),
    f.z);
}
vec2 curl(vec2 p, float freq, float t) {
  const float e = 0.08;
  vec3 q = vec3(p * freq, t);
  float x = noise(q + vec3(e, 0, 0)) - noise(q - vec3(e, 0, 0));
  float y = noise(q + vec3(0, e, 0)) - noise(q - vec3(0, e, 0));
  return vec2(y, -x) / (2.0 * e);
}
float w(vec2 c) {
  return (texture(vel, c + vec2(px.x, 0)).y - texture(vel, c - vec2(px.x, 0)).y
        - texture(vel, c + vec2(0, px.y)).x + texture(vel, c - vec2(0, px.y)).x) * 0.5;
}
void main() {
  vec2 p = pos();
  vec2 v = texture(vel, uv).xy;
  vec2 f = curl(p, 1.3, time * 0.22) * swell
         + curl(p + 7.0, 2.2, time * 0.07) * drift
         + curl(p + 3.0, 11.0, time * 0.9) * curlAmt;
  for (int i = 0; i < count; i++) {
    vec2 d = p - jets[i].xy;
    f += jets[i].zw * exp(-dot(d, d) / (jetRadius * jetRadius));
  }
  float c = w(uv);
  vec2 g = vec2(abs(w(uv + vec2(px.x, 0))) - abs(w(uv - vec2(px.x, 0))),
                abs(w(uv + vec2(0, px.y))) - abs(w(uv - vec2(0, px.y))));
  g /= length(g) + 1e-5;
  f += vec2(g.y, -g.x) * c * (5.0 + 14.0 * curlAmt);
  v = (v + f * dt) * exp(-drag * dt);
  o = vec4(clamp(v, -3.0, 3.0), 0, 1);
}`;

const DIVERGENCE = HEAD + `
uniform sampler2D vel;
uniform vec2 px;
void main() {
  float d = texture(vel, uv + vec2(px.x, 0)).x - texture(vel, uv - vec2(px.x, 0)).x
          + texture(vel, uv + vec2(0, px.y)).y - texture(vel, uv - vec2(0, px.y)).y;
  o = vec4(d * 0.5, 0, 0, 1);
}`;

// 画面の外は圧力0。インクは端で跳ね返らず、外へ流れ出る
const SAMPLE_P = `
float P(vec2 c) {
  vec2 s = step(vec2(0), c) * step(c, vec2(1));
  return texture(prs, c).x * s.x * s.y;
}`;
const PRESSURE = HEAD + `
uniform sampler2D prs, div;
uniform vec2 px;` + SAMPLE_P + `
void main() {
  float s = P(uv + vec2(px.x, 0)) + P(uv - vec2(px.x, 0)) + P(uv + vec2(0, px.y)) + P(uv - vec2(0, px.y));
  o = vec4((s - texture(div, uv).x) * 0.25, 0, 0, 1);
}`;

// 圧力で整えた流れ(xy)と、湧き出しで外へ広がる流れを足したもの(zw)を書き出す
const PROJECT = HEAD + `
uniform sampler2D prs, vel;
uniform vec2 px;
uniform int count;
uniform vec4 wells[${MAX_SPLATS}];  // xy = 場所, z = 半径, w = 強さ` + SAMPLE_P + `
void main() {
  vec2 g = vec2(P(uv + vec2(px.x, 0)) - P(uv - vec2(px.x, 0)), P(uv + vec2(0, px.y)) - P(uv - vec2(0, px.y)));
  vec2 v = texture(vel, uv).xy - 0.5 * g;
  vec2 u = v, p = pos();
  for (int i = 0; i < count; i++) {
    vec2 d = p - wells[i].xy;
    float r2 = dot(d, d) + 1e-6;
    u += d / r2 * wells[i].w * (1.0 - exp(-r2 / (wells[i].z * wells[i].z)));
  }
  o = vec4(v, u);
}`;

const ADVECT_VEL = HEAD + `
uniform sampler2D vel;
uniform float dt;
void main() {
  vec2 c = uv - texture(vel, uv).zw * dt / vec2(aspect, 1);
  o = vec4(texture(vel, c).xy, 0, 1);
}`;

// インクを運ぶ。にじみすぎないよう Catmull-Rom で読み、周りの値の範囲に収める
const ADVECT_DYE = HEAD + `
uniform sampler2D vel, dye;
uniform vec2 px;
uniform float dt, fade;
uniform int count;
uniform vec4 splats[${MAX_SPLATS}]; // xy = 場所, z = 半径, w = 量
uniform vec3 colors[${MAX_SPLATS}];
vec4 sharp(vec2 c) {
  vec2 s = c / px, b = floor(s - 0.5) + 0.5, f = s - b;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 c0 = (b - 1.0) * px, c12 = (b + w2 / w12) * px, c3 = (b + 2.0) * px;
  vec4 m = texture(dye, c12);
  vec4 r = m * w12.x * w12.y
    + texture(dye, vec2(c12.x, c0.y)) * w12.x * w0.y + texture(dye, vec2(c12.x, c3.y)) * w12.x * w3.y
    + texture(dye, vec2(c0.x, c12.y)) * w0.x * w12.y + texture(dye, vec2(c3.x, c12.y)) * w3.x * w12.y;
  r /= w12.x * w12.y + w12.x * (w0.y + w3.y) + w12.y * (w0.x + w3.x);
  vec4 t0 = texture(dye, b * px), t1 = texture(dye, (b + vec2(1, 0)) * px);
  vec4 t2 = texture(dye, (b + vec2(0, 1)) * px), t3 = texture(dye, (b + 1.0) * px);
  return clamp(r, min(min(t0, t1), min(t2, t3)), max(max(t0, t1), max(t2, t3)));
}
void main() {
  vec2 c = uv - texture(vel, uv).zw * dt / vec2(aspect, 1);
  vec2 inside = step(vec2(0), c) * step(c, vec2(1));
  vec4 d = sharp(c) * inside.x * inside.y * exp(-fade * dt);
  vec2 p = pos();
  for (int i = 0; i < count; i++) {
    vec2 q = p - splats[i].xy;
    float a = splats[i].w * exp(-dot(q, q) / (splats[i].z * splats[i].z));
    d += vec4(colors[i], 1) * a;
  }
  d *= min(1.0, 4.0 / max(d.w, 1e-4)); // 濃くなりすぎない上限
  o = d;
}`;

const SHOW = HEAD + `
uniform sampler2D dye;
uniform float opacity, vividness, chroma;
uniform vec4 clear[2];              // 文字の場所。xy = 中心, zw = 幅と高さの半分
uniform vec2 clearAmt;
float behind(vec4 box) {
  float r = length(max(abs(pos() - box.xy) - box.zw, 0.0));
  return 1.0 - smoothstep(0.0, 0.07, r);
}
void main() {
  vec4 d = texture(dye, uv);
  d *= (1.0 - clearAmt.x * behind(clear[0])) * (1.0 - clearAmt.y * behind(clear[1]));
  vec3 lab = d.xyz / max(d.w, 1e-4);
  float c = length(lab.yz);
  lab.yz *= mix(1.0, clamp(chroma / max(c, 1e-4), 1.0, 3.0), vividness);
  lab.x -= 0.05 * smoothstep(0.8, 3.0, d.w);
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  vec3 ink = clamp(vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s), 0.0, 1.0);
  vec3 lin = mix(vec3(1), ink, 1.0 - exp(-d.w * opacity));
  vec3 rgb = mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o = vec4(rgb + (n - 0.5) / 255.0, 1);
}`;

const hexToOklab = (hex) => rgbToOklab(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

function rgbToOklab(...rgb) {
  const [r, g, b] = rgb.map((n) => {
    const v = n / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

class Fluid {
  constructor(canvas, cfg) {
    this.canvas = canvas;
    this.cfg = cfg;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('このブラウザでは流体を表示できません');
    gl.bindVertexArray(gl.createVertexArray());
    this.prog = {};
    const sources = { FORCE, DIVERGENCE, PRESSURE, PROJECT, ADVECT_VEL, ADVECT_DYE, SHOW };
    for (const [name, src] of Object.entries(sources)) this.prog[name] = this.program(src);
    this.resize();
  }

  program(frag) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(p, i);
      loc[u.name.replace('[0]', '')] = { at: gl.getUniformLocation(p, u.name), type: u.type };
    }
    return { p, loc };
  }

  target(w, h) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const k of ['TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER']) gl.texParameteri(gl.TEXTURE_2D, gl[k], gl.LINEAR);
    for (const k of ['TEXTURE_WRAP_S', 'TEXTURE_WRAP_T']) gl.texParameteri(gl.TEXTURE_2D, gl[k], gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  copy(from, to) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  }

  // 窓の大きさが変わっても、描いたインクは残す
  resize() {
    const c = this.canvas, ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(c.clientWidth * ratio)), h = Math.max(1, Math.round(c.clientHeight * ratio));
    if (this.dye && c.width === w && c.height === h) return;
    c.width = w;
    c.height = h;
    this.aspect = w / h;
    const old = { vel: this.vel, dye: this.dye, prs: this.prs, div: this.div };
    const size = (height) => {
      const hh = Math.min(height, h);
      return [Math.max(1, Math.round(hh * this.aspect)), hh];
    };
    const sim = size(this.cfg.simHeight), ink = size(this.cfg.dyeHeight);
    this.vel = [this.target(...sim), this.target(...sim)];
    this.prs = [this.target(...sim), this.target(...sim)];
    this.dye = [this.target(...ink), this.target(...ink)];
    this.div = this.target(...sim);
    if (old.dye) {
      this.copy(old.vel[0], this.vel[0]);
      this.copy(old.dye[0], this.dye[0]);
      for (const t of [...old.vel, ...old.dye, ...old.prs, old.div]) {
        this.gl.deleteTexture(t.tex);
        this.gl.deleteFramebuffer(t.fbo);
      }
    }
  }

  draw(name, out, uniforms) {
    const gl = this.gl, { p, loc } = this.prog[name];
    gl.useProgram(p);
    let unit = 0;
    for (const [key, v] of Object.entries({ aspect: this.aspect, ...uniforms })) {
      const u = loc[key];
      if (!u) continue;
      if (u.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v.tex);
        gl.uniform1i(u.at, unit++);
      } else if (u.type === gl.INT) gl.uniform1i(u.at, v);
      else if (u.type === gl.FLOAT) gl.uniform1f(u.at, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fbo : null);
    gl.viewport(0, 0, out ? out.w : this.canvas.width, out ? out.h : this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // m = main.js が音から決めた動き
  step(dt, m) {
    const { vel, prs, dye, div, cfg } = this;
    const px = [1 / div.w, 1 / div.h];
    this.draw('FORCE', vel[1], {
      vel: vel[0], px, dt, time: m.time, drag: cfg.drag, swell: m.swell, drift: m.drift, curlAmt: m.curl,
      count: m.jets.length / 4, jets: m.jets, jetRadius: m.jetRadius,
    });
    this.draw('DIVERGENCE', div, { vel: vel[1], px });
    for (let i = 0; i < cfg.pressureSteps; i++) {
      this.draw('PRESSURE', prs[1], { prs: prs[0], div, px });
      prs.reverse();
    }
    this.draw('PROJECT', vel[0], { prs: prs[0], vel: vel[1], px, count: m.wells.length / 4, wells: m.wells });
    this.draw('ADVECT_DYE', dye[1], {
      vel: vel[0], dye: dye[0], px: [1 / dye[0].w, 1 / dye[0].h], dt, fade: cfg.fade,
      count: m.splats.length / 4, splats: m.splats, colors: m.colors,
    });
    dye.reverse();
    this.draw('ADVECT_VEL', vel[1], { vel: vel[0], dt });
    vel.reverse();
  }

  show(chroma, boxes, amounts) {
    this.draw('SHOW', null, {
      dye: this.dye[0], opacity: this.cfg.opacity, vividness: this.cfg.vividness, chroma, clear: boxes, clearAmt: amounts,
    });
  }
}
