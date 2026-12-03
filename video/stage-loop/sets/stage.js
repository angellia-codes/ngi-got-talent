// Spotlight stage: velvet curtain, glossy stage floor, four sweeping gold beams in haze, dust caught
// in the light, a proscenium (valance + legs) and footlights. A seamless loop: every moving value is
// a function of theta = 2*pi*t/T with integer harmonics, so frame T == frame 0.
import * as G from '../lib/gl.js';
import * as M from '../lib/motion.js';
const { THREE } = G;

export const T = 20;                       // loop length, seconds
const TAU = Math.PI * 2;

const PAL = {
  base: 0x210100, primary: 0x8c0902, secondary: 0xb14136, gold: 0xe6a341, goldLight: 0xfece79,
};

// ------------------------------------------------------------------ shared GLSL noise
const NOISE = /* glsl */ `
float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
`;

// ------------------------------------------------------------------ beam rig
// Fixtures hang above the frame, behind the valance. Each aims at a floor point that traces a
// slow integer-harmonic path, so the sweep closes on itself at T.
const FIXTURES = [
  { x: -5.2, color: PAL.gold,      aim: [-2.6, 1.6, 1, 1, 0.0, 0.9, 0.0], power: 1.0 },
  { x: -1.7, color: PAL.goldLight, aim: [ 0.9, 2.3, 1, 2, 1.9, 0.7, 0.6], power: 0.8 },
  { x:  1.7, color: PAL.goldLight, aim: [-0.9, 2.3, 1, 2, 4.4, 0.7, 2.2], power: 0.8 },
  { x:  5.2, color: PAL.gold,      aim: [ 2.6, 1.6, 1, 1, 3.1, 0.9, 3.4], power: 1.0 },
];
const FIX_Y = 7.4, FIX_Z = 2.2, BEAM_LEN = 11, BEAM_R = 0.72;

