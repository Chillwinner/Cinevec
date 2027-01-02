import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ArrowCounterClockwise, FilmStrip, ImageSquare, Sparkle, Star } from "@phosphor-icons/react";
import { authorizedMediaUrl } from "../api";
import { useI18n } from "../i18n";
import { formatDuration } from "../utils/formatDuration";
import type { GalaxyLink, GalaxyNode } from "../types";

type Props = {
  nodes: GalaxyNode[];
  links: GalaxyLink[];
  semanticReady: boolean;
  highlightIds?: Set<string> | null;
  paused?: boolean;
  onSelect: (node: GalaxyNode) => void;
};

const NODE_W = 0.56;
const NODE_H = 0.315; // 16:9 cinema glass plate
const WORLD_RADIUS = 2.65;

const NODE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NODE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uOpacity;
  uniform float uGlow;
  uniform float uSelected;
  uniform float uKindTint;
  varying vec2 vUv;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
    vec2 size = vec2(1.0, 0.5625);
    vec2 p = (vUv - 0.5) * size;
    float d = sdRoundedBox(p, size * 0.5 - vec2(0.014), 0.042);
    float mask = 1.0 - smoothstep(-0.006, 0.008, d);
    if (mask <= 0.01) discard;

    // Hairline border mask
    float border = smoothstep(-0.022, -0.008, d) * (1.0 - smoothstep(-0.006, 0.008, d));

    vec3 fallback = mix(vec3(0.09, 0.09, 0.11), vec3(0.16, 0.13, 0.09), uKindTint);
    vec3 texCol = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : fallback;

    // Restrained film contrast & gentle warm glow on hover/match
    float luma = dot(texCol, vec3(0.299, 0.587, 0.114));
    vec3 baseCol = mix(vec3(luma), texCol, mix(0.68, 1.08, max(uGlow, uSelected)));
    baseCol *= mix(0.76, 1.12, max(uGlow, uSelected));

    vec3 gold = vec3(0.894, 0.749, 0.467); // champagne gold #e4bf77
    vec3 rimCol = mix(vec3(0.96, 0.94, 0.90), gold, clamp(0.25 + uGlow * 0.75 + uSelected * 0.75, 0.0, 1.0));
    float rimAlpha = mix(0.14, 0.92, clamp(uGlow * 0.9 + uSelected * 0.85, 0.0, 1.0));

    vec3 col = mix(baseCol, rimCol, border * rimAlpha);

    // Subtle film dither
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    col += (grain - 0.5) / 255.0;

    gl_FragColor = vec4(col, mask * uOpacity);
  }
`;

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aTint;
  varying float vTint;
  uniform float uPixelRatio;
  void main() {
    vTint = aTint;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (18.0 / max(-mvPosition.z, 1.2));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying float vTint;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float falloff = pow(1.0 - d * 2.0, 2.2);
    vec3 warm = vec3(0.93, 0.82, 0.60);
    vec3 cool = vec3(0.76, 0.80, 0.88);
    vec3 col = mix(cool, warm, vTint);
    gl_FragColor = vec4(col, falloff * 0.42);
  }
`;

function createCoreGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(229, 193, 123, 0.22)");
    grad.addColorStop(0.32, "rgba(212, 168, 83, 0.08)");
    grad.addColorStop(0.7, "rgba(180, 140, 70, 0.015)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawCoverCanvas(img: HTMLImageElement, w = 320, h = 180): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const ir = iw / ih;
  const cr = w / h;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (ir > cr) {
    sw = ih * cr;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / cr;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return canvas;
}

export default function SemanticGalaxy({
  nodes,
  links,
  semanticReady,
  highlightIds = null,
  paused = false,
  onSelect,
}: Props) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const highlightRef = useRef<Set<string> | null>(highlightIds);
  highlightRef.current = highlightIds;

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [orbited, setOrbited] = useState(false);
  const resetFnRef = useRef<() => void>(() => undefined);

  const neighborMap = useMemo(() => {
    const map = new Map<number, Set<number>>();
    for (const ln of links) {
      if (!map.has(ln.source)) map.set(ln.source, new Set());
      if (!map.has(ln.target)) map.set(ln.target, new Set());
      map.get(ln.source)!.add(ln.target);
      map.get(ln.target)!.add(ln.source);
    }
    return map;
  }, [links]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || nodes.length === 0) return;

    const lowSpec = (navigator.hardwareConcurrency || 8) <= 4;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const dpr = lowSpec ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    let width = host.clientWidth || window.innerWidth;
    let height = host.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !lowSpec,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060607, 0.085);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 40);
    const defaultRadius = width < 768 ? 6.4 : 5.45;
    camera.position.set(0, 0.55, defaultRadius);

    // Soft central volumetric amber nebula glow
    const coreTex = createCoreGlowTexture();
    const coreMat = new THREE.SpriteMaterial({
      map: coreTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreSprite = new THREE.Sprite(coreMat);
    coreSprite.scale.set(5.4, 3.8, 1);
    scene.add(coreSprite);

    // Subtle ambient celestial star dust
    const starCount = lowSpec ? 180 : 420;
    const starPos = new Float32Array(starCount * 3);
    const starSize = new Float32Array(starCount);
    const starTint = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const r = 2.2 + Math.random() * 5.6;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) * 0.72;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      starSize[i] = 0.6 + Math.random() * 1.65;
      starTint[i] = Math.random();
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSize, 1));
    starGeo.setAttribute("aTint", new THREE.BufferAttribute(starTint, 1));
    const starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: dpr },
      },
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Shared rounded-plane geometry for all cinema plates
    const planeGeo = new THREE.PlaneGeometry(NODE_W, NODE_H);
    const meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
    const textures: THREE.Texture[] = [];
    const activeImages: HTMLImageElement[] = [];
    const worldPositions: THREE.Vector3[] = [];
    const currentOpacity = new Float32Array(nodes.length);
    const currentScale = new Float32Array(nodes.length);
    const currentGlow = new Float32Array(nodes.length);
    const nodeGroup = new THREE.Group();
    scene.add(nodeGroup);

    let disposed = false;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const pos = new THREE.Vector3(
        node.x * WORLD_RADIUS,
        node.y * WORLD_RADIUS,
        node.z * WORLD_RADIUS,
      );
      worldPositions.push(pos);
      currentOpacity[i] = 0.78;
      currentScale[i] = 1.0;
      currentGlow[i] = 0.0;

      const mat = new THREE.ShaderMaterial({
        vertexShader: NODE_VERTEX,
        fragmentShader: NODE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0.0 },
          uOpacity: { value: 0.78 },
          uGlow: { value: 0.0 },
          uSelected: { value: 0.0 },
          uKindTint: { value: node.kind === "video" ? 1.0 : 0.0 },
        },
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.copy(pos);
      mesh.userData = { index: i };
      nodeGroup.add(mesh);
      meshes.push(mesh);

      // Progressive low-res thumbnail loading for silky memory footprint
      const loc = node.cover_locator || node.video_cover_locator;
      if (loc) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        activeImages.push(img);
        img.onload = () => {
          if (disposed) return;
          try {
            const canvas = drawCoverCanvas(img, 320, 180);
            const tex = new THREE.CanvasTexture(canvas);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.generateMipmaps = false;
            textures.push(tex);
            mat.uniforms.uMap.value = tex;
            mat.uniforms.uHasMap.value = 1.0;
          } catch {
            // ignore tainted or decoded errors
          }
        };
        img.src = authorizedMediaUrl(loc, { width: 320 });
      }
    }

    // Whisper-thin baseline ambient links
    const baseLinePos: number[] = [];
    for (const ln of links) {
      const a = worldPositions[ln.source];
      const b = worldPositions[ln.target];
      if (!a || !b) continue;
      baseLinePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const baseLineGeo = new THREE.BufferGeometry();
    baseLineGeo.setAttribute("position", new THREE.Float32BufferAttribute(baseLinePos, 3));
    const baseLineMat = new THREE.LineBasicMaterial({
      color: 0xd8c393,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const baseLines = new THREE.LineSegments(baseLineGeo, baseLineMat);
    nodeGroup.add(baseLines);

    // Dynamic highlight filaments for hovered node
    const hiLineGeo = new THREE.BufferGeometry();
    const maxHiVerts = Math.max(2, links.length * 2);
    hiLineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(maxHiVerts * 3), 3));
    hiLineGeo.setDrawRange(0, 0);
    const hiLineMat = new THREE.LineBasicMaterial({
      color: 0xf0cc7e,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const hiLines = new THREE.LineSegments(hiLineGeo, hiLineMat);
    nodeGroup.add(hiLines);

    // Orbit state with smooth inertia
    const orbit = {
      theta: 0.25,
      phi: 1.38,
      radius: defaultRadius,
      targetTheta: 0.25,
      targetPhi: 1.38,
      targetRadius: defaultRadius,
      velTheta: 0,
      velPhi: 0,
      dragging: false,
      movedDist: 0,
      lastX: 0,
      lastY: 0,
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-10, -10);
    let activeHover: number | null = null;
    let lastHoverReported: number | null = null;
    let orbitedReported = false;

    const resetView = () => {
      orbit.targetTheta = 0.25;
      orbit.targetPhi = 1.38;
      orbit.targetRadius = defaultRadius;
      orbit.velTheta = 0;
      orbit.velPhi = 0;
      if (orbitedReported) {
        orbitedReported = false;
        setOrbited(false);
      }
    };
    resetFnRef.current = resetView;

    const updateHoverHighlightLines = (idx: number | null) => {
      if (idx == null) {
        hiLineGeo.setDrawRange(0, 0);
        return;
      }
      const attr = hiLineGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      let count = 0;
      for (const ln of links) {
        if (ln.source !== idx && ln.target !== idx) continue;
        const a = worldPositions[ln.source];
        const b = worldPositions[ln.target];
        if (!a || !b) continue;
        const off = count * 3;
        arr[off] = a.x;
        arr[off + 1] = a.y;
        arr[off + 2] = a.z;
        arr[off + 3] = b.x;
        arr[off + 4] = b.y;
        arr[off + 5] = b.z;
        count += 2;
      }
      attr.needsUpdate = true;
      hiLineGeo.setDrawRange(0, count);
    };

    const dom = renderer.domElement;
    const activePointers = new Map<number, { x: number; y: number }>();
    let pinchStartDist = 0;
    let pinchStartRadius = defaultRadius;
    let wasPinching = false;

    const getPinchDistance = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (activePointers.size >= 2) {
        orbit.dragging = false;
        wasPinching = true;
        pinchStartDist = getPinchDistance();
        pinchStartRadius = orbit.targetRadius;
        dom.style.cursor = "grab";
        return;
      }
      orbit.dragging = true;
      orbit.movedDist = 0;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      dom.style.cursor = "grabbing";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (activePointers.size >= 2) {
        const dist = getPinchDistance();
        if (pinchStartDist > 10 && dist > 10) {
          orbit.targetRadius = Math.max(2.15, Math.min(8.8, pinchStartRadius * (pinchStartDist / dist)));
          if (!orbitedReported) {
            orbitedReported = true;
            setOrbited(true);
          }
        }
        return;
      }

      const rect = dom.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;

      if (orbit.dragging) {
        const dx = e.clientX - orbit.lastX;
        const dy = e.clientY - orbit.lastY;
        orbit.movedDist += Math.hypot(dx, dy);
        orbit.lastX = e.clientX;
        orbit.lastY = e.clientY;
        orbit.targetTheta -= dx * 0.0052;
        orbit.targetPhi = Math.max(0.35, Math.min(Math.PI - 0.35, orbit.targetPhi - dy * 0.0046));
        orbit.velTheta = -dx * 0.0022;
        orbit.velPhi = -dy * 0.0018;
        if (orbit.movedDist > 10 && !orbitedReported) {
          orbitedReported = true;
          setOrbited(true);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = orbit.dragging && orbit.movedDist < 6 && !wasPinching;
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        pinchStartDist = 0;
      }
      if (activePointers.size === 0) {
        orbit.dragging = false;
        wasPinching = false;
        dom.style.cursor = activeHover != null ? "pointer" : "grab";
      } else if (activePointers.size === 1) {
        const remaining = Array.from(activePointers.values())[0];
        orbit.lastX = remaining.x;
        orbit.lastY = remaining.y;
      }
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (wasClick && activePointers.size === 0) {
        const rect = dom.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const hitIdx = hits[0].object.userData.index as number;
          const node = nodes[hitIdx];
          if (node) onSelectRef.current(node);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        orbit.dragging = false;
        wasPinching = false;
        pinchStartDist = 0;
        dom.style.cursor = "grab";
      }
    };

    const onPointerLeave = () => {
      pointer.set(-10, -10);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY * 0.0028;
      orbit.targetRadius = Math.max(2.15, Math.min(8.4, orbit.targetRadius + delta));
      if (!orbitedReported) {
        orbitedReported = true;
        setOrbited(true);
      }
    };

    const onDoubleClick = () => resetView();

    const onKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "r" || e.key === "R") {
        resetView();
      }
    };

    dom.style.cursor = "grab";
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerCancel);
    dom.addEventListener("pointerleave", onPointerLeave);
    dom.addEventListener("wheel", onWheel, { passive: false });
    dom.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("keydown", onKeyDown);

    const resizeObserver = new ResizeObserver(() => {
      if (!host) return;
      width = host.clientWidth || window.innerWidth;
      height = host.clientHeight || window.innerHeight;
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(host);

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      if (pausedRef.current || document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Subtle serene orbital drift when idle
      if (!orbit.dragging && activeHover == null && !reducedMotion) {
        orbit.targetTheta += dt * 0.042;
      }
      if (!orbit.dragging) {
        orbit.targetTheta += orbit.velTheta;
        orbit.targetPhi = Math.max(0.35, Math.min(Math.PI - 0.35, orbit.targetPhi + orbit.velPhi));
        orbit.velTheta *= 0.9;
        orbit.velPhi *= 0.9;
      }

      const damp = 1 - Math.exp(-dt * 8.5);
      orbit.theta += (orbit.targetTheta - orbit.theta) * damp;
      orbit.phi += (orbit.targetPhi - orbit.phi) * damp;
      orbit.radius += (orbit.targetRadius - orbit.radius) * damp;

      camera.position.set(
        orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta),
        orbit.radius * Math.cos(orbit.phi),
        orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta),
      );
      camera.lookAt(0, 0, 0);

      // Gentle counter-rotation for distant stardust
      if (!reducedMotion) {
        stars.rotation.y += dt * 0.008;
      }

      // Raycast hover detection
      if (!orbit.dragging && pointer.x > -2) {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(meshes, false);
        activeHover = hits.length > 0 ? (hits[0].object.userData.index as number) : null;
      } else if (orbit.dragging) {
        activeHover = null;
      }

      if (activeHover !== lastHoverReported) {
        lastHoverReported = activeHover;
        setHoveredIdx(activeHover);
        updateHoverHighlightLines(activeHover);
        if (!orbit.dragging) {
          dom.style.cursor = activeHover != null ? "pointer" : "grab";
        }
      }

      const hiSet = highlightRef.current;
      const hasSearchHi = Boolean(hiSet && hiSet.size > 0);
      const hoveredNeighbors = activeHover != null ? neighborMap.get(activeHover) : null;
      const targetBaseLineOpacity = activeHover != null ? 0.03 : hasSearchHi ? 0.025 : 0.09;
      baseLineMat.opacity += (targetBaseLineOpacity - baseLineMat.opacity) * damp;

      // Animate each floating glass plate smoothly
      const camPos = camera.position;
      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i];
        const node = nodes[i];
        mesh.quaternion.copy(camera.quaternion);

        const isHovered = activeHover === i;
        const isNeighbor = Boolean(hoveredNeighbors?.has(i));
        const isSearchHit = Boolean(hasSearchHi && hiSet!.has(node.id));
        const dist = camPos.distanceTo(mesh.position);
        const depthFade = THREE.MathUtils.clamp(1.22 - dist * 0.08, 0.35, 1.0);

        let targetOp = 0.82 * depthFade;
        let targetSc = node.is_favorite ? 1.1 : 1.0;
        let targetGl = node.is_favorite ? 0.35 : 0.0;

        if (activeHover != null) {
          if (isHovered) {
            targetOp = 1.0;
            targetSc = 1.52;
            targetGl = 1.0;
          } else if (isNeighbor) {
            targetOp = 0.98;
            targetSc = 1.18;
            targetGl = 0.72;
          } else {
            targetOp = 0.2;
            targetSc = 0.92;
            targetGl = 0.0;
          }
        } else if (hasSearchHi) {
          if (isSearchHit) {
            targetOp = 1.0;
            targetSc = 1.32;
            targetGl = 0.9;
          } else {
            targetOp = 0.16;
            targetSc = 0.86;
            targetGl = 0.0;
          }
        }

        currentOpacity[i] += (targetOp - currentOpacity[i]) * damp;
        currentScale[i] += (targetSc - currentScale[i]) * damp;
        currentGlow[i] += (targetGl - currentGlow[i]) * damp;

        mesh.scale.setScalar(currentScale[i]);
        mesh.material.uniforms.uOpacity.value = currentOpacity[i];
        mesh.material.uniforms.uGlow.value = currentGlow[i];
        mesh.material.uniforms.uSelected.value = isSearchHit ? 1.0 : 0.0;
        mesh.renderOrder = isHovered ? 20 : isNeighbor || isSearchHit ? 10 : 1;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      for (const img of activeImages) {
        img.onload = null;
        img.onerror = null;
        img.src = "";
      }
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerCancel);
      dom.removeEventListener("pointerleave", onPointerLeave);
      dom.removeEventListener("wheel", onWheel);
      dom.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("keydown", onKeyDown);
      for (const tex of textures) tex.dispose();
      for (const mesh of meshes) mesh.material.dispose();
      planeGeo.dispose();
      starGeo.dispose();
      starMat.dispose();
      baseLineGeo.dispose();
      baseLineMat.dispose();
      hiLineGeo.dispose();
      hiLineMat.dispose();
      coreTex.dispose();
      coreMat.dispose();
      renderer.dispose();
      if (dom.parentNode === host) host.removeChild(dom);
    };
  }, [nodes, links, neighborMap]);

  const hoveredNode = hoveredIdx != null ? nodes[hoveredIdx] : null;
  const hoveredNeighborCount = hoveredIdx != null ? neighborMap.get(hoveredIdx)?.size ?? 0 : 0;
  const hoveredDur = hoveredNode?.kind === "video" ? formatDuration(hoveredNode.duration_seconds) : null;

  return (
    <div className="galaxy-stage" aria-label={t("3D Semantic Galaxy", "3D 语义星海")}>
      <div className="galaxy-vignette" aria-hidden="true" />
      <div className="galaxy-canvas-host" ref={hostRef} />

      {orbited ? (
        <button
          type="button"
          className="galaxy-reset-btn"
          onClick={() => resetFnRef.current()}
          title={t("Reset camera (R)", "重置视角 (R)")}
        >
          <ArrowCounterClockwise size={13} />
          <span>{t("Reset", "复位")}</span>
        </button>
      ) : null}

      <div className="galaxy-hud" aria-live="polite">
        {hoveredNode ? (
          <div className="galaxy-caption is-active">
            <span className="galaxy-cap-kind">
              {hoveredNode.kind === "video" ? <FilmStrip size={13} /> : <ImageSquare size={13} />}
              <span>{hoveredDur || (hoveredNode.kind === "video" ? "VIDEO" : "IMAGE")}</span>
            </span>
            <strong className="galaxy-cap-title">{hoveredNode.title}</strong>
            {hoveredNode.series ? <span className="galaxy-cap-pill">{hoveredNode.series}</span> : null}
            {hoveredNode.is_favorite ? <Star size={12} weight="fill" style={{ color: "#e5c17b", flexShrink: 0 }} /> : null}
            {hoveredNeighborCount > 0 ? (
              <span className="galaxy-cap-meta">
                {t(`${hoveredNeighborCount} links`, `${hoveredNeighborCount} 条星轨`)}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="galaxy-caption is-idle">
            <Sparkle size={12} weight="fill" style={{ color: "#e5c17b", flexShrink: 0 }} />
            <span className="galaxy-hint-desktop">
              {semanticReady
                ? t(
                    `Semantic Galaxy · ${nodes.length} stars · ${links.length} constellations · Drag to orbit · Hover to illuminate`,
                    `语义星海 · ${nodes.length} 颗星 · ${links.length} 条引力线 · 拖拽环绕 · 悬停点亮星轨`,
                  )
                : t(
                    `Archive Nebula · ${nodes.length} stars · Build indexes for semantic clustering · Drag to orbit`,
                    `档案星云 · ${nodes.length} 颗星 · 建索引后自动按语义聚成星团 · 拖拽环绕`,
                  )}
            </span>
            <span className="galaxy-hint-mobile">
              {t("Drag · Pinch · Tap", "拖动旋转 · 双指缩放 · 点按星体")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
