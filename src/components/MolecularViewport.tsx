import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { BoxSelect, Lasso, Rotate3d } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AtomRecord,
  CameraProjection,
  CameraSnapshot,
  LatticeVectors,
  PeriodicRange,
} from '../types/molecule';
import { getElementSpec } from '../utils/elements';
import {
  type CardinalAxisId,
  computeSnappedCameraOffset,
  DEFAULT_AXIS_SNAP_THRESHOLD_DEG,
  findNearestCardinalAxis,
} from '../utils/axisSnap';
import {
  type FenceOperation,
  type FenceShape,
  hasFenceArea,
  type InteractionMode,
  type ProjectedAtomPoint,
  type ScreenPoint,
  selectAtomIdsInFence,
  simplifyLassoPoints,
} from '../utils/fenceSelection';
import { computeSelectedPeriodicImages } from '../utils/validation';

export interface MolecularViewportHandle {
  resetCamera: () => void;
  fitToBox: () => void;
  focusAtom: (atomId: number) => void;
}

interface MolecularViewportProps {
  atoms: AtomRecord[];
  lattice: LatticeVectors | null;
  selectedAtomIds: Set<number>;
  showAssignedMolecules: boolean;
  isolatedMoleculeId: number | null;
  showPeriodicImages: boolean;
  periodicRange: PeriodicRange;
  showAtomIds: boolean;
  showSimulationBox: boolean;
  atomSizeScale: number;
  projection: CameraProjection;
  interactionMode: InteractionMode;
  initialCamera?: CameraSnapshot | null;
  onToggleAtomSelection: (atomId: number) => void;
  onFenceSelectAtoms: (atomIds: number[], operation: FenceOperation) => void;
  onChangeInteractionMode: (mode: InteractionMode) => void;
  onCameraChange?: (snapshot: CameraSnapshot) => void;
}

interface ActiveFenceOverlay {
  shape: FenceShape;
  start: ScreenPoint;
  end: ScreenPoint;
  points: ScreenPoint[];
  operation: FenceOperation;
  previewCount: number;
}

interface HoveredAtomInfo {
  atom: AtomRecord;
  isPeriodicImage: boolean;
}

const MAX_ATOM_INSTANCES = 16000;
const MAX_IMAGE_INSTANCES = 4096;

// Pre-allocated scratch math helpers outside render loop (zero GC)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _assignedTint = new THREE.Color('#334155');
const _vec3 = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _lightOffset = new THREE.Vector3();

function getContrastTextColor(color: THREE.Color): string {
  // Linear-space relative luminance from Three.Color (which stores linear RGB in modern Three.js)
  const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return lum > 0.34 ? '#090C12' : '#FFFFFF';
}

function computeSceneBounds(
  atoms: AtomRecord[],
  lattice: LatticeVectors | null,
): { center: THREE.Vector3; radius: number } {
  const box = new THREE.Box3();
  if (lattice) {
    const { a, b, c } = lattice;
    const corners: [number, number, number][] = [
      [0, 0, 0],
      a,
      b,
      c,
      [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
      [a[0] + c[0], a[1] + c[1], a[2] + c[2]],
      [b[0] + c[0], b[1] + c[1], b[2] + c[2]],
      [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]],
    ];
    for (const [x, y, z] of corners) {
      box.expandByPoint(_vec3.set(x, y, z));
    }
  }
  for (let i = 0; i < atoms.length; i++) {
    box.expandByPoint(_vec3.set(atoms[i].x, atoms[i].y, atoms[i].z));
  }
  if (box.isEmpty()) {
    return { center: new THREE.Vector3(0, 0, 0), radius: 10 };
  }
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const radius = Math.max(size.length() * 0.5, 4);
  return { center, radius };
}

export const MolecularViewport = forwardRef<
  MolecularViewportHandle,
  MolecularViewportProps
