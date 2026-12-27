// @ts-nocheck: from before these were typed (docs/wordmark.md)
// Pictures drawn by shaders, for the words that flood the page or print over it.

const SHEET = `attribute vec2 at; varying vec2 uv; void main() { uv = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;
const LOOSE = `attribute vec2 at, from; attribute vec4 tint; varying vec2 where; varying vec4 color; void main() { where = from; color = tint; gl_Position = vec4(at, 0.0, 1.0); }`;

// What a shader starts with that wants noise: `n`, from the texture there is for it.
export const NOISE = `precision highp float;
varying vec2 uv;
uniform vec2 size;
uniform sampler2D noise;
float n(vec2 p) { vec2 i = floor(p), f = fract(p); return texture2D(noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).r; }
float fbm(vec2 p) { return n(p) * 0.5 + n(p * 2.03 + 17.0) * 0.27 + n(p * 4.1 + 41.0) * 0.15 + n(p * 8.3 + 5.0) * 0.08; }
`;

// The canvas it's all shown on, for stage.add() once there's something on it, and
// what draws on it. The device has its memory back when the word is over.
/** @param {import('./stage.mjs').Stage} stage @param {{ finest?: number, most?: number }} [how]  the canvas's */
export function printer(stage, how) {
  const { canvas, W, H, dpr } = stage.canvas(how);
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('no WebGL');
  stage.undo(() => gl.getExtension('WEBGL_lose_context')?.loseContext());
  const shader = (type, text) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    return s;
  };
  const program = (text, loose = false) => { // over the whole of it, or for bits of a picture
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, loose ? LOOSE : SHEET));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, text));
    ['at', 'from', 'tint'].forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'lost');
    return p;
  };
  const whole = gl.createBuffer(), pieces = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, whole);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  // From a drawing, or of a size with nothing in it yet.
  const texture = (from, wrap = gl.CLAMP_TO_EDGE, small = false) => { // small: it's drawn that way too
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [name, v] of [[gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, v);
    if (from instanceof HTMLCanvasElement) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (small) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, from.w, from.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, from.data ?? null);
    return t;
  };
  const noise = texture({ w: 256, h: 256, data: Uint8Array.from({ length: 256 * 256 * 4 }, () => Math.random() * 256) }, gl.REPEAT);
  // `values`: a number, a list of them, or a texture, by name. Onto the screen,
  // or onto a sheet.
  const draw = (p, values, onto = null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto?.frame ?? null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(p);
    let unit = 0;
    for (const [name, v] of Object.entries({ size: [W, H], noise, ...values })) {
      const at = gl.getUniformLocation(p, name);
      if (!at) continue;
      if (typeof v === 'number') gl.uniform1f(at, v);
      else if (Array.isArray(v)) gl[`uniform${v.length}fv`](at, v);
      else { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(at, unit++); }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, whole);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // Over what's on the screen, this many bits of a picture: six corners each, a
  // corner being where it goes, where on the picture it's from, and its color.
  const bits = (p, picture, corners, count) => {
    gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(gl.getUniformLocation(p, 'all'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
    gl.bufferData(gl.ARRAY_BUFFER, corners.subarray(0, count * 48), gl.STREAM_DRAW);
    [[2, 0], [2, 8], [4, 16]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at); });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    gl.disable(gl.BLEND);
    for (const i of [1, 2]) gl.disableVertexAttribArray(i);
  };
  const sheet = () => {
    const face = texture({ w: canvas.width, h: canvas.height }), frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, face, 0);
    return { face, frame };
  };
  return { canvas, W, H, dpr, program, texture, draw, bits, sheet, noise };
}
