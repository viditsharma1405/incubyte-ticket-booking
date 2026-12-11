import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

/*
 * The hero's 3D scene: three paper tickets (extruded shapes with the perforation notches cut
 * out, printed with a canvas texture) drifting under two sweeping spotlights, with dust in the
 * beams. The front ticket leans towards the pointer. Loaded lazily by StageHero.
 */

const WIDTH = 3.4;
const HEIGHT = 1.7;
const PERFORATION_X = -0.85; // the stub is the left quarter
const NOTCH = 0.13;
const CORNER = 0.12;

const PAPER = '#f3ecdc';
const INK = '#1d2030';

interface TicketDesign {
  title: string;
  kicker: string;
  number: string;
  stub: string;
}

const DESIGNS: TicketDesign[] = [
  { title: 'Live tonight', kicker: 'Doors 7:30 PM', number: '0042', stub: '#f066b4' },
  { title: 'Match day', kicker: 'Gate C · Stand East', number: '1187', stub: '#59d98e' },
  { title: 'Opening night', kicker: 'Stalls · Row F', number: '0291', stub: '#f08a5d' },
];

/** The outline of a ticket with semicircular notches at the perforation, top and bottom. */
function ticketShape(): THREE.Shape {
  const left = -WIDTH / 2;
  const right = WIDTH / 2;
  const bottom = -HEIGHT / 2;
  const top = HEIGHT / 2;
  const shape = new THREE.Shape();
  shape.moveTo(left + CORNER, bottom);
  shape.lineTo(PERFORATION_X - NOTCH, bottom);
  shape.absarc(PERFORATION_X, bottom, NOTCH, Math.PI, 0, true);
  shape.lineTo(right - CORNER, bottom);
  shape.absarc(right - CORNER, bottom + CORNER, CORNER, -Math.PI / 2, 0, false);
  shape.lineTo(right, top - CORNER);
  shape.absarc(right - CORNER, top - CORNER, CORNER, 0, Math.PI / 2, false);
  shape.lineTo(PERFORATION_X + NOTCH, top);
  shape.absarc(PERFORATION_X, top, NOTCH, 0, Math.PI, true);
  shape.lineTo(left + CORNER, top);
  shape.absarc(left + CORNER, top - CORNER, CORNER, Math.PI / 2, Math.PI, false);
  shape.lineTo(left, bottom + CORNER);
  shape.absarc(left + CORNER, bottom + CORNER, CORNER, Math.PI, Math.PI * 1.5, false);
  return shape;
}

/** Prints a ticket face onto a canvas (2048 × 1024, the ticket's 2:1 aspect). */
function printTicket(canvas: HTMLCanvasElement, design: TicketDesign) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const stubWidth = ((PERFORATION_X + WIDTH / 2) / WIDTH) * w;
  const display = '"Big Shoulders Display Variable", "Arial Narrow", sans-serif';
  const mono = '"IBM Plex Mono", ui-monospace, monospace';

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  // Paper fibre.
  ctx.globalAlpha = 0.035;
  ctx.fillStyle = INK;
  for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1.5, h);
  ctx.globalAlpha = 1;

  // Stub.
  ctx.fillStyle = design.stub;
  ctx.fillRect(0, 0, stubWidth, h);
  ctx.save();
  ctx.translate(stubWidth / 2, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 150px ${display}`;
  ctx.fillText('ADMIT ONE', 0, 0);
  ctx.restore();

  // Perforation.
  ctx.strokeStyle = 'rgba(29, 32, 48, 0.35)';
  ctx.lineWidth = 7;
  ctx.setLineDash([22, 18]);
  ctx.beginPath();
  ctx.moveTo(stubWidth, 60);
  ctx.lineTo(stubWidth, h - 60);
  ctx.stroke();
  ctx.setLineDash([]);

  // Main panel.
  const x = stubWidth + 110;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 54px ${mono}`;
  ctx.fillText('EVENT TICKETS', x, 190);
  ctx.font = `900 290px ${display}`;
  ctx.fillText(design.title.toUpperCase(), x - 8, 540, w - x - 100);
  ctx.font = `500 58px ${mono}`;
  ctx.fillText(design.kicker.toUpperCase(), x, 670);

  // Barcode and number.
  let bx = w - 860;
  for (let i = 0; i < 46; i += 1) {
    const bar = ((i * 7919 + design.number.charCodeAt(i % 4) * 31) % 3) + 1;
    ctx.fillRect(bx, 790, bar * 6, 150);
    bx += bar * 6 + 8;
  }
  ctx.font = `500 54px ${mono}`;
  ctx.fillText(`No. ${design.number}`, x, 930);
}

