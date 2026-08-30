/* ------------------------------------------------------------------ */
/*  ULTRON 3D CORE — Interactive three.js centerpiece                  */
/*  A rotating geometric core with wireframe, rings, particles,        */
/*  and state-driven animations (idle / thinking / responding).        */
/* ------------------------------------------------------------------ */

import { useRef, useMemo, Suspense, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/* ─── Types ───────────────────────────────────────────────────────── */

export type CoreState = 'idle' | 'thinking' | 'responding' | 'alert';

interface UltronCore3DProps {
  state?: CoreState;
  /** Normalized mouse position [-1, 1] from the popup */
  mouse?: { x: number; y: number };
  /** Incremented on click to trigger a burst effect */
  burstTrigger?: number;
}

/* ─── State color map ─────────────────────────────────────────────── */

const STATE_COLORS: Record<CoreState, THREE.Color> = {
  idle: new THREE.Color('#CC3333'),       // muted Ultron red
  thinking: new THREE.Color('#FF6B35'),    // orange pulse
  responding: new THREE.Color('#FF2222'),  // bright red
  alert: new THREE.Color('#FF0040'),       // urgent crimson
};

/* ─── Inner Core ──────────────────────────────────────────────────── */

interface InnerCoreProps {
  color: THREE.Color;
  pulseScale: number;
  emissiveIntensity: number;
  wireOpacity: number;
}

function InnerCore({ color, pulseScale, emissiveIntensity, wireOpacity }: InnerCoreProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const wireRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * 0.25;
      meshRef.current.rotation.x += delta * 0.12;
    }
    if (wireRef.current) {
      wireRef.current.rotation.y -= delta * 0.35;
      wireRef.current.rotation.z += delta * 0.18;
    }
  });

  return (
    <group>
      {/* Solid inner dodecahedron */}
      <mesh ref={meshRef} scale={[pulseScale, pulseScale, pulseScale]}>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial
          color={color}
          roughness={0.25}
          metalness={0.15}
          emissive={color}
          emissiveIntensity={emissiveIntensity}
        />
      </mesh>

      {/* Wireframe overlay — icosahedron, slightly larger */}
      <mesh ref={wireRef} scale={[pulseScale * 1.06, pulseScale * 1.06, pulseScale * 1.06]}>
        <icosahedronGeometry args={[0.5, 1]} />
        <meshBasicMaterial
          color={color}
          wireframe
          transparent
          opacity={wireOpacity}
        />
      </mesh>
    </group>
  );
}

/* ─── Orbital Rings ───────────────────────────────────────────────── */

