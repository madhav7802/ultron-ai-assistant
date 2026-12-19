import { useRef, useMemo, Suspense, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export type CoreState = 'idle' | 'thinking' | 'responding' | 'alert';

interface UltronCore3DProps {
  state?: CoreState;
  mouse?: { x: number; y: number };
  burstTrigger?: number;
}

const STATE_COLORS: Record<CoreState, THREE.Color> = {
  idle: new THREE.Color('#CC3333'),
  thinking: new THREE.Color('#FF6B35'),
  responding: new THREE.Color('#FF2222'),
  alert: new THREE.Color('#FF0040'),
};

const STATE_PROPS = {
  idle:       { emissive: 0.18, wire: 0.22, ring: 0.20, light: 1.4, pulse: 1.00, hud: 0.22 },
  thinking:   { emissive: 0.45, wire: 0.48, ring: 0.35, light: 2.0, pulse: 1.08, hud: 0.22 },
  responding: { emissive: 0.65, wire: 0.48, ring: 0.50, light: 3.0, pulse: 1.12, hud: 0.22 },
  alert:      { emissive: 0.75, wire: 0.55, ring: 0.55, light: 3.5, pulse: 1.15, hud: 0.55 },
};

function InnerCore({ color, pulse, emissive, wire }: { color: THREE.Color; pulse: number; emissive: number; wire: number }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const wireRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (meshRef.current) { meshRef.current.rotation.y += delta * 0.25; meshRef.current.rotation.x += delta * 0.12; }
    if (wireRef.current) { wireRef.current.rotation.y -= delta * 0.35; wireRef.current.rotation.z += delta * 0.18; }
  });

  return (
    <group>
      <mesh ref={meshRef} scale={[pulse, pulse, pulse]}>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color={color} roughness={0.25} metalness={0.15} emissive={color} emissiveIntensity={emissive} />
      </mesh>
      <mesh ref={wireRef} scale={[pulse * 1.06, pulse * 1.06, pulse * 1.06]}>
        <icosahedronGeometry args={[0.5, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={wire} />
      </mesh>
    </group>
  );
}

function OrbitalRings({ color, opacity }: { color: THREE.Color; opacity: number }) {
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
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.72, 0.008, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
      <mesh rotation={[Math.PI / 2.8, Math.PI / 5, 0]}>
        <torusGeometry args={[0.82, 0.006, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={opacity * 0.7} />
      </mesh>
      <mesh rotation={[Math.PI / 1.6, -Math.PI / 4, 0]}>
        <torusGeometry args={[0.9, 0.005, 16, 72]} />
        <meshBasicMaterial color={color} transparent opacity={opacity * 0.5} />
      </mesh>
    </group>
  );
}

const PARTICLE_VERTEX = `
  attribute float aSpeed;
  attribute float aPhase;
  varying vec3 vColor;
  uniform float uTime, uMouseX, uMouseY;
  void main() {
    float angle = uTime * aSpeed;
    float cs = cos(angle), sn = sin(angle);
    vec3 pos = position;
    pos.x = position.x * cs - position.z * sn;
    pos.z = position.z * cs + position.x * sn;
    pos.y += sin(uTime * 80.0 + aPhase) * 0.015;
    float cry = cos(uMouseX * 0.06), sry = sin(uMouseX * 0.06);
    float crx = cos(uMouseY * 0.06), srx = sin(uMouseY * 0.06);
    float x1 = pos.x * cry - pos.z * sry, z1 = pos.z * cry + pos.x * sry;
    pos.x = x1; pos.y = pos.y * crx - z1 * srx; pos.z = z1 * crx + pos.y * srx;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    vColor = color;
  }
`;

const PARTICLE_FRAGMENT = `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(vColor, (1.0 - smoothstep(0.0, 1.0, d)) * 0.55);
  }
`;

function ParticleField({ color, mouse }: { color: THREE.Color; mouse: { x: number; y: number } }) {
  const geometry = useMemo(() => {
    const count = 180, pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    const speed = new Float32Array(count), phase = new Float32Array(count);
    const base = new THREE.Color(color);

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1), r = 1.1 + Math.random() * 1.5;
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * r;
      pos[i * 3 + 2] = Math.cos(phi) * r;
      const b = 0.25 + Math.random() * 0.75;
      col[i * 3] = base.r * b; col[i * 3 + 1] = base.g * b; col[i * 3 + 2] = base.b * b;
      speed[i] = 0.12 + 0.06 * (i % 7) / 7;
      phase[i] = i * 7.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    return geo;
  }, [color]);

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMouseX: { value: 0 }, uMouseY: { value: 0 } },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }), []);

  useFrame((_, delta) => {
    material.uniforms.uTime.value += delta;
    material.uniforms.uMouseX.value += (mouse.x * 0.06 - material.uniforms.uMouseX.value) * 0.03;
    material.uniforms.uMouseY.value += (mouse.y * 0.06 - material.uniforms.uMouseY.value) * 0.03;
  });

  return <points geometry={geometry} material={material} />;
}