function Ticket({
  design,
  position,
  rotation,
  phase,
  followPointer = false,
}: {
  design: TicketDesign;
  position: [number, number, number];
  rotation: [number, number, number];
  phase: number;
  followPointer?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      document.fonts.load('900 100px "Big Shoulders Display Variable"'),
      document.fonts.load('500 40px "IBM Plex Mono"'),
    ])
      .catch(() => undefined)
      .then(() => active && setFontsReady(true));
    return () => {
      active = false;
    };
  }, []);

  const geometry = useMemo(() => {
    const extruded = new THREE.ExtrudeGeometry(ticketShape(), {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 28,
    });
    extruded.translate(0, 0, -0.015);
    return extruded;
  }, []);

  const materials = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    printTicket(canvas, design);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    // Cap UVs are shape coordinates: map [-W/2, W/2] × [-H/2, H/2] onto the texture.
    texture.repeat.set(1 / WIDTH, 1 / HEIGHT);
    texture.offset.set(0.5, 0.5);
    return [
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.62, metalness: 0.02 }),
      new THREE.MeshStandardMaterial({ color: '#e3d8bf', roughness: 0.8 }),
    ];
    // fontsReady: reprint once the bundled fonts can be used on the canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, fontsReady]);

  useEffect(
    () => () => {
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    },
    [materials],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock, pointer }) => {
    const ticket = group.current;
    if (!ticket) return;
    const t = clock.elapsedTime + phase;
    ticket.position.y = position[1] + Math.sin(t * 0.8) * 0.09;
    const targetX = rotation[0] + Math.sin(t * 0.5) * 0.05 - (followPointer ? pointer.y * 0.28 : 0);
    const targetY =
      rotation[1] + Math.sin(t * 0.35) * 0.08 + (followPointer ? pointer.x * 0.45 : 0);
    ticket.rotation.x = THREE.MathUtils.lerp(ticket.rotation.x, targetX, 0.06);
    ticket.rotation.y = THREE.MathUtils.lerp(ticket.rotation.y, targetY, 0.06);
  });

  return (
    <group ref={group} position={position} rotation={rotation}>
      <mesh geometry={geometry} material={materials} castShadow />
    </group>
  );
}

/** A small seeded generator (mulberry32), so the dust is laid out the same on every render. */
function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dust drifting up through the light. */
function Dust({ count = 260 }: { count?: number }) {
  const points = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const random = seededRandom(2027);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (random() - 0.5) * 9;
      positions[i * 3 + 1] = (random() - 0.5) * 5;
      positions[i * 3 + 2] = (random() - 0.5) * 4;
    }
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return buffer;
  }, [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, delta) => {
    const cloud = points.current;
    if (!cloud) return;
    const positions = cloud.geometry.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < count; i += 1) {
      let y = positions.getY(i) + delta * 0.12;
      if (y > 2.5) y = -2.5;
      positions.setY(i, y);
    }
    positions.needsUpdate = true;
    cloud.rotation.y += delta * 0.02;
  });

  return (
    <points ref={points} geometry={geometry}>
      <pointsMaterial
        color="#ffe0a3"
        size={0.022}
        transparent
        opacity={0.55}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

/** Two spotlights sweeping across the tickets, one warm and one magenta. */
function SweepingLights() {
  const warm = useRef<THREE.SpotLight>(null);
  const pink = useRef<THREE.SpotLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    warm.current?.position.set(Math.sin(t * 0.35) * 3.5 - 1, 4.5, 4);
    pink.current?.position.set(Math.cos(t * 0.28) * 3.5 + 1.5, 3.5, 3.5);
  });

  return (
    <>
      <primitive object={target} position={[0, 0, 0]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[-3, 2, 5]} intensity={0.55} color="#c8d2ff" />
      <spotLight
        ref={warm}
        target={target}
        color="#ffc56e"
        intensity={70}
        angle={0.5}
        penumbra={0.85}
        distance={14}
        decay={1.6}
      />
      <spotLight
        ref={pink}
        target={target}
        color="#ff5fae"
        intensity={45}
        angle={0.45}
        penumbra={0.9}
        distance={14}
        decay={1.6}
      />
    </>
  );
}

export default function TicketScene() {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);

  // Stop rendering while the hero is scrolled out of view.
  useEffect(() => {
    const element = host.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={host} className="absolute inset-0">
      <Canvas
        frameloop={visible ? 'always' : 'never'}
        dpr={[1, 1.75]}
        camera={{ position: [0, 0, 6.4], fov: 38 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      >
        <SweepingLights />
        <Ticket
          design={DESIGNS[2]!}
          position={[1.1, 0.75, -1.4]}
          rotation={[-0.25, -0.55, 0.12]}
          phase={2.1}
        />
        <Ticket
          design={DESIGNS[1]!}
          position={[-1.25, -0.55, -0.8]}
          rotation={[-0.15, 0.5, -0.18]}
          phase={4.4}
        />
        <Ticket
          design={DESIGNS[0]!}
          position={[0.15, -0.05, 0.6]}
          rotation={[-0.12, -0.28, 0.06]}
          phase={0}
          followPointer
        />
        <Dust />
      </Canvas>
    </div>
  );
}