function OrbitalRings({ color, opacity: baseOpacity }: { color: THREE.Color; opacity: number }) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.x += delta * 0.15;
      groupRef.current.rotation.y += delta * 0.2;
      groupRef.current.rotation.z += delta * 0.1;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Ring 1 — equatorial */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.72, 0.008, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={baseOpacity} />
      </mesh>

      {/* Ring 2 — tilted */}
      <mesh rotation={[Math.PI / 2.8, Math.PI / 5, 0]}>
        <torusGeometry args={[0.82, 0.006, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={baseOpacity * 0.7} />
      </mesh>

      {/* Ring 3 — tilted opposite */}
      <mesh rotation={[Math.PI / 1.6, -Math.PI / 4, 0]}>
        <torusGeometry args={[0.9, 0.005, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={baseOpacity * 0.5} />
      </mesh>
    </group>
  );
}

/* ─── Particle Field — GPU-animated via ShaderMaterial ────────────── */

/* Vertex shader: orbital rotation + vertical bob + mouse parallax all on GPU.
   Each particle gets an initial position (sphere shell), an orbital speed,
   and a bob phase baked at init time. The JS side only ticks a uniform clock. */

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSpeed;
  attribute float aPhase;
  varying vec3 vColor;

  uniform float uTime;
  uniform float uMouseX;
  uniform float uMouseY;

  void main() {
    /* --- orbital rotation around Y axis --- */
    float angle = uTime * aSpeed;
    float cs = cos(angle);
    float sn = sin(angle);
    vec3 pos = position;
    pos.x = position.x * cs - position.z * sn;
    pos.z = position.z * cs + position.x * sn;

    /* --- vertical bob --- */
    pos.y += sin(uTime * 80.0 + aPhase) * 0.015;

    /* --- mouse parallax (subtle rotation of whole field) --- */
    float ry = uMouseX * 0.06;
    float rx = uMouseY * 0.06;
    float cry = cos(ry), sry = sin(ry);
    float crx = cos(rx), srx = sin(rx);
    /* rotate around Y */
    float x1 = pos.x * cry - pos.z * sry;
    float z1 = pos.z * cry + pos.x * sry;
    /* rotate around X */
    float y2 = pos.y * crx - z1 * srx;
    float z2 = z1 * crx + pos.y * srx;
    pos.x = x1;
    pos.y = y2;
    pos.z = z2;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    vColor = color;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;

  void main() {
    /* soft round point with falloff */
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float alpha = 1.0 - smoothstep(0.0, 1.0, d);
    alpha *= 0.55;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

interface ParticleFieldGPUProps {
  color: THREE.Color;
  mouse: { x: number; y: number };
  particleSize: number;
}

function ParticleField({ color, mouse, particleSize }: ParticleFieldGPUProps) {
  const pointsRef = useRef<THREE.Points>(null);

  /* Build geometry + attributes once per color change */
  const geometry = useMemo(() => {
    const count = 180;
    const pos   = new Float32Array(count * 3);
    const col   = new Float32Array(count * 3);
    const speed = new Float32Array(count);
    const phase = new Float32Array(count);
    const base  = new THREE.Color(color);

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi   = Math.acos(2 * Math.random() - 1);
      const r     = 1.1 + Math.random() * 1.5;
      pos[i * 3]     = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * r;
      pos[i * 3 + 2] = Math.cos(phi) * r;
      const b = 0.25 + Math.random() * 0.75;
      col[i * 3]     = base.r * b;
      col[i * 3 + 1] = base.g * b;
      col[i * 3 + 2] = base.b * b;
      speed[i] = 0.12 + 0.06 * (i % 7) / 7;
      phase[i] = i * 7.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color',    new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSpeed',   new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aPhase',   new THREE.BufferAttribute(phase, 1));
    return geo;
  }, [color]);

  /* Shader material — uniforms updated every frame */
  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime:   { value: 0 },
        uMouseX: { value: 0 },
        uMouseY: { value: 0 },
      },
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }, []);

  /* GPU clock — only tick uniforms, no geometry writes */
  useFrame((_, delta) => {
    const mat = material;
    mat.uniforms.uTime.value += delta;
    /* exponential ease on mouse */
    mat.uniforms.uMouseX.value += (mouse.x * 0.06 - mat.uniforms.uMouseX.value) * 0.03;
    mat.uniforms.uMouseY.value += (mouse.y * 0.06 - mat.uniforms.uMouseY.value) * 0.03;
  });

  return (
    <points ref={pointsRef} geometry={geometry} material={material} />
  );
}

/* ─── Outer HUD Ring — fully memoized sub-geometry ────────────────── */

function HudRing({ color, opacity }: { color: THREE.Color; opacity: number }) {
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (ringRef.current) ringRef.current.rotation.z -= delta * 0.06;
  });

  // Pre-compute dashed ticks — stable across renders
  const dashes = useMemo(() => {
    const count = 48;
    const radius = 1.1;
    const items: { x: number; z: number; rot: number; big: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      items.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        rot: angle + Math.PI / 2,
        big: i % 8 === 0,
      });
    }
    return items;
  }, []);

  return (
    <group>
      {/* Thin continuous ring */}
      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.1, 0.004, 8, 120]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>

      {/* Dashed ticks — stable keys */}
      {dashes.map((d, i) => (
        <mesh key={i} position={[d.x, 0, d.z]} rotation={[0, 0, d.rot]}>
          <boxGeometry args={[d.big ? 0.04 : 0.02, 0.004, 0.004]} />
          <meshBasicMaterial color={color} transparent opacity={d.big ? 0.55 : 0.28} />
        </mesh>
      ))}
    </group>
  );
}

/* ─── Burst Effect ────────────────────────────────────────────────── */

