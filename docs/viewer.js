// MacAppKit 3D viewer: tiny WebGL2 renderer for .bin preview meshes (no libraries, no network calls besides the mesh).
(function () {
  "use strict";
  const VS = `#version 300 es
  in vec3 q; in vec3 nrm; uniform vec3 mn, sz; uniform mat4 mvp, mv; out vec3 vp; out vec3 vn; out float h;
  void main(){ vec3 p = mn + q / 65535.0 * sz; p.xy -= mn.xy + sz.xy * .5; p.z -= mn.z;
    vec3 y = vec3(p.x, p.z, -p.y); h = p.z / max(sz.z, 1e-3); vec4 v = mv * vec4(y, 1.); vp = v.xyz; vn = mat3(mv) * nrm; gl_Position = mvp * vec4(y, 1.); }`;
  const FS = `#version 300 es
  precision highp float; in vec3 vp; in vec3 vn; in float h; uniform vec3 col; out vec4 o;
  void main(){ vec3 fn = normalize(cross(dFdx(vp), dFdy(vp))); vec3 sn = normalize(vn); if (dot(sn, fn) < 0.) sn = -sn; vec3 n = dot(sn, fn) > .55 ? sn : fn; vec3 v = normalize(-vp);
    vec3 L1 = normalize(vec3(.5,.8,.6)), L2 = normalize(vec3(-.7,.2,-.4));
    float d = max(dot(n,L1),0.)*.75 + max(dot(n,L2),0.)*.25 + .28;
    float s = pow(max(dot(reflect(-L1,n), v),0.), 40.)*.35; float rim = pow(1.-max(dot(n,v),0.), 3.)*.25;
    vec3 c = col * (d * (.86 + .14*h)) + s + rim * vec3(.9,.95,1.);
    o = vec4(pow(c, vec3(1./1.1)), 1.); }`;
  const GVS = `#version 300 es
  in vec2 g; uniform mat4 mvp; uniform float r; out vec2 u; void main(){ u = g; gl_Position = mvp * vec4(g.x*r, 0., g.y*r, 1.); }`;
  const GFS = `#version 300 es
  precision highp float; in vec2 u; uniform float r, cell; uniform vec3 base; out vec4 o;
  void main(){ vec2 w = u * r; vec2 gr = abs(fract(w / cell - .5) - .5) / fwidth(w / cell);
    float line = 1. - min(min(gr.x, gr.y), 1.); float fade = smoothstep(1., .35, length(u));
    float sh = smoothstep(.34, 0., length(u)) * .18;
    o = vec4(base * (1. - sh) - line * .07, fade * .95); }`;

  function sh(gl, t, s) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(x); return x; }
  function prog(gl, v, f) { const p = gl.createProgram(); gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); return p; }
  function persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]; }
  function mul(a, b) { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
  function look(e, c) { const z = norm(sub(e, c)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const hex = h => [1, 3, 5].map(i => Math.pow(parseInt(h.substr(i, 2), 16) / 255, 1.1));

  function normals(pos, idx, nv, nt, sz) { // smooth vertex normals in the Y-up space used by the shader
    const P = i => [pos[i * 3] / 65535 * sz[0], pos[i * 3 + 2] / 65535 * sz[2], -pos[i * 3 + 1] / 65535 * sz[1]], n = new Float32Array(nv * 3);
    for (let t = 0; t < nt; t++) { const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2], A = P(a), B = P(b), C = P(c);
      const f = cross(sub(B, A), sub(C, A)); for (const v of [a, b, c]) { n[v * 3] += f[0]; n[v * 3 + 1] += f[1]; n[v * 3 + 2] += f[2]; } }
    for (let v = 0; v < nv; v++) { const l = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) || 1; n[v * 3] /= l; n[v * 3 + 1] /= l; n[v * 3 + 2] /= l; }
    return n; }
  async function mount(el) {
    const cv = document.createElement("canvas"); el.prepend(cv);
    const gl = cv.getContext("webgl2", { antialias: true, alpha: true });
    if (!gl) { el.classList.add("no3d"); return; }
    let buf; try { buf = await (await fetch(el.dataset.src)).arrayBuffer(); } catch (e) { el.classList.add("no3d"); return; }
    const dv = new DataView(buf), nv = dv.getUint32(4, true), nt = dv.getUint32(8, true);
    const mn = [0, 1, 2].map(i => dv.getFloat32(12 + i * 4, true)), sz = [0, 1, 2].map(i => dv.getFloat32(24 + i * 4, true));
    const pos = new Uint16Array(buf, 36, nv * 3), off = 36 + nv * 6, big = nv > 65535;
    const idx = big ? new Uint32Array(buf.slice(off, off + nt * 12)) : new Uint16Array(buf, off, nt * 3);
    const P = prog(gl, VS, FS), G = prog(gl, GVS, GFS);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    const ql = gl.getAttribLocation(P, "q"); gl.enableVertexAttribArray(ql); gl.vertexAttribPointer(ql, 3, gl.UNSIGNED_SHORT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, normals(pos, idx, nv, nt, sz), gl.STATIC_DRAW);
    const nl = gl.getAttribLocation(P, "nrm"); gl.enableVertexAttribArray(nl); gl.vertexAttribPointer(nl, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const gvao = gl.createVertexArray(); gl.bindVertexArray(gvao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const gl_ = gl.getAttribLocation(G, "g"); gl.enableVertexAttribArray(gl_); gl.vertexAttribPointer(gl_, 2, gl.FLOAT, false, 0, 0);
    const R = Math.max(sz[0], sz[1], sz[2]) * .5, tgt = [0, sz[2] * .46, 0];
    const st = { yaw: .7, pitch: .38, dist: R * (el.classList.contains("hv") ? 3.9 : 4.4), auto: true, col: hex(el.dataset.color || "#e8713c") };
    const home = { ...st };
    const U = n => gl.getUniformLocation(P, n), UG = n => gl.getUniformLocation(G, n);
    function draw() {
      const w = cv.clientWidth * devicePixelRatio | 0, h = cv.clientHeight * devicePixelRatio | 0;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const e = [tgt[0] + st.dist * Math.cos(st.pitch) * Math.sin(st.yaw), tgt[1] + st.dist * Math.sin(st.pitch), tgt[2] + st.dist * Math.cos(st.pitch) * Math.cos(st.yaw)];
      const v = look(e, tgt), p = persp(.62, w / h, R * .05, R * 40), mvp = mul(p, v);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      gl.useProgram(G); gl.bindVertexArray(gvao); const gr = Math.max(R * 2.6, 60);
      gl.uniformMatrix4fv(UG("mvp"), false, mvp); gl.uniform1f(UG("r"), gr); gl.uniform1f(UG("cell"), 10);
      gl.uniform3fv(UG("base"), [.93, .92, .9]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.useProgram(P); gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(U("mvp"), false, mvp); gl.uniformMatrix4fv(U("mv"), false, v);
      gl.uniform3fv(U("mn"), mn); gl.uniform3fv(U("sz"), sz); gl.uniform3fv(U("col"), st.col);
      gl.drawElements(gl.TRIANGLES, nt * 3, big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
    }
    let last = 0, visible = true;
    new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(el);
    function loop(t) { if (visible && st.auto) st.yaw += Math.min(t - last, 50) * .00035; last = t; if (visible) draw(); requestAnimationFrame(loop); }
    requestAnimationFrame(loop);
    const pts = new Map(); let pinch = 0;
    const stop = () => { st.auto = false; el.classList.add("used"); };
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); stop(); });
    cv.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return; const [x, y] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) st.dist = clampD(st.dist * pinch / d); pinch = d; return; }
      st.yaw -= (e.clientX - x) * .008; st.pitch = Math.max(-.2, Math.min(1.45, st.pitch + (e.clientY - y) * .008));
    });
    const up = e => { pts.delete(e.pointerId); pinch = 0; };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    const clampD = d => Math.max(R * 1.4, Math.min(R * 9, d));
    cv.addEventListener("wheel", e => { if ("nowheel" in el.dataset && !e.ctrlKey) return; e.preventDefault(); stop(); st.dist = clampD(st.dist * Math.exp(e.deltaY * .0012)); }, { passive: false });
    cv.addEventListener("dblclick", () => Object.assign(st, home, { col: st.col }));
    el.querySelectorAll("[data-col]").forEach(b => b.onclick = () => { st.col = hex(b.dataset.col); el.querySelectorAll("[data-col]").forEach(x => x.classList.toggle("on", x === b)); });
    const rs = el.querySelector("[data-reset]"); if (rs) rs.onclick = () => Object.assign(st, home, { col: st.col });
    el.classList.add("ready");
  }
  const go = () => document.querySelectorAll(".v3d[data-src]").forEach(mount);
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go) : go();
})();