function HudRing({ color, opacity }: { color: THREE.Color; opacity: number }) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => { if (ringRef.current) ringRef.current.rotation.z -= delta * 0.06; });

  const dashes = useMemo(() => Array.from({ length: 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2;
    return { x: Math.cos(angle) * 1.1, z: Math.sin(angle) * 1.1, rot: angle + Math.PI / 2, big: i % 8 === 0 };
  }), []);

  return (
    <group>
      <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.1, 0.004, 8, 120]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
      {dashes.map((d, i) => (
        <mesh key={i} position={[d.x, 0, d.z]} rotation={[0, 0, d.rot]}>
          <boxGeometry args={[d.big ? 0.04 : 0.02, 0.004, 0.004]} />
          <meshBasicMaterial color={color} transparent opacity={d.big ? 0.55 : 0.28} />
        </mesh>
      ))}
    </group>
  );
}

function BurstEffect({ trigger, color }: { trigger: number; color: THREE.Color }) {
  const pointsRef = useRef<THREE.Points>(null);
  const lifeRef = useRef(0);
  const activeRef = useRef(false);
  const prevTriggerRef = useRef(trigger);

  const { positions, velocities } = useMemo(() => {
    const count = 60, pos = new Float32Array(count * 3), vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1), speed = 1.5 + Math.random() * 2.5;
      vel[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      vel[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
      vel[i * 3 + 2] = Math.cos(phi) * speed;
    }
    return { positions: pos, velocities: vel };
  }, []);

  useEffect(() => {
    if (trigger > prevTriggerRef.current) {
      prevTriggerRef.current = trigger;
      activeRef.current = true;
      lifeRef.current = 0;
      const pos = pointsRef.current?.geometry.attributes.position.array as Float32Array | undefined;
      if (pos) pos.fill(0);
      if (pointsRef.current) {
        pointsRef.current.geometry.attributes.position.needsUpdate = true;
        (pointsRef.current.material as THREE.PointsMaterial).opacity = 0.8;
      }
    }
  }, [trigger]);

  useFrame((_, delta) => {
    if (!pointsRef.current || !activeRef.current) return;
    lifeRef.current += delta;
    if (lifeRef.current > 1.0) {
      activeRef.current = false;
      (pointsRef.current.material as THREE.PointsMaterial).opacity = 0;
      return;
    }
    const pos = pointsRef.current.geometry.attributes.position.array as Float32Array;
    const damping = 1 - delta * 1.8;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] += velocities[i] * delta; pos[i + 1] += velocities[i + 1] * delta; pos[i + 2] += velocities[i + 2] * delta;
      velocities[i] *= damping; velocities[i + 1] *= damping; velocities[i + 2] *= damping;
    }
    pointsRef.current.geometry.attributes.position.needsUpdate = true;
    (pointsRef.current.material as THREE.PointsMaterial).opacity = (1 - lifeRef.current) * 0.75;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.035} color={color} transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
    </points>
  );
}