function BurstEffect({ trigger, color: burstColor }: { trigger: number; color: THREE.Color }) {
  const pointsRef = useRef<THREE.Points>(null);
  const lifeRef = useRef(0);
  const activeRef = useRef(false);
  const prevTriggerRef = useRef(trigger);

  // Pre-compute positions AND velocities once
  const { positions, velocities } = useMemo(() => {
    const count = 60;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = pos[i * 3 + 1] = pos[i * 3 + 2] = 0;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 1.5 + Math.random() * 2.5;
      vel[i * 3]     = Math.sin(phi) * Math.cos(theta) * speed;
      vel[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
      vel[i * 3 + 2] = Math.cos(phi) * speed;
    }
    return { positions: pos, velocities: vel };
  }, []);

  /* trigger engine */
  useEffect(() => {
    if (trigger > prevTriggerRef.current) {
      prevTriggerRef.current = trigger;
      activeRef.current = true;
      lifeRef.current = 0;
      const pos = pointsRef.current?.geometry.attributes.position.array as Float32Array | undefined;
      if (pos) { for (let i = 0; i < pos.length; i++) pos[i] = 0; }
      pointsRef.current!.geometry.attributes.position.needsUpdate = true;
      (pointsRef.current!.material as THREE.PointsMaterial).opacity = 0.8;
    }
  }, [trigger]);

  useFrame((_, delta) => {
    if (!pointsRef.current || !activeRef.current) return;
    lifeRef.current += delta;
    const life = lifeRef.current;
    const maxLife = 1.0;

    if (life > maxLife) {
      activeRef.current = false;
      (pointsRef.current.material as THREE.PointsMaterial).opacity = 0;
      return;
    }

    const pos = pointsRef.current.geometry.attributes.position.array as Float32Array;
    const fade = 1 - life / maxLife;
    const damping = 1 - delta * 1.8;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i]     += velocities[i] * delta;
      pos[i + 1] += velocities[i + 1] * delta;
      pos[i + 2] += velocities[i + 2] * delta;
      velocities[i]     *= damping;
      velocities[i + 1] *= damping;
      velocities[i + 2] *= damping;
    }
    pointsRef.current.geometry.attributes.position.needsUpdate = true;
    (pointsRef.current.material as THREE.PointsMaterial).opacity = fade * 0.75;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial
        size={0.035}
        color={burstColor}
        transparent
        opacity={0}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
  );
}

/* ─── Central Light ───────────────────────────────────────────────── */

function CentralLight({ color, intensity }: { color: THREE.Color; intensity: number }) {
  return (
    <pointLight
      color={color}
      intensity={intensity}
      distance={4}
      decay={2}
    />
  );
}

/* ─── Mouse-responsive camera ─────────────────────────────────────── */

function MouseCamera({ mouse }: { mouse: { x: number; y: number } }) {
  const { camera } = useThree();

  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.x += (mouse.x * 0.25 - cam.position.x) * 0.06;
    cam.position.y += (-mouse.y * 0.18 - cam.position.y) * 0.06;
    camera.lookAt(0, 0, 0);
  });

  return null;
}

/* ─── State property maps ──────────────────────────────────────────── */

const STATE_PROPS: Record<CoreState, {
  emissiveIntensity: number;
  wireOpacity: number;
  ringOpacity: number;
  lightIntensity: number;
  pulseScale: number;
  particleSize: number;
  hudOpacity: number;
}> = {
  idle:       { emissiveIntensity: 0.18, wireOpacity: 0.22, ringOpacity: 0.20, lightIntensity: 1.4, pulseScale: 1.00, particleSize: 0.020, hudOpacity: 0.22 },
  thinking:   { emissiveIntensity: 0.45, wireOpacity: 0.48, ringOpacity: 0.35, lightIntensity: 2.0, pulseScale: 1.08, particleSize: 0.024, hudOpacity: 0.22 },
  responding: { emissiveIntensity: 0.65, wireOpacity: 0.48, ringOpacity: 0.50, lightIntensity: 3.0, pulseScale: 1.12, particleSize: 0.028, hudOpacity: 0.22 },
  alert:      { emissiveIntensity: 0.75, wireOpacity: 0.55, ringOpacity: 0.55, lightIntensity: 3.5, pulseScale: 1.15, particleSize: 0.032, hudOpacity: 0.55 },
};

const TRANSITION_MS = 380;