>(function MolecularViewport(props, ref) {
  const {
    atoms,
    lattice,
    selectedAtomIds,
    showAssignedMolecules,
    isolatedMoleculeId,
    showPeriodicImages,
    periodicRange,
    showAtomIds,
    showSimulationBox,
    atomSizeScale,
    projection,
    interactionMode,
    initialCamera,
    onToggleAtomSelection,
    onFenceSelectAtoms,
    onChangeInteractionMode,
    onCameraChange,
  } = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const labelsLayerRef = useRef<HTMLDivElement>(null);

  const [hoveredInfo, setHoveredInfo] = useState<HoveredAtomInfo | null>(null);
  const [activeFence, setActiveFence] = useState<ActiveFenceOverlay | null>(null);
  const [axisSnapState, setAxisSnapState] = useState<{
    axis: CardinalAxisId;
    snapped: boolean;
  } | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Refs for latest props/callbacks so Three.js scene mounts once without tearing down
  const propsRef = useRef(props);
  propsRef.current = props;

  // Imperative Three.js object refs
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCamera: THREE.PerspectiveCamera;
    orthoCamera: THREE.OrthographicCamera;
    activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    controls: OrbitControls;
    atomMesh: THREE.InstancedMesh;
    selectionHaloMesh: THREE.InstancedMesh;
    periodicImageMesh: THREE.InstancedMesh;
    periodicHaloMesh: THREE.InstancedMesh;
    boxLines: THREE.LineSegments;
    axesGroup: THREE.Group;
    visibleAtoms: AtomRecord[];
    periodicParentIds: number[];
    isSoftwareGl: boolean;
    orthoHalfHeight: number;
    sceneBounds: { center: THREE.Vector3; radius: number };
    updateShadowFrustum: () => void;
    requestRender: () => void;
    updateLabels: () => void;
    syncCameraProjection: (proj: CameraProjection) => void;
    restoreCamera: (snapshot: CameraSnapshot) => void;
    fitCamera: (smooth: boolean) => void;
    focusOnAtom: (atomId: number) => void;
    dispose: () => void;
  } | null>(null);

  // One-time WebGL + Scene initialization
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    const containerEl = containerRef.current;
    if (!mountEl || !containerEl) return;

    const width = Math.max(containerEl.clientWidth, 1);
    const height = Math.max(containerEl.clientHeight, 1);

    // Software WebGL detection (SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'molecular-canvas');

    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored,
    );

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090C12');
    const sceneFog = new THREE.Fog('#090C12', 14, 52);
    scene.fog = sceneFog;

    // Studio environment map for crisp PBR clearcoat reflections (subtle so shadow sides keep rich contrast)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    pmremGenerator.dispose();

    // Camera-tracked 3-point scientific lighting rig for consistent 3D depth perception from any angle
    const hemiLight = new THREE.HemisphereLight(0xc7d2fe, 0x050811, 0.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.15);
    keyLight.position.set(18, 28, 24);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.03;
      keyLight.shadow.radius = 2.5;
    }
    scene.add(keyLight.target);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.42);
    fillLight.position.set(-20, -10, 14);
    scene.add(fillLight.target);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.9);
    rimLight.position.set(10, 16, -26);
    scene.add(rimLight.target);
    scene.add(rimLight);

    const aspect = width / height;
    const perspCamera = new THREE.PerspectiveCamera(42, aspect, 0.1, 2000);
    const orthoHalfHeight = 14;
    const orthoCamera = new THREE.OrthographicCamera(
      -orthoHalfHeight * aspect,
      orthoHalfHeight * aspect,
      orthoHalfHeight,
      -orthoHalfHeight,
      0.1,
      2000,
    );

    const initialProj = propsRef.current.projection;
    let activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera =
      initialProj === 'orthographic' ? orthoCamera : perspCamera;

    const controls = new OrbitControls(activeCamera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 1.05;
    controls.panSpeed = 0.85;
    controls.minDistance = 1.2;
    controls.maxDistance = 600;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Atom InstancedMesh (no chemical bonds!) with clearcoat PBR + Fresnel silhouette depth contour
    const sphereSegments = isSoftwareGl ? 18 : 28;
    const sphereRings = isSoftwareGl ? 14 : 20;
    const atomGeo = new THREE.SphereGeometry(1, sphereSegments, sphereRings);
    const atomMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.42,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.45,
    });
    atomMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float atomNdotV = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
        float atomContour = mix(0.42, 1.05, smoothstep(0.0, 0.56, atomNdotV));
        outgoingLight *= atomContour;
        #include <opaque_fragment>
        `,
      );
    };
    const atomMesh = new THREE.InstancedMesh(
      atomGeo,
      atomMat,
      MAX_ATOM_INSTANCES,
    );
    atomMesh.count = 0;
    atomMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    atomMesh.frustumCulled = false;
    atomMesh.castShadow = !isSoftwareGl;
    atomMesh.receiveShadow = !isSoftwareGl;
    scene.add(atomMesh);

    // Selection halo InstancedMesh (bright amber-yellow outer shell)
    const haloGeo = new THREE.SphereGeometry(1, 16, 12);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.FrontSide,
      fog: false,
    });
    const selectionHaloMesh = new THREE.InstancedMesh(
      haloGeo,
      haloMat,
      MAX_ATOM_INSTANCES,
    );
    selectionHaloMesh.count = 0;
    selectionHaloMesh.frustumCulled = false;
    selectionHaloMesh.raycast = () => {}; // non-pickable visual halo
    scene.add(selectionHaloMesh);

    // Periodic image InstancedMesh (selected atoms only, semi-transparent)
    const periodicMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.05,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      fog: false,
    });
    const periodicImageMesh = new THREE.InstancedMesh(
      atomGeo,
      periodicMat,
      MAX_IMAGE_INSTANCES,
    );
    periodicImageMesh.count = 0;
    periodicImageMesh.frustumCulled = false;
    scene.add(periodicImageMesh);

    // Subtle cyan ring around periodic image atoms so they are visually distinct from real atoms
    const periodicHaloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      wireframe: true,
      fog: false,
    });
    const periodicHaloMesh = new THREE.InstancedMesh(
      haloGeo,
      periodicHaloMat,
      MAX_IMAGE_INSTANCES,
    );
    periodicHaloMesh.count = 0;
    periodicHaloMesh.frustumCulled = false;
    periodicHaloMesh.raycast = () => {};
    scene.add(periodicHaloMesh);

    // Triclinic simulation box wireframe (fades smoothly with depth fog)
    const boxGeo = new THREE.BufferGeometry();
    boxGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(24 * 3), 3),
    );
    const boxMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.85,
      fog: true,
    });
    const boxLines = new THREE.LineSegments(boxGeo, boxMat);
    boxLines.frustumCulled = false;
    scene.add(boxLines);

    // Lattice basis triad (a, b, c)
    const axesGroup = new THREE.Group();
    scene.add(axesGroup);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, activeCamera);
    }

    let rafId = 0;
    let afterDrawTimerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let destroyed = false;
    let currentOrthoHalfHeight = orthoHalfHeight;

    // Label pool for Atom IDs
    const labelPool: HTMLSpanElement[] = [];

    const updateLabels = () => {
      const overlay = labelsLayerRef.current;
      const state = threeRef.current;
      if (!overlay || !state) return;

      const {
        showAtomIds: showIds,
        selectedAtomIds: selIds,
        atomSizeScale: sizeScale,
        isolatedMoleculeId: isoMolId,
      } = propsRef.current;
      const visibleAtoms = state.visibleAtoms;

      // Show IDs for all visible atoms when showAtomIds is ON, or always show IDs for selected atoms (up to 64 selected)
      const targets: AtomRecord[] = [];
      if (showIds) {
        const cap = Math.min(visibleAtoms.length, 600);
        for (let i = 0; i < cap; i++) targets.push(visibleAtoms[i]);
      } else if (selIds.size > 0) {
        for (let i = 0; i < visibleAtoms.length; i++) {
          if (selIds.has(visibleAtoms[i].id)) {
            targets.push(visibleAtoms[i]);
          }
        }
      }

      const w = overlay.clientWidth;
      const h = overlay.clientHeight;
      let used = 0;

      for (let i = 0; i < targets.length; i++) {
        const atom = targets[i];
        const spec = getElementSpec(atom.element);
        _projVec.set(
          atom.x,
          atom.y + spec.radius * sizeScale * 0.9,
          atom.z,
        );
        _projVec.project(state.activeCamera);

        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const sx = ((_projVec.x + 1) * 0.5) * w;
        const sy = ((-_projVec.y + 1) * 0.5) * h;
        if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;

        let el = labelPool[used];
        if (!el) {
          el = document.createElement('span');
          el.className =
            'absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none font-mono text-[10px] leading-none px-1 py-0.5 rounded';
          overlay.appendChild(el);
          labelPool.push(el);
        }
        const isSel = selIds.has(atom.id);
        el.textContent = String(atom.id);
        el.style.display = 'block';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 4).toFixed(1)}px, 0) translate(-50%, -100%)`;
        if (isSel) {
          _color.set(spec.color);
          if (atom.mol > 0 && isoMolId === null) {
            _color.lerp(_assignedTint, 0.45);
          }
          el.style.backgroundColor = `#${_color.getHexString()}`;
          el.style.color = getContrastTextColor(_color);
          el.style.fontWeight = '600';
          el.style.border = '1px solid #FDE047';
          el.style.boxShadow = '0 1px 3px rgba(0, 0, 0, 0.65)';
        } else {
          el.style.backgroundColor = 'rgba(15, 23, 42, 0.78)';
          el.style.color = '#E2E8F0';
          el.style.fontWeight = '400';
          el.style.border = '1px solid rgba(148, 163, 184, 0.25)';
          el.style.boxShadow = 'none';
        }
        used++;
      }

      for (let i = used; i < labelPool.length; i++) {
        labelPool[i].style.display = 'none';
      }
    };

    const afterDraw = (cb: () => void) => {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          afterDrawTimerId = window.setTimeout(cb, 32);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const startedAt = performance.now();
        const poll = () => {
          if (destroyed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          const timedOut = performance.now() - startedAt >= 100;
          if (status === gl.UNSIGNALED && !timedOut) {
            afterDrawTimerId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            afterDrawTimerId = window.setTimeout(cb, 24);
          }
        };
        afterDrawTimerId = window.setTimeout(poll, 8);
      } catch {
        afterDrawTimerId = window.setTimeout(cb, 32);
      }
    };

    const sceneBounds = computeSceneBounds(
      propsRef.current.atoms,
      propsRef.current.lattice,
    );

    const updateShadowFrustum = () => {
      if (isSoftwareGl) return;
      const extent = Math.max(sceneBounds.radius * 1.15, 6);
      const lightDist = Math.max(sceneBounds.radius * 2.4, 24);
      keyLight.shadow.camera.left = -extent;
      keyLight.shadow.camera.right = extent;
      keyLight.shadow.camera.top = extent;
      keyLight.shadow.camera.bottom = -extent;
      keyLight.shadow.camera.near = Math.max(0.5, lightDist - extent * 1.6);
      keyLight.shadow.camera.far = lightDist + extent * 1.8;
      keyLight.shadow.camera.updateProjectionMatrix();
    };
    updateShadowFrustum();

    const updateLightingAndDepth = () => {
      activeCamera.updateMatrixWorld();
      _camRight.setFromMatrixColumn(activeCamera.matrixWorld, 0).normalize();
      _camUp.setFromMatrixColumn(activeCamera.matrixWorld, 1).normalize();
      _camForward.setFromMatrixColumn(activeCamera.matrixWorld, 2).normalize();

      const lightDist = Math.max(sceneBounds.radius * 2.4, 24);

      // Warm key from upper-left-front relative to current view
      _lightOffset
        .copy(_camRight)
        .multiplyScalar(-0.55)
        .addScaledVector(_camUp, 0.78)
        .addScaledVector(_camForward, 0.72)
        .normalize()
        .multiplyScalar(lightDist);
      keyLight.position.copy(sceneBounds.center).add(_lightOffset);
      keyLight.target.position.copy(sceneBounds.center);
      keyLight.target.updateMatrixWorld();

      // Cool fill from lower-right-front so shadow sides stay readable
      _lightOffset
        .copy(_camRight)
        .multiplyScalar(0.82)
        .addScaledVector(_camUp, -0.36)
        .addScaledVector(_camForward, 0.45)
        .normalize()
        .multiplyScalar(lightDist);
      fillLight.position.copy(sceneBounds.center).add(_lightOffset);
      fillLight.target.position.copy(sceneBounds.center);
      fillLight.target.updateMatrixWorld();

      // Cool back-rim light to separate overlapping foreground and rear molecules
      _lightOffset
        .copy(_camRight)
        .multiplyScalar(0.45)
        .addScaledVector(_camUp, 0.62)
        .addScaledVector(_camForward, -0.88)
        .normalize()
        .multiplyScalar(lightDist);
      rimLight.position.copy(sceneBounds.center).add(_lightOffset);
      rimLight.target.position.copy(sceneBounds.center);
      rimLight.target.updateMatrixWorld();

      // Dynamic depth fog calibrated along view direction so panning in orthographic mode never shifts fog depth
      const centerDepth = Math.max(
        0.5,
        _vec3.copy(activeCamera.position).sub(sceneBounds.center).dot(_camForward),
      );
      sceneFog.near = Math.max(0.5, centerDepth - sceneBounds.radius * 0.35);
      sceneFog.far = Math.max(
        sceneFog.near + 8,
        centerDepth + sceneBounds.radius * 2.15,
      );
    };

    const requestRender = () => {
      if (destroyed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (destroyed) return;
        renderDirty = false;
        const stillDamping = controls.update();
        updateLightingAndDepth();
        renderer.render(scene, activeCamera);
        updateLabels();
        const done = () => {
          if (destroyed) return;
          renderBusy = false;
          if (renderDirty || (stillDamping && !isSoftwareGl)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    let cameraSaveTimer = 0;
    const scheduleCameraSave = () => {
      if (!propsRef.current.onCameraChange) return;
      window.clearTimeout(cameraSaveTimer);
      cameraSaveTimer = window.setTimeout(() => {
        const pos = activeCamera.position;
        const tgt = controls.target;
        const effectiveHalfHeight =
          currentOrthoHalfHeight / Math.max(orthoCamera.zoom, 0.05);
        propsRef.current.onCameraChange?.({
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          projection: propsRef.current.projection,
          orthoZoom: effectiveHalfHeight,
        });
      }, 250);
    };

    let lastAxisBadgeKey = '';
    const updateAxisBadge = (
      snap: { axis: CardinalAxisId; snapped: boolean } | null,
    ) => {
      const nextKey = snap ? `${snap.axis}:${snap.snapped ? '1' : '0'}` : '';
      if (nextKey === lastAxisBadgeKey) return;
      lastAxisBadgeKey = nextKey;
      setAxisSnapState(snap);
    };

    const handleControlsChange = () => {
      requestRender();
      const dx = activeCamera.position.x - controls.target.x;
      const dy = activeCamera.position.y - controls.target.y;
      const dz = activeCamera.position.z - controls.target.z;
      const match = findNearestCardinalAxis(
        [dx, dy, dz],
        DEFAULT_AXIS_SNAP_THRESHOLD_DEG,
      );
      if (match) {
        const dist = Math.max(Math.hypot(dx, dy, dz), 1.2);
        const [sx, sy, sz] = computeSnappedCameraOffset(match.axis, dist);
        const isAligned = Math.hypot(dx - sx, dy - sy, dz - sz) < 1e-3 * dist;
        updateAxisBadge({ axis: match.axis, snapped: isAligned });
      } else {
        updateAxisBadge(null);
      }
      scheduleCameraSave();
    };

    const handleControlsEnd = () => {
      const dx = activeCamera.position.x - controls.target.x;
      const dy = activeCamera.position.y - controls.target.y;
      const dz = activeCamera.position.z - controls.target.z;
      const match = findNearestCardinalAxis(
        [dx, dy, dz],
        DEFAULT_AXIS_SNAP_THRESHOLD_DEG,
      );
      if (!match) {
        updateAxisBadge(null);
        return;
      }

      const dist = Math.max(Math.hypot(dx, dy, dz), 1.2);
      const [sx, sy, sz] = computeSnappedCameraOffset(match.axis, dist);
      if (Math.hypot(dx - sx, dy - sy, dz - sz) >= 1e-4 * dist) {
        const prevDamp = controls.enableDamping;
        controls.enableDamping = false;
        controls.update();
        activeCamera.position.set(
          controls.target.x + sx,
          controls.target.y + sy,
          controls.target.z + sz,
        );
        controls.update();
        controls.enableDamping = prevDamp;
        requestRender();
        scheduleCameraSave();
      }
      updateAxisBadge({ axis: match.axis, snapped: true });
    };

    controls.addEventListener('change', handleControlsChange);
    controls.addEventListener('end', handleControlsEnd);

    const syncCameraProjection = (proj: CameraProjection) => {
      const targetCam = proj === 'orthographic' ? orthoCamera : perspCamera;
      if (targetCam === activeCamera) return;

      const w = Math.max(containerEl.clientWidth, 1);
      const h = Math.max(containerEl.clientHeight, 1);
      const asp = w / h;

      targetCam.position.copy(activeCamera.position);
      targetCam.quaternion.copy(activeCamera.quaternion);
      targetCam.up.copy(activeCamera.up);

      const dist = activeCamera.position.distanceTo(controls.target);
      const dir = activeCamera.position.clone().sub(controls.target);
      const halfFovRad = THREE.MathUtils.degToRad(perspCamera.fov * 0.5);

      if (proj === 'orthographic') {
        currentOrthoHalfHeight = Math.tan(halfFovRad) * dist;
        orthoCamera.left = -currentOrthoHalfHeight * asp;
        orthoCamera.right = currentOrthoHalfHeight * asp;
        orthoCamera.top = currentOrthoHalfHeight;
        orthoCamera.bottom = -currentOrthoHalfHeight;
        orthoCamera.zoom = 1;
        orthoCamera.updateProjectionMatrix();

        // Keep orthographic camera outside bounding sphere so front atoms aren't near-clipped
        const safeDist = Math.max(dist, sceneBounds.radius * 2.2, 24);
        if (dir.lengthSq() > 1e-6 && safeDist > dist) {
          dir.normalize().multiplyScalar(safeDist);
          targetCam.position.copy(controls.target).add(dir);
        }
      } else {
        const effectiveHalfHeight =
          currentOrthoHalfHeight / Math.max(orthoCamera.zoom, 0.05);
        const targetDist = Math.max(
          effectiveHalfHeight / Math.tan(halfFovRad),
          1.5,
        );
        if (dir.lengthSq() > 1e-6) {
          dir.normalize().multiplyScalar(targetDist);
          targetCam.position.copy(controls.target).add(dir);
        }
        perspCamera.aspect = asp;
        perspCamera.updateProjectionMatrix();
      }

      activeCamera = targetCam;
      controls.object = activeCamera;
      if (threeRef.current) {
        threeRef.current.activeCamera = activeCamera;
        threeRef.current.orthoHalfHeight = currentOrthoHalfHeight;
      }
      controls.update();
      requestRender();
    };

    const fitCamera = (_smooth: boolean) => {
      const { atoms: curAtoms, lattice: curLattice } = propsRef.current;
      const { center, radius } = computeSceneBounds(curAtoms, curLattice);
      const w = Math.max(containerEl.clientWidth, 1);
      const h = Math.max(containerEl.clientHeight, 1);
      const asp = w / h;

      const fovVRad = THREE.MathUtils.degToRad(perspCamera.fov);
      const fovHRad = 2 * Math.atan(Math.tan(fovVRad * 0.5) * asp);
      const limitingFov = Math.min(fovVRad, fovHRad);
      const dist = (radius / Math.sin(limitingFov * 0.5)) * 1.12;

      controls.target.copy(center);
      activeCamera.position.set(
        center.x + dist * 0.65,
        center.y + dist * 0.45,
        center.z + dist * 0.72,
      );

      currentOrthoHalfHeight = radius * (asp < 1 ? 1.15 / asp : 1.15);
      orthoCamera.left = -currentOrthoHalfHeight * asp;
      orthoCamera.right = currentOrthoHalfHeight * asp;
      orthoCamera.top = currentOrthoHalfHeight;
      orthoCamera.bottom = -currentOrthoHalfHeight;
      orthoCamera.zoom = 1;
      orthoCamera.updateProjectionMatrix();
      perspCamera.aspect = asp;
      perspCamera.updateProjectionMatrix();

      activeCamera.lookAt(center);
      controls.update();
      requestRender();
    };

    const restoreCamera = (snapshot: CameraSnapshot) => {
      const w = Math.max(containerEl.clientWidth, 1);
      const h = Math.max(containerEl.clientHeight, 1);
      const asp = w / h;
      activeCamera.position.set(...snapshot.position);
      controls.target.set(...snapshot.target);
      if (snapshot.orthoZoom && snapshot.orthoZoom > 0) {
        currentOrthoHalfHeight = snapshot.orthoZoom;
        orthoCamera.left = -currentOrthoHalfHeight * asp;
        orthoCamera.right = currentOrthoHalfHeight * asp;
        orthoCamera.top = currentOrthoHalfHeight;
        orthoCamera.bottom = -currentOrthoHalfHeight;
        orthoCamera.zoom = 1;
        orthoCamera.updateProjectionMatrix();
        if (threeRef.current) {
          threeRef.current.orthoHalfHeight = currentOrthoHalfHeight;
        }
      }
      controls.update();
      requestRender();
    };

    const focusOnAtom = (atomId: number) => {
      const atom = propsRef.current.atoms.find((a) => a.id === atomId);
      if (!atom) return;
      const offset = activeCamera.position.clone().sub(controls.target);
      const currentDist = offset.length();

      if (activeCamera === orthoCamera) {
        const safeDist = Math.max(currentDist, sceneBounds.radius * 2.2, 24);
        if (offset.lengthSq() > 1e-6) {
          offset.normalize().multiplyScalar(safeDist);
        } else {
          offset.set(4, 3, 5).normalize().multiplyScalar(safeDist);
        }
        controls.target.set(atom.x, atom.y, atom.z);
        activeCamera.position.copy(controls.target).add(offset);
        orthoCamera.zoom = Math.min(
          Math.max(orthoCamera.zoom, currentOrthoHalfHeight / 4.2),
          12,
        );
        orthoCamera.updateProjectionMatrix();
      } else {
        const targetDist = Math.min(currentDist, 10);
        if (offset.lengthSq() > 1e-6) {
          offset.normalize().multiplyScalar(targetDist);
        } else {
          offset.set(4, 3, 5);
        }
        controls.target.set(atom.x, atom.y, atom.z);
        activeCamera.position.copy(controls.target).add(offset);
      }

      controls.update();
      requestRender();
    };

    // Raycasting, single-click selection, and 2D box/lasso fence selection
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const activePointers = new Set<number>();
    let downInfo: {
      x: number;
      y: number;
      time: number;
      hadMultiTouch: boolean;
      button: number;
    } | null = null;

    let fenceDraft: {
      pointerId: number;
      shape: FenceShape;
      start: ScreenPoint;
      end: ScreenPoint;
      points: ScreenPoint[];
      operation: FenceOperation;
      usedShiftOrbitBypass: boolean;
      projectedAtoms: ProjectedAtomPoint[];
      lastPreviewTime: number;
    } | null = null;

    const getLocalPoint = (clientX: number, clientY: number): ScreenPoint => {
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(rect.width, clientX - rect.left)),
        y: Math.max(0, Math.min(rect.height, clientY - rect.top)),
      };
    };

    const projectVisibleAtoms = (): ProjectedAtomPoint[] => {
      const state = threeRef.current;
      if (!state) return [];
      const w = Math.max(containerEl.clientWidth, 1);
      const h = Math.max(containerEl.clientHeight, 1);
      const visible = state.visibleAtoms;
      const out: ProjectedAtomPoint[] = [];
      state.activeCamera.updateMatrixWorld();

      for (let i = 0; i < visible.length; i++) {
        const atom = visible[i];
        _projVec.set(atom.x, atom.y, atom.z);
        _projVec.project(state.activeCamera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const sx = (_projVec.x + 1) * 0.5 * w;
        const sy = (-_projVec.y + 1) * 0.5 * h;
        out.push({ id: atom.id, x: sx, y: sy });
      }
      return out;
    };

    const cancelActiveFence = () => {
      if (!fenceDraft) return;
      if (fenceDraft.usedShiftOrbitBypass) {
        controls.enabled = true;
      }
      fenceDraft = null;
      setActiveFence(null);
    };

    const getPointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickAtomAt = (
      clientX: number,
      clientY: number,
    ): { atom: AtomRecord; isPeriodicImage: boolean } | null => {
      const state = threeRef.current;
      if (!state) return null;
      getPointerNdc(clientX, clientY);
      raycaster.setFromCamera(pointerNdc, state.activeCamera);

      const targets: THREE.Object3D[] = [];
      if (state.atomMesh.count > 0) targets.push(state.atomMesh);
      if (state.periodicImageMesh.count > 0) targets.push(state.periodicImageMesh);
      if (targets.length === 0) return null;

      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;

      const hit = hits[0];
      if (hit.instanceId === undefined) return null;

      if (hit.object === state.atomMesh) {
        const atom = state.visibleAtoms[hit.instanceId];
        return atom ? { atom, isPeriodicImage: false } : null;
      }
      if (hit.object === state.periodicImageMesh) {
        const parentId = state.periodicParentIds[hit.instanceId];
        const atom = propsRef.current.atoms.find((a) => a.id === parentId);
        return atom ? { atom, isPeriodicImage: true } : null;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      activePointers.add(e.pointerId);
      if (activePointers.size > 1) {
        if (downInfo) downInfo.hadMultiTouch = true;
        cancelActiveFence();
        return;
      }
      if (e.button !== 0 && e.pointerType === 'mouse') {
        downInfo = null;
        return;
      }
      downInfo = {
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
        hadMultiTouch: false,
        button: e.button,
      };

      const mode = propsRef.current.interactionMode;
      const fenceShape: FenceShape | null =
        mode === 'box'
          ? 'box'
          : mode === 'lasso'
            ? 'lasso'
            : e.shiftKey && e.pointerType === 'mouse'
              ? 'box'
              : null;

      if (fenceShape) {
        const usedShiftBypass = mode === 'orbit';
        if (usedShiftBypass) {
          controls.enabled = false;
        }
        const localPt = getLocalPoint(e.clientX, e.clientY);
        fenceDraft = {
          pointerId: e.pointerId,
          shape: fenceShape,
          start: localPt,
          end: localPt,
          points: [localPt],
          operation: e.altKey ? 'subtract' : 'add',
          usedShiftOrbitBypass: usedShiftBypass,
          projectedAtoms: projectVisibleAtoms(),
          lastPreviewTime: 0,
        };
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (downInfo && activePointers.size > 1) {
        downInfo.hadMultiTouch = true;
      }
      if (!fenceDraft || e.pointerId !== fenceDraft.pointerId) return;

      const localPt = getLocalPoint(e.clientX, e.clientY);
      fenceDraft.end = localPt;
      fenceDraft.operation = e.altKey ? 'subtract' : 'add';

      if (fenceDraft.shape === 'lasso') {
        const lastPt = fenceDraft.points[fenceDraft.points.length - 1];
        if (
          !lastPt ||
          Math.hypot(localPt.x - lastPt.x, localPt.y - lastPt.y) >= 4
        ) {
          fenceDraft.points.push(localPt);
        }
      }

      if (!hasFenceArea(fenceDraft, 6)) {
        return;
      }

      const now = performance.now();
      if (now - fenceDraft.lastPreviewTime >= 16) {
        fenceDraft.lastPreviewTime = now;
        const previewIds = selectAtomIdsInFence(fenceDraft.projectedAtoms, fenceDraft);
        setActiveFence({
          shape: fenceDraft.shape,
          start: fenceDraft.start,
          end: fenceDraft.end,
          points:
            fenceDraft.shape === 'lasso'
              ? fenceDraft.points.slice()
              : [],
          operation: fenceDraft.operation,
          previewCount: previewIds.length,
        });
      }
    };

    let lastHoverTime = 0;
    const onMouseHoverMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || activePointers.size > 0 || fenceDraft) {
        return;
      }
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;

      const picked = pickAtomAt(e.clientX, e.clientY);
      const mode = propsRef.current.interactionMode;
      renderer.domElement.style.cursor =
        mode !== 'orbit' || e.shiftKey
          ? 'crosshair'
          : picked
            ? 'pointer'
            : 'grab';
      setHoveredInfo(picked);
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);

      if (fenceDraft && e.pointerId === fenceDraft.pointerId) {
        const finishedFence = fenceDraft;
        const localPt = getLocalPoint(e.clientX, e.clientY);
        finishedFence.end = localPt;
        if (finishedFence.shape === 'lasso') {
          finishedFence.points = simplifyLassoPoints([
            ...finishedFence.points,
            localPt,
          ]);
        }

        if (finishedFence.usedShiftOrbitBypass) {
          controls.enabled = true;
        }
        fenceDraft = null;
        setActiveFence(null);

        if (hasFenceArea(finishedFence, 6)) {
          downInfo = null;
          const enclosedIds = selectAtomIdsInFence(
            finishedFence.projectedAtoms,
            finishedFence,
          );
          if (enclosedIds.length > 0) {
            propsRef.current.onFenceSelectAtoms(
              enclosedIds,
              e.altKey ? 'subtract' : finishedFence.operation,
            );
          }
          return;
        }
      }

      if (!downInfo) return;
      const dist = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
      const threshold = e.pointerType === 'touch' ? 12 : 6;
      const validTap = !downInfo.hadMultiTouch && dist <= threshold;
      downInfo = null;

      if (!validTap) return;
      const picked = pickAtomAt(e.clientX, e.clientY);
      if (picked) {
        propsRef.current.onToggleAtomSelection(picked.atom.id);
      }
    };

    const onWindowPointerCancel = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      downInfo = null;
      cancelActiveFence();
    };

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fenceDraft) {
        e.stopPropagation();
        downInfo = null;
        cancelActiveFence();
      }
    };

    // Capture-phase pointerdown ensures Shift+Drag disables OrbitControls before OrbitControls captures the pointer
    renderer.domElement.addEventListener('pointerdown', onPointerDown, {
      capture: true,
    });
    renderer.domElement.addEventListener('pointermove', onMouseHoverMove);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    window.addEventListener('keydown', onWindowKeyDown, { capture: true });

    // ResizeObserver for crisp container-driven sizing
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || destroyed) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 1);
      const h = Math.max(Math.floor(entry.contentRect.height), 1);
      const asp = w / h;

      perspCamera.aspect = asp;
      perspCamera.updateProjectionMatrix();

      orthoCamera.left = -currentOrthoHalfHeight * asp;
      orthoCamera.right = currentOrthoHalfHeight * asp;
      orthoCamera.top = currentOrthoHalfHeight;
      orthoCamera.bottom = -currentOrthoHalfHeight;
      orthoCamera.updateProjectionMatrix();

      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(containerEl);

    const dispose = () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(afterDrawTimerId);
      window.clearTimeout(cameraSaveTimer);
      resizeObserver.disconnect();
      controls.removeEventListener('change', handleControlsChange);
      controls.removeEventListener('end', handleControlsEnd);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown, {
        capture: true,
      });
      renderer.domElement.removeEventListener('pointermove', onMouseHoverMove);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      window.removeEventListener('keydown', onWindowKeyDown, { capture: true });
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      atomGeo.dispose();
      atomMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      periodicMat.dispose();
      periodicHaloMat.dispose();
      boxGeo.dispose();
      boxMat.dispose();
      renderer.dispose();
    };

    threeRef.current = {
      renderer,
      scene,
      perspCamera,
      orthoCamera,
      activeCamera,
      controls,
      atomMesh,
      selectionHaloMesh,
      periodicImageMesh,
      periodicHaloMesh,
      boxLines,
      axesGroup,
      visibleAtoms: [],
      periodicParentIds: [],
      isSoftwareGl,
      orthoHalfHeight: currentOrthoHalfHeight,
      sceneBounds,
      updateShadowFrustum,
      requestRender,
      updateLabels,
      syncCameraProjection,
      restoreCamera,
      fitCamera,
      focusOnAtom,
      dispose,
    };

    // Initial camera placement (restored from IDB if present, else fit to box)
    const initCam = propsRef.current.initialCamera;
    if (initCam) {
      restoreCamera(initCam);
    } else {
      fitCamera(false);
    }

    return () => {
      dispose();
      threeRef.current = null;
    };
  }, []);

  // Restore saved camera when switching projects
  useEffect(() => {
    const state = threeRef.current;
    if (!state) return;
    if (initialCamera) {
      state.restoreCamera(initialCamera);
    } else {
      state.fitCamera(false);
    }
    // Only trigger when initialCamera object reference explicitly changes (project load/import)
  }, [initialCamera]);

  // Sync camera projection toggle
  useEffect(() => {
    threeRef.current?.syncCameraProjection(projection);
  }, [projection]);

  // Sync OrbitControls mouse/touch bindings with interactionMode (Orbit vs Box/Lasso Fence)
  useEffect(() => {
    const state = threeRef.current;
    if (!state) return;
    if (interactionMode === 'orbit') {
      state.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      state.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      state.renderer.domElement.style.cursor = 'grab';
    } else {
      state.controls.mouseButtons = {
        LEFT: null,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      state.controls.touches = {
        ONE: null,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      state.renderer.domElement.style.cursor = 'crosshair';
    }
    state.controls.enabled = true;
    state.controls.update();
  }, [interactionMode]);

  // Update simulation box wireframe when lattice or visibility changes
  useEffect(() => {
    const state = threeRef.current;
    if (!state) return;

    state.boxLines.visible = showSimulationBox && lattice !== null;
    state.axesGroup.visible = showSimulationBox && lattice !== null;

    if (lattice) {
      const { a, b, c } = lattice;
      const p000: [number, number, number] = [0, 0, 0];
      const p100: [number, number, number] = a;
      const p010: [number, number, number] = b;
      const p001: [number, number, number] = c;
      const p110: [number, number, number] = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
      const p101: [number, number, number] = [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
      const p011: [number, number, number] = [b[0] + c[0], b[1] + c[1], b[2] + c[2]];
      const p111: [number, number, number] = [
        a[0] + b[0] + c[0],
        a[1] + b[1] + c[1],
        a[2] + b[2] + c[2],
      ];

      const segments = [
        p000, p100, p010, p110, p001, p101, p011, p111, // along a
        p000, p010, p100, p110, p001, p011, p101, p111, // along b
        p000, p001, p100, p101, p010, p011, p110, p111, // along c
      ];
      const posAttr = state.boxLines.geometry.getAttribute(
        'position',
      ) as THREE.BufferAttribute;
      for (let i = 0; i < segments.length; i++) {
        posAttr.setXYZ(i, segments[i][0], segments[i][1], segments[i][2]);
      }
      posAttr.needsUpdate = true;
      state.boxLines.geometry.computeBoundingSphere();

      // Update a/b/c lattice vector indicators near origin
      while (state.axesGroup.children.length > 0) {
        const child = state.axesGroup.children[0] as THREE.Line;
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
        state.axesGroup.remove(child);
      }
      const addAxisLine = (vec: [number, number, number], colorHex: number) => {
        const len = Math.hypot(vec[0], vec[1], vec[2]);
        if (len < 1e-6) return;
        const scale = Math.min(2.6 / len, 0.25);
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(vec[0] * scale, vec[1] * scale, vec[2] * scale),
        ]);
        const mat = new THREE.LineBasicMaterial({ color: colorHex });
        state.axesGroup.add(new THREE.Line(geo, mat));
      };
      addAxisLine(a, 0xef4444);
      addAxisLine(b, 0x22c55e);
      addAxisLine(c, 0x3b82f6);
    }

    state.requestRender();
  }, [lattice, showSimulationBox]);

  // Update atom instances, selection halos, and selected-only periodic images
  useEffect(() => {
    const state = threeRef.current;
    if (!state) return;

    const updatedBounds = computeSceneBounds(atoms, lattice);
    state.sceneBounds.center.copy(updatedBounds.center);
    state.sceneBounds.radius = updatedBounds.radius;
    state.updateShadowFrustum();

    // 1. Determine visible atoms strictly by rendering visibility rules (never mutating dataset!)
    const visibleAtoms: AtomRecord[] = [];
    const visibleAtomIdSet = new Set<number>();

    for (let i = 0; i < atoms.length; i++) {
      const atom = atoms[i];
      let isVisible = false;
      if (isolatedMoleculeId !== null) {
        isVisible = atom.mol === isolatedMoleculeId;
      } else if (atom.mol === 0) {
        isVisible = true;
      } else if (showAssignedMolecules) {
        isVisible = true;
      }
      if (isVisible) {
        visibleAtoms.push(atom);
        visibleAtomIdSet.add(atom.id);
      }
    }

    state.visibleAtoms = visibleAtoms;

    // 2. Populate main atom InstancedMesh
    const atomCount = Math.min(visibleAtoms.length, MAX_ATOM_INSTANCES);
    state.atomMesh.count = atomCount;
    let haloCount = 0;

    for (let i = 0; i < atomCount; i++) {
      const atom = visibleAtoms[i];
      const spec = getElementSpec(atom.element);
      const r = spec.radius * atomSizeScale;

      _dummy.position.set(atom.x, atom.y, atom.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(r);
      _dummy.updateMatrix();
      state.atomMesh.setMatrixAt(i, _dummy.matrix);

      _color.set(spec.color);
      // Visually distinguish already-assigned atoms when Show Assigned Molecules is ON (unless isolated)
      if (atom.mol > 0 && isolatedMoleculeId === null) {
        _color.lerp(_assignedTint, 0.45);
      }
      state.atomMesh.setColorAt(i, _color);

      if (selectedAtomIds.has(atom.id)) {
        _dummy.scale.setScalar(r * 1.42);
        _dummy.updateMatrix();
        state.selectionHaloMesh.setMatrixAt(haloCount, _dummy.matrix);
        haloCount++;
      }
    }

    state.atomMesh.instanceMatrix.needsUpdate = true;
    if (state.atomMesh.instanceColor) {
      state.atomMesh.instanceColor.needsUpdate = true;
    }
    if (atomCount > 0) {
      state.atomMesh.computeBoundingBox();
      state.atomMesh.computeBoundingSphere();
    }

    state.selectionHaloMesh.count = haloCount;
    if (haloCount > 0) {
      state.selectionHaloMesh.instanceMatrix.needsUpdate = true;
      state.selectionHaloMesh.computeBoundingSphere();
    }

    // 3. Populate selected-only periodic images (display-only!)
    if (showPeriodicImages && lattice && selectedAtomIds.size > 0) {
      const images = computeSelectedPeriodicImages(
        atoms,
        selectedAtomIds,
        visibleAtomIdSet,
        lattice,
        periodicRange,
      );
      const imgCount = Math.min(images.length, MAX_IMAGE_INSTANCES);
      state.periodicImageMesh.count = imgCount;
      state.periodicHaloMesh.count = imgCount;
      const parentIds: number[] = new Array(imgCount);

      for (let i = 0; i < imgCount; i++) {
        const img = images[i];
        const spec = getElementSpec(img.element);
        const r = spec.radius * atomSizeScale;

        _dummy.position.set(img.x, img.y, img.z);
        _dummy.scale.setScalar(r);
        _dummy.updateMatrix();
        state.periodicImageMesh.setMatrixAt(i, _dummy.matrix);

        _dummy.scale.setScalar(r * 1.24);
        _dummy.updateMatrix();
        state.periodicHaloMesh.setMatrixAt(i, _dummy.matrix);

        _color.set(spec.color);
        state.periodicImageMesh.setColorAt(i, _color);
        parentIds[i] = img.parentId;
      }

      state.periodicParentIds = parentIds;
      state.periodicImageMesh.instanceMatrix.needsUpdate = true;
      state.periodicHaloMesh.instanceMatrix.needsUpdate = true;
      if (state.periodicImageMesh.instanceColor) {
        state.periodicImageMesh.instanceColor.needsUpdate = true;
      }
      if (imgCount > 0) {
        state.periodicImageMesh.computeBoundingBox();
        state.periodicImageMesh.computeBoundingSphere();
      }
    } else {
      state.periodicImageMesh.count = 0;
      state.periodicHaloMesh.count = 0;
      state.periodicParentIds = [];
    }

    state.updateLabels();
    state.requestRender();
  }, [
    atoms,
    lattice,
    selectedAtomIds,
    showAssignedMolecules,
    isolatedMoleculeId,
    showPeriodicImages,
    periodicRange,
    atomSizeScale,
    showAtomIds,
  ]);

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      threeRef.current?.fitCamera(false);
    },
    fitToBox: () => {
      threeRef.current?.fitCamera(false);
    },
    focusAtom: (atomId: number) => {
      threeRef.current?.focusOnAtom(atomId);
    },
  }));

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-[#090C12] select-none"
    >
      <div ref={canvasMountRef} className="h-full w-full" />
      <div
        ref={labelsLayerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090C12]/90 p-6 text-center">
          <div className="max-w-sm rounded-lg border border-amber-500/40 bg-[#111622] p-4">
            <p className="text-sm font-semibold text-amber-300">
              WebGL Graphics Context Paused
            </p>
            <p className="mt-1 text-xs text-slate-300">
              Your browser reclaimed GPU memory. Your molecular assignments remain safely saved.
            </p>
          </div>
        </div>
      )}

      {/* Live Box / Lasso Fence Selection Overlay */}
      {activeFence && (
        <div
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
          aria-hidden="true"
        >
          <svg className="h-full w-full">
            {activeFence.shape === 'box' ? (
              <rect
                x={Math.min(activeFence.start.x, activeFence.end.x)}
                y={Math.min(activeFence.start.y, activeFence.end.y)}
                width={Math.abs(activeFence.end.x - activeFence.start.x)}
                height={Math.abs(activeFence.end.y - activeFence.start.y)}
                fill={
                  activeFence.operation === 'subtract'
                    ? 'rgba(251, 113, 133, 0.14)'
                    : 'rgba(34, 211, 238, 0.14)'
                }
                stroke={
                  activeFence.operation === 'subtract' ? '#FB7185' : '#22D3EE'
                }
                strokeWidth={1.75}
                strokeDasharray="6 4"
              />
            ) : (
              activeFence.points.length >= 2 && (
                <polygon
                  points={activeFence.points
                    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                    .join(' ')}
                  fill={
                    activeFence.operation === 'subtract'
                      ? 'rgba(251, 113, 133, 0.14)'
                      : 'rgba(34, 211, 238, 0.14)'
                  }
                  stroke={
                    activeFence.operation === 'subtract' ? '#FB7185' : '#22D3EE'
                  }
                  strokeWidth={1.75}
                  strokeDasharray="6 4"
                  strokeLinejoin="round"
                />
              )
            )}
          </svg>
          <div
            style={{
              transform: `translate3d(${Math.round(activeFence.end.x + 12)}px, ${Math.round(activeFence.end.y + 12)}px, 0)`,
            }}
            className={`absolute top-0 left-0 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold shadow-md ${
              activeFence.operation === 'subtract'
                ? 'border-rose-500/70 bg-[#0D111A]/95 text-rose-300'
                : 'border-cyan-500/70 bg-[#0D111A]/95 text-cyan-200'
            }`}
          >
            {activeFence.operation === 'subtract' ? '−' : '+'}
            {activeFence.previewCount}{' '}
            {activeFence.previewCount === 1 ? 'atom' : 'atoms'}
          </div>
        </div>
      )}

      {/* Viewport Interaction Mode Bar (Orbit vs Box Fence vs Lasso Fence) */}
      <div
        role="toolbar"
        aria-label="Viewport interaction tool"
        className="absolute bottom-3 right-3 lg:bottom-auto lg:top-3 lg:right-3 z-20 flex items-center gap-0.5 rounded-lg border border-slate-700/90 bg-[#0D111A]/95 p-1 shadow-lg"
      >
        {(
          [
            {
              id: 'orbit',
              label: 'Orbit',
              icon: Rotate3d,
              title: 'Orbit & Click (Hold Shift + Drag for quick Box Fence)',
            },
            {
              id: 'box',
              label: 'Box',
              icon: BoxSelect,
              title: 'Box Fence Select (Drag to add, Alt+Drag to remove, Right-drag to pan)',
            },
            {
              id: 'lasso',
              label: 'Lasso',
              icon: Lasso,
              title: 'Lasso Fence Select (Draw region to add, Alt+Drag to remove, Right-drag to pan)',
            },
          ] as Array<{
            id: InteractionMode;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            title: string;
          }>
        ).map((tool) => {
          const Icon = tool.icon;
          const active = interactionMode === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onChangeInteractionMode(tool.id)}
              aria-pressed={active}
              title={tool.title}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer min-h-[32px] ${
                active
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* Cardinal Axis Snap / Alignment Badge */}
      {axisSnapState && (
        <div
          data-testid="axis-snap-badge"
          className={`pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-mono shadow-md ${
            axisSnapState.snapped
              ? 'border-cyan-500/60 bg-[#0D111A]/95 text-cyan-300'
              : 'border-slate-700/80 bg-[#0D111A]/90 text-slate-300'
          }`}
        >
          <span>
            {axisSnapState.snapped
              ? `Axis: ${axisSnapState.axis}`
              : `Snap → ${axisSnapState.axis}`}
          </span>
        </div>
      )}

      {/* Subtle corner hover readout (non-intrusive, solid dark fill without backdrop-blur over WebGL) */}
      {hoveredInfo && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-md border border-slate-700/80 bg-[#0D111A]/95 px-2.5 py-1.5 text-xs font-mono text-slate-200 shadow-md">
          <span className="font-semibold text-cyan-300">
            #{hoveredInfo.atom.id}
          </span>
          <span className="mx-1.5 text-slate-500">·</span>
          <span className="font-semibold text-white">
            {hoveredInfo.atom.element}
          </span>
          <span className="mx-1.5 text-slate-500">·</span>
          <span
            className={
              hoveredInfo.atom.mol > 0 ? 'text-emerald-400' : 'text-slate-400'
            }
          >
            mol {hoveredInfo.atom.mol}
          </span>
          {hoveredInfo.isPeriodicImage && (
            <>
              <span className="mx-1.5 text-slate-500">·</span>
              <span className="text-sky-400">periodic image</span>
            </>
          )}
          <div className="mt-0.5 text-[11px] text-slate-400">
            ({hoveredInfo.atom.x.toFixed(3)}, {hoveredInfo.atom.y.toFixed(3)},{' '}
            {hoveredInfo.atom.z.toFixed(3)}) Å
          </div>
        </div>
      )}

      {/* Element color legend in bottom-left corner */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden sm:flex items-center gap-3 rounded-md border border-slate-800 bg-[#0D111A]/90 px-2.5 py-1 text-[11px] text-slate-300">
        {[
          { el: 'H', bg: '#F8FAFC' },
          { el: 'C', bg: '#4B5563' },
          { el: 'N', bg: '#3B82F6' },
          { el: 'O', bg: '#EF4444' },
          { el: 'Cl', bg: '#22C55E' },
        ].map((item) => (
          <span key={item.el} className="inline-flex items-center gap-1 font-mono">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full border border-white/20"
              style={{ backgroundColor: item.bg }}
            />
            {item.el}
          </span>
        ))}
        <span className="text-slate-500">|</span>
        <span className="inline-flex items-center gap-1 font-mono text-amber-300">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-amber-400" />
          Selected
        </span>
      </div>
    </div>
  );
});