function MouseCamera({ mouse }: { mouse: { x: number; y: number } }) {
  const { camera } = useThree();
  useFrame(() => {
    camera.position.x += (mouse.x * 0.25 - camera.position.x) * 0.06;
    camera.position.y += (-mouse.y * 0.18 - camera.position.y) * 0.06;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

function Scene({ state, mouse, burstTrigger = 0 }: { state: CoreState; mouse: { x: number; y: number }; burstTrigger?: number }) {
  const fromStateRef = useRef<CoreState>(state);
  const transStartRef = useRef<number>(0);
  const fromColorRef = useRef<THREE.Color>(STATE_COLORS[state].clone());
  const fromPropsRef = useRef(STATE_PROPS[state]);

  useEffect(() => {
    if (state !== fromStateRef.current) {
      fromColorRef.current.copy(STATE_COLORS[fromStateRef.current]);
      fromPropsRef.current = STATE_PROPS[fromStateRef.current];
      transStartRef.current = performance.now();
      fromStateRef.current = state;
    }
  }, [state]);

  const blendedColorRef = useRef<THREE.Color>(STATE_COLORS[state].clone());
  const blendedPropsRef = useRef(STATE_PROPS[state]);

  useFrame(() => {
    const elapsed = performance.now() - transStartRef.current;
    if (elapsed >= 380) {
      blendedColorRef.current.copy(STATE_COLORS[state]);
      blendedPropsRef.current = STATE_PROPS[state];
      return;
    }
    const t = 1 - Math.pow(1 - elapsed / 380, 2);
    const fc = fromColorRef.current, tc = STATE_COLORS[state];
    blendedColorRef.current.set(fc.r + (tc.r - fc.r) * t, fc.g + (tc.g - fc.g) * t, fc.b + (tc.b - fc.b) * t);
    const fp = fromPropsRef.current, tp = STATE_PROPS[state];
    blendedPropsRef.current = {
      emissive: fp.emissive + (tp.emissive - fp.emissive) * t,
      wire: fp.wire + (tp.wire - fp.wire) * t,
      ring: fp.ring + (tp.ring - fp.ring) * t,
      light: fp.light + (tp.light - fp.light) * t,
      pulse: fp.pulse + (tp.pulse - fp.pulse) * t,
      hud: fp.hud + (tp.hud - fp.hud) * t,
    };
  });

  const p = blendedPropsRef.current, bc = blendedColorRef.current;

  return (
    <>
      <MouseCamera mouse={mouse} />
      <pointLight color={bc} intensity={p.light} distance={4} decay={2} />
      <InnerCore color={bc} pulse={p.pulse} emissive={p.emissive} wire={p.wire} />
      <OrbitalRings color={bc} opacity={p.ring} />
      <HudRing color={bc} opacity={p.hud} />
      <ParticleField color={bc} mouse={mouse} />
      <BurstEffect trigger={burstTrigger} color={STATE_COLORS[state]} />
      <ambientLight intensity={0.35} />
    </>
  );
}

export default function UltronCore3D({ state = 'idle', mouse = { x: 0, y: 0 }, burstTrigger = 0 }: UltronCore3DProps) {
  return (
    <div className="absolute inset-0" aria-hidden="true">
      <Suspense fallback={
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-10 h-10 rounded-full border-2 border-[oklch(0.60_0.24_25/0.25)] border-t-[oklch(0.60_0.24_25)] animate-spin" />
        </div>
      }>
        <Canvas camera={{ position: [0, 0, 3.0], fov: 55, near: 0.1, far: 20 }} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }} dpr={[1, 1.5]}>
          <Scene state={state} mouse={mouse} burstTrigger={burstTrigger} />
        </Canvas>
      </Suspense>
    </div>
  );
}