function beamMaterial(color) {
  const c = new THREE.Color(color);
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: c }, uGain: { value: 1 }, uLoop: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vN; varying float vAxis;
      void main(){
        vAxis = -position.y / ${BEAM_LEN.toFixed(1)};
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: NOISE + '\n' + /* glsl */ `
      uniform vec3 uColor; uniform float uGain; uniform vec3 uLoop;
      varying vec3 vWorld; varying vec3 vN; varying float vAxis;
      void main(){
        if (vWorld.y < 0.0) discard;
        vec3 V = normalize(cameraPosition - vWorld);
        float edge = pow(abs(dot(normalize(vN), V)), 3.2);            // soft cone edge, hot core
        float along = smoothstep(0.0, 0.1, vAxis) * mix(1.7, 0.38, smoothstep(0.05, 0.9, vAxis));
        float floorFade = smoothstep(0.0, 0.6, vWorld.y) * 0.6 + 0.4;    // brighter where it meets the pool
        float n = fbm(vWorld * vec3(1.3, 0.55, 1.3) + uLoop);
        float haze = 0.12 + 4.2 * n * n * n;
        float a = 0.15 * uGain * edge * along * haze * floorFade;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
  });
}

// ------------------------------------------------------------------ the set
export function stageSet() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0000);
  scene.fog = new THREE.FogExp2(0x0e0100, 0.035);
  const cam = G.camera(30, 0.1, 120);

  scene.add(new THREE.HemisphereLight(0x7a1a10, 0x100000, 0.35));
  // raking light from each wing, nearly parallel to the curtain, so every fold has a lit and a dark side
  for (const sx of [-1, 1]) {
    const rake = new THREE.DirectionalLight(0xff6a3a, 0.9);
    rake.position.set(sx * 10, 4, -0.6); rake.target.position.set(0, 2.5, -2.2);
    scene.add(rake); scene.add(rake.target);
  }

  // --- curtain: CPU-displaced folds, a slow travelling ripple, velvet sheen
  const CW = 26, CH = 11, SX = 300, SY = 22;
  const curtainGeo = new THREE.PlaneGeometry(CW, CH, SX, SY);
  curtainGeo.translate(0, CH / 2 - 0.05, 0);
  const base = Float32Array.from(curtainGeo.attributes.position.array);
  const curtain = new THREE.Mesh(curtainGeo, new THREE.MeshPhysicalMaterial({
    color: 0x4a0603, roughness: 0.8, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xe0703c),
  }));
  curtain.position.z = -2.2;
  scene.add(curtain);
  // irregular fold spacing, fixed at build time
  const foldPhase = (x) => x * 3.1 + 0.9 * Math.sin(x * 0.41 + 1.3) + 0.5 * Math.sin(x * 1.13);

  // --- floor: glossy dark stage with a lip; darkness beyond it
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 4.4), new THREE.MeshStandardMaterial({
    color: 0x2a140c, roughness: 0.6, metalness: 0.0,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -0.05);
  scene.add(floor);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(30, 0.5, 0.08), new THREE.MeshStandardMaterial({ color: 0x160100, roughness: 0.6 }));
  lip.position.set(0, -0.25, 2.15); scene.add(lip);

  // --- footlights along the stage edge (small, warm; bloom gives them their halo)
  const footMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.goldLight).multiplyScalar(1.1), fog: false });
  const foot = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 8, 6), footMat, 41);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 41; i++) { m4.makeTranslation(-12 + i * 0.6, 0.03, 2.12); foot.setMatrixAt(i, m4); }
  scene.add(foot);

  // --- proscenium: valance and two side legs (parallax as the camera drifts)
  const velvetDark = new THREE.MeshPhysicalMaterial({ color: 0x3a0402, roughness: 0.85, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x9c2a18) });
  const valGeo = new THREE.PlaneGeometry(16, 2.6, 160, 4);
  { const p = valGeo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.06 * Math.sin(p.getX(i) * 4.2 + 0.6 * Math.sin(p.getX(i) * 0.9))); valGeo.computeVertexNormals(); }
  const valance = new THREE.Mesh(valGeo, velvetDark);
  valance.position.set(0, 3.12 + 1.3, 3.6); scene.add(valance);
  const legGeo = new THREE.PlaneGeometry(2.4, 6, 40, 4);
  { const p = legGeo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.12 * Math.sin(p.getX(i) * 5.0)); legGeo.computeVertexNormals(); }
  const legL = new THREE.Mesh(legGeo, velvetDark); legL.position.set(-4.75, 3, 3.4); scene.add(legL);
  const legR = new THREE.Mesh(legGeo, velvetDark); legR.position.set(4.75, 3, 3.4); scene.add(legR);

  // --- beams + their spotlights
  const coneGeo = new THREE.ConeGeometry(BEAM_R, BEAM_LEN, 64, 24, true);
  coneGeo.translate(0, -BEAM_LEN / 2, 0);               // apex at the origin, pointing -y
  const beams = FIXTURES.map((f) => {
    const mesh = new THREE.Mesh(coneGeo, beamMaterial(f.color));
    mesh.position.set(f.x, FIX_Y, FIX_Z);
    scene.add(mesh);
    const light = new THREE.SpotLight(f.color, 0, 0, Math.atan(BEAM_R / BEAM_LEN) * 1.35, 1.0, 1.1);
    light.position.copy(mesh.position);
    scene.add(light); scene.add(light.target);
    return { f, mesh, light };
  });

  // --- a soft wash on the curtain behind the act, breathing slowly
  const wash = new THREE.SpotLight(0xff8a4a, 0, 0, 0.5, 1.0, 1.0);
  wash.position.set(0, 6.5, 6); wash.target.position.set(0, 2.2, -2.2);
  scene.add(wash); scene.add(wash.target);

  // --- dust: drifting motes that only show where a beam passes through them
  const N = 1400, rnd = M.mulberry32(77);
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    pos.set([(rnd() - 0.5) * 13, rnd() * 6.2, -1.8 + rnd() * 4.2], i * 3);
    seed.set([rnd() * TAU, rnd() * TAU, 1 + Math.floor(rnd() * 2), 0.5 + rnd()], i * 4);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const dustU = {
    uTheta: { value: 0 },
    uApex: { value: FIXTURES.map(() => new THREE.Vector3()) },
    uDir: { value: FIXTURES.map(() => new THREE.Vector3()) },
    uCol: { value: FIXTURES.map((f) => new THREE.Color(f.color)) },
    uScale: { value: M.H / 2 },
  };
  const dust = new THREE.Points(dustGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: dustU,
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform float uTheta; uniform vec3 uApex[4]; uniform vec3 uDir[4]; uniform vec3 uCol[4]; uniform float uScale;
      varying vec3 vC;
      void main(){
        float k = seed.z;
        vec3 p = position + vec3(0.22 * sin(uTheta * k + seed.x), 0.35 * sin(uTheta * k + seed.y), 0.18 * cos(uTheta + seed.x));
        vec3 c = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          vec3 d = p - uApex[i]; float along = dot(d, uDir[i]);
          float r = length(d - uDir[i] * along), R = along * ${(BEAM_R / BEAM_LEN).toFixed(4)};
          c += uCol[i] * smoothstep(R, R * 0.35, r) * step(0.5, along);
        }
        float tw = 0.55 + 0.45 * sin(uTheta * (2.0 + k) + seed.y * 3.0);
        vC = c * tw * seed.w;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(0.05 * uScale / -mv.z, 1.5, 5.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main(){ vec2 q = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.1, length(q)); gl_FragColor = vec4(vC * a * 1.6, 1.0); }`,
  }));
  scene.add(dust);

  const tmpTarget = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), q = new THREE.Quaternion();

  return {
    scene, camera: cam, bloom: 0.4, bloomThreshold: 0.72, bloomRadius: 0.7,
    update(t) {
      const th = (TAU * t) / T;

      // camera: a slow Lissajous drift, never far from the audience's eye line
      G.lookFrom(cam, [0.55 * Math.sin(th), 1.72 + 0.1 * Math.sin(2 * th + 0.5), 9.6 + 0.35 * Math.cos(th)],
        [0.2 * Math.sin(th + 0.8), 1.95 + 0.05 * Math.sin(2 * th), 0], 0.004 * Math.sin(th + 1.1));

      // curtain folds + travelling ripple (one wave across the loop; a second at 2x, quieter)
      const P = curtainGeo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = base[i * 3], y = base[i * 3 + 1];
        const hang = 0.75 + 0.25 * (y / CH);                          // folds deepest up top where it gathers
        const z = 0.3 * hang * Math.sin(foldPhase(x))
          + 0.05 * Math.sin(x * 0.7 - th + y * 0.12) * (1 - y / CH)
          + 0.025 * Math.sin(x * 1.6 + 2 * th + 0.8) * (1 - y / CH);
        P.setZ(i, z);
      }
      P.needsUpdate = true; curtainGeo.computeVertexNormals();

      // beams: aim, sweep, breathe
      const loop = new THREE.Vector3(1.4 * Math.cos(th), 1.4 * Math.sin(th), 0.6 * Math.sin(th));
      beams.forEach(({ f, mesh, light }, i) => {
        const [cx, ax, nx, nz, phx, az, phz] = f.aim;
        tmpTarget.set(cx + ax * Math.sin(nx * th + phx), 0, 0.2 + az * Math.cos(nz * th + phz));
        const dir = tmpTarget.clone().sub(mesh.position).normalize();
        q.setFromUnitVectors(down, dir); mesh.quaternion.copy(q);
        const breathe = 0.82 + 0.18 * Math.sin(th * (i % 2 ? 2 : 1) + i * 1.7);
        mesh.material.uniforms.uGain.value = f.power * breathe;
        mesh.material.uniforms.uLoop.value.copy(loop).addScalar(i * 3.7);
        light.target.position.copy(tmpTarget);
        light.intensity = 170 * f.power * breathe;
        dustU.uApex.value[i].copy(mesh.position);
        dustU.uDir.value[i].copy(dir);
      });
      wash.intensity = 30 * (0.8 + 0.2 * Math.sin(th + 0.4));
      dustU.uTheta.value = th;
    },
  };
}