/* ─── Scene ───────────────────────────────────────────────────────── */

function Scene({ state, mouse, burstTrigger = 0 }: {
  state: CoreState;
  mouse: { x: number; y: number };
  burstTrigger?: number;
}) {
  const fromStateRef  = useRef<CoreState>(state);
  const transStartRef = useRef<number>(0);
  const fromColorRef  = useRef<THREE.Color>(STATE_COLORS[state].clone());
  const fromPropsRef  = useRef(STATE_PROPS[state]);

  /* Save the "from" values whenever state changes */
  useEffect(() => {
    if (state !== fromStateRef.current) {
      fromColorRef.current.copy(STATE_COLORS[fromStateRef.current]);
      fromPropsRef.current = STATE_PROPS[fromStateRef.current];
      transStartRef.current = performance.now();
      fromStateRef.current = state;
    }
  }, [state]);

  /* Output refs — mutated in useFrame, read in JSX */
  const blendedColorRef = useRef<THREE.Color>(STATE_COLORS[state].clone());
  const blendedPropsRef = useRef(STATE_PROPS[state]);

  useFrame(() => {
    const elapsed = performance.now() - transStartRef.current;
    if (elapsed >= TRANSITION_MS) {
      blendedColorRef.current.copy(STATE_COLORS[state]);
      blendedPropsRef.current = STATE_PROPS[state];
      return;
    }

    const raw = elapsed / TRANSITION_MS;
    const t   = 1 - (1 - raw) * (1 - raw); /* ease-out quad */

    const fc = fromColorRef.current;
    const tc = STATE_COLORS[state];
    blendedColorRef.current.set(
      fc.r + (tc.r - fc.r) * t,
      fc.g + (tc.g - fc.g) * t,
      fc.b + (tc.b - fc.b) * t,
    );

    const fp = fromPropsRef.current;
    const tp = STATE_PROPS[state];
    const mix = (k: keyof typeof tp) => fp[k] + (tp[k] - fp[k]) * t;

    blendedPropsRef.current = {
      emissiveIntensity: mix('emissiveIntensity'),
      wireOpacity:       mix('wireOpacity'),
      ringOpacity:       mix('ringOpacity'),
      lightIntensity:    mix('lightIntensity'),
      pulseScale:        mix('pulseScale'),
      particleSize:      mix('particleSize'),
      hudOpacity:        mix('hudOpacity'),
    };
  });

  const p  = blendedPropsRef.current;
  const bc = blendedColorRef.current;

  return (
    <>
      <MouseCamera mouse={mouse} />
      <CentralLight color={bc} intensity={p.lightIntensity} />
      <InnerCore color={bc} pulseScale={p.pulseScale} emissiveIntensity={p.emissiveIntensity} wireOpacity={p.wireOpacity} />
      <OrbitalRings color={bc} opacity={p.ringOpacity} />
      <HudRing color={bc} opacity={p.hudOpacity} />
      <ParticleField color={bc} mouse={mouse} particleSize={p.particleSize} />
      <BurstEffect trigger={burstTrigger} color={STATE_COLORS[state]} />
      <ambientLight intensity={0.35} />
    </>
  );
}

/* ─── Fallback while 3D loads ─────────────────────────────────────── */

function Loader() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="w-10 h-10 rounded-full border-2 border-[oklch(0.60_0.24_25/0.25)] border-t-[oklch(0.60_0.24_25)] animate-spin" />
    </div>
  );
}

/* ─── Exported Component ──────────────────────────────────────────── */

// Camera tuned for 480×620 popup: z=3.0 keeps the HUD ring (r=1.1)
// comfortably inside the frustum at FOV 55 while feeling immersive.

export default function UltronCore3D({
  state = 'idle',
  mouse = { x: 0, y: 0 },
  burstTrigger = 0,
}: UltronCore3DProps) {
  return (
    <div className="absolute inset-0" aria-hidden="true">
      <Suspense fallback={<Loader />}>
        <Canvas
          camera={{ position: [0, 0, 3.0], fov: 55, near: 0.1, far: 20 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          }}
          dpr={[1, 1.5]}
        >
          <Scene state={state} mouse={mouse} burstTrigger={burstTrigger} />
        </Canvas>
      </Suspense>
    </div>
  );
}
