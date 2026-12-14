import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { ResourceConstraintsReport } from '../engine/resourceConstraintsEngine';
import { ChevronDown, ChevronUp, Compass, Grid3x3, Lock } from 'lucide-react';

interface Spatial3DViewProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  constraintsReport?: ResourceConstraintsReport;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummyObj = new THREE.Object3D();

function createProceduralGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1;
  for (let i = 64; i < 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRadialContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a composite 5-9 part procedural 3D hardware assembly (`THREE.Group`)
 * grounded at y = 0 with varied roughness/metalness across primary, secondary, and accent parts.
 */
function buildCompositeNodeModel(
  node: ArchNode,
  accentHex: string,
  statusHex: string,
  isSelected: boolean,
  isComplianceFlagged: boolean,
  shadowTex: THREE.CanvasTexture,
  initialWireframe: boolean,
): {
  root: THREE.Group;
  hitProxy: THREE.Mesh;
  structuralMats: THREE.MeshStandardMaterial[];
  internalBusMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0x1e3a5f : isComplianceFlagged ? 0x3b1224 : 0x1e293b,
    roughness: 0.72,
    metalness: 0.28,
    wireframe: initialWireframe,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    roughness: 0.24,
    metalness: 0.82,
    wireframe: initialWireframe,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.42,
    metalness: 0.75,
    wireframe: initialWireframe,
  });
  const statusMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(statusHex),
    emissive: new THREE.Color(statusHex),
    emissiveIntensity: isSelected || isComplianceFlagged ? 0.9 : 0.45,
    roughness: 0.2,
    metalness: 0.3,
  });
  const internalBusMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: initialWireframe ? 0.95 : 0.25,
    roughness: 0.22,
    metalness: 0.65,
  });

  // Internal connectivity junction core & vertical backplane riser (visible inside wireframe hulls)
  const internalHub = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 1), internalBusMat);
  internalHub.position.y = 1.0;
  group.add(internalHub);

  const internalRiser = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.82, 8),
    internalBusMat,
  );
  internalRiser.position.y = 0.62;
  group.add(internalRiser);

  // Soft radial contact shadow flush on y = 0.015
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(1.75, 24),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.015;
  group.add(shadowMesh);

  if (isComplianceFlagged) {
    const policyHalo = new THREE.Mesh(
      new THREE.RingGeometry(1.42, 1.65, 28),
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xe11d48,
        emissiveIntensity: 0.85,
        roughness: 0.3,
        side: THREE.DoubleSide,
      }),
    );
    policyHalo.rotation.x = -Math.PI / 2;
    policyHalo.position.y = 0.035;
    group.add(policyHalo);
  }

  // Base mounting plinth (Part 1)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 2.2), darkMetalMat);
  plinth.position.y = 0.11;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Provider accent collar (Part 2)
  const collar = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 2.04), trimMat);
  collar.position.y = 0.26;
  group.add(collar);

  if (node.category === 'database' || node.category === 'storage') {
    // Multi-platter cylindrical storage cluster (6 parts)
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 1.85, 24), darkMetalMat);
    core.position.y = 1.22;
    core.castShadow = true;
    group.add(core);

    for (let i = 0; i < 3; i++) {
      const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.28, 24), hullMat);
      platter.position.y = 0.65 + i * 0.55;
      platter.castShadow = true;
      group.add(platter);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.035, 10, 28), i === 2 ? statusMat : trimMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.65 + i * 0.55;
      group.add(ring);
    }

    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 0.22, 24), trimMat);
    dome.position.y = 2.18;
    group.add(dome);
  } else if (node.category === 'ingress' || node.category === 'security') {
    // Hexagonal Anycast Edge Gateway + twin antenna spires
    const hexBody = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 1.25, 6), hullMat);
    hexBody.position.y = 0.92;
    hexBody.castShadow = true;
    group.add(hexBody);

    const visorRing = new THREE.Mesh(new THREE.CylinderGeometry(1.01, 1.01, 0.14, 6), statusMat);
    visorRing.position.y = 1.25;
    group.add(visorRing);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.92, 0.28, 6), darkMetalMat);
    cap.position.y = 1.68;
    group.add(cap);

    for (const offset of [-0.42, 0.42]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.85, 10), trimMat);
      mast.position.set(offset, 2.2, 0);
      group.add(mast);
    }
  } else if (node.category === 'messaging' || node.category === 'observability') {
    // Dual-chamber Event Stream Conduit + manifold bridge
    for (const zOff of [-0.46, 0.46]) {
      const chamber = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.8, 20), hullMat);
      chamber.rotation.z = Math.PI / 2;
      chamber.position.set(0, 0.95, zOff);
      chamber.castShadow = true;
      group.add(chamber);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.16, 20), trimMat);
      band.rotation.z = Math.PI / 2;
      band.position.set(0, 0.95, zOff);
      group.add(band);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 1.3), darkMetalMat);
    bridge.position.y = 0.95;
    group.add(bridge);

    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), statusMat);
    beacon.position.y = 1.3;
    group.add(beacon);
  } else {
    // Compute Rack with server blades + replica count indicator + top fan cowls
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.75, 1.65), hullMat);
    chassis.position.y = 1.18;
    chassis.castShadow = true;
    group.add(chassis);

    const bladeCount = Math.min(4, Math.max(2, node.replicas));
    for (let b = 0; b < bladeCount; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.2, 1.4), darkMetalMat);
      blade.position.y = 0.58 + b * 0.36;
      group.add(blade);

      const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 1.44), b === bladeCount - 1 ? statusMat : trimMat);
      ledBar.position.set(0.52, 0.58 + b * 0.36, 0);
      group.add(ledBar);
    }

    const topShroud = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 1.4), trimMat);
    topShroud.position.y = 2.13;
    group.add(topShroud);
  }

  // Invisible simplified raycast collision proxy
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 2.6, 2.4),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.y = 1.3;
  hitProxy.userData = { nodeId: node.id };
  group.add(hitProxy);

  return {
    root: group,
    hitProxy,
    structuralMats: [hullMat, trimMat, darkMetalMat],
    internalBusMat,
  };
}

export const Spatial3DView: React.FC<Spatial3DViewProps> = ({
  blueprint,
  perfReport,
  complianceReport,
  constraintsReport,
  selectedNodeId,
  onSelectNode,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [explodedGap, setExplodedGap] = useState<number>(1.8);
  const [animatePackets, setAnimatePackets] = useState<boolean>(true);
  const [orbitEnabled, setOrbitEnabled] = useState<boolean>(true);
  const [wireframeMode, setWireframeMode] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [cameraPreset, setCameraPreset] = useState<'iso' | 'top' | 'front'>('iso');

  // Store mutable refs so React HUD updates never recreate the WebGL context
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;
  const orbitEnabledRef = useRef(orbitEnabled);
  orbitEnabledRef.current = orbitEnabled;
  const wireframeModeRef = useRef(wireframeMode);
  wireframeModeRef.current = wireframeMode;

  const sceneApiRef = useRef<{
    rebuildTopology: (
      bp: ArchitectureBlueprint,
      perf: PerformanceReport,
      comp: ComplianceReport,
      selId: string | null,
    ) => void;
    setTargetExploded: (gap: number) => void;
    setFlowActive: (active: boolean) => void;
    setOrbitEnabled: (enabled: boolean) => void;
    setWireframeMode: (wireframe: boolean) => void;
    flyToPreset: (preset: 'iso' | 'top' | 'front') => void;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(280, container.clientHeight);
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    scene.fog = new THREE.FogExp2(0x0b1120, 0.014);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.2, 220);
    camera.position.set(19, 17, 25);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 7;
    controls.maxDistance = 65;
    controls.target.set(0, 2.2, 0);

    // Warm key light + cool sky/ground HemisphereLight fill
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(16, 26, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -24;
    keyLight.shadow.camera.right = 24;
    keyLight.shadow.camera.top = 24;
    keyLight.shadow.camera.bottom = -24;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    // Architectural studio floor plane with crisp procedural grid texture
    const gridTex = createProceduralGridTexture(renderer.capabilities.getMaxAnisotropy());
    const shadowTex = createRadialContactShadowTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gridTex,
      roughness: 0.86,
      metalness: 0.14,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const topologyGroup = new THREE.Group();
    scene.add(topologyGroup);

    let hitProxies: THREE.Mesh[] = [];
    const structuralMaterials: THREE.MeshStandardMaterial[] = [];
    const slabMaterials: Array<{ mat: THREE.MeshStandardMaterial; tier: number }> = [];
    const internalBusMaterials: THREE.MeshStandardMaterial[] = [];
    const tierEntries: Array<{ group: THREE.Group; tier: number; baseX: number; baseZ: number; nodeId: string }> = [];
    const edgeCurves: Array<{
      curve: THREE.CatmullRomCurve3;
      srcId: string;
      dstId: string;
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      sync: boolean;
    }> = [];
    let packetInstancedMesh: THREE.InstancedMesh | null = null;

    let currentExploded = 1.8;
    let targetExploded = 1.8;
    let flowActive = true;
    let activeWireframe = wireframeModeRef.current;
    let cameraFlyTarget: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
    renderer.domElement.style.cursor = orbitEnabledRef.current ? 'grab' : 'default';

    controls.addEventListener('start', () => {
      cameraFlyTarget = null;
    });

    const nodeWorldPos = new Map<string, THREE.Vector3>();

    function map2DTo3D(node: ArchNode, nodes: ArchNode[]): { x: number; z: number } {
      const avgX = nodes.length > 0 ? nodes.reduce((s, n) => s + n.x, 0) / nodes.length : 480;
      const avgY = nodes.length > 0 ? nodes.reduce((s, n) => s + n.y, 0) / nodes.length : 220;
      const nx = ((node.x - avgX) / 420) * 10.5;
      const nz = ((node.y - avgY) / 210) * 6.2;
      return { x: nx, z: nz };
    }

    function rebuildConduits() {
      // Remove previous edge tubes & packet mesh
      for (const e of edgeCurves) {
        topologyGroup.remove(e.mesh);
        e.mesh.geometry.dispose();
        (e.mesh.material as THREE.Material).dispose();
      }
      edgeCurves.length = 0;
      if (packetInstancedMesh) {
        topologyGroup.remove(packetInstancedMesh);
        packetInstancedMesh.geometry.dispose();
        (packetInstancedMesh.material as THREE.Material).dispose();
        packetInstancedMesh = null;
      }

      const activeBp = latestBp;
      if (!activeBp) return;

      for (const edge of activeBp.edges) {
        const p1 = nodeWorldPos.get(edge.source);
        const p2 = nodeWorldPos.get(edge.target);
        if (!p1 || !p2) continue;

        const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
        mid.y += 1.15;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(p1.x, p1.y + 1.0, p1.z),
          mid,
          new THREE.Vector3(p2.x, p2.y + 1.0, p2.z),
        ]);

        const tubeGeo = new THREE.TubeGeometry(
          curve,
          20,
          activeWireframe ? (edge.sync ? 0.08 : 0.06) : edge.sync ? 0.065 : 0.045,
          8,
          false,
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: edge.sync ? 0x38bdf8 : 0xa78bfa,
          emissive: new THREE.Color(edge.sync ? 0x0284c7 : 0x7c3aed),
          emissiveIntensity: activeWireframe ? 0.85 : 0.16,
          roughness: 0.3,
          metalness: 0.6,
        });
        const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
        topologyGroup.add(tubeMesh);
        edgeCurves.push({
          curve,
          srcId: edge.source,
          dstId: edge.target,
          mesh: tubeMesh,
          mat: tubeMat,
          sync: edge.sync,
        });
      }

      if (edgeCurves.length > 0) {
        const pktGeo = new THREE.SphereGeometry(0.14, 12, 12);
        const pktMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.95,
          roughness: 0.2,
        });
        packetInstancedMesh = new THREE.InstancedMesh(pktGeo, pktMat, edgeCurves.length * 2);
        packetInstancedMesh.frustumCulled = false;
        topologyGroup.add(packetInstancedMesh);
      }
    }

    function applyWireframeMaterials(wireframe: boolean) {
      activeWireframe = wireframe;
      for (const mat of structuralMaterials) {
        mat.wireframe = wireframe;
        mat.needsUpdate = true;
      }
      for (const { mat, tier } of slabMaterials) {
        mat.wireframe = wireframe;
        mat.opacity = wireframe ? 0.42 : tier === 0 ? 0.35 : 0.16;
        mat.needsUpdate = true;
      }
      for (const busMat of internalBusMaterials) {
        busMat.emissiveIntensity = wireframe ? 0.95 : 0.25;
      }
      for (const ec of edgeCurves) {
        ec.mat.emissiveIntensity = wireframe ? 0.85 : 0.16;
      }
    }

    let latestBp: ArchitectureBlueprint | null = null;

    function rebuildTopology(
      bp: ArchitectureBlueprint,
      perf: PerformanceReport,
      comp: ComplianceReport,
      selId: string | null,
    ) {
      latestBp = bp;
      while (topologyGroup.children.length > 0) {
        const child = topologyGroup.children[0];
        topologyGroup.remove(child);
      }
      hitProxies = [];
      structuralMaterials.length = 0;
      slabMaterials.length = 0;
      internalBusMaterials.length = 0;
      tierEntries.length = 0;
      nodeWorldPos.clear();

      const metricMap = new Map(perf.nodeMetrics.map((m) => [m.nodeId, m]));

      // Add translucent tier platform slabs (offset by >= 0.03 on Y to avoid Z-fighting)
      for (let t = 0; t <= 3; t++) {
        const hasNodes = bp.nodes.some((n) => n.tier === t);
        if (!hasNodes) continue;
        const slabMat = new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          roughness: 0.8,
          metalness: 0.2,
          transparent: true,
          opacity: activeWireframe ? 0.42 : t === 0 ? 0.35 : 0.16,
          wireframe: activeWireframe,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const slab = new THREE.Mesh(new THREE.BoxGeometry(26, 0.08, 17), slabMat);
        slab.position.set(0, 0.04 + t * currentExploded, 0);
        slab.userData = { isTierSlab: true, tier: t };
        topologyGroup.add(slab);
        slabMaterials.push({ mat: slabMat, tier: t });
      }

      for (const node of bp.nodes) {
        const prov = PROVIDER_META[node.provider];
        const metric = metricMap.get(node.id);
        const nodeViolations = comp.violationsByNodeId[node.id] ?? [];
        const topConstraint = constraintsReport?.topConstraintByNodeId[node.id];
        const constraintExceeded = Boolean(topConstraint && !topConstraint.waived && topConstraint.status === 'exceeded');
        const constraintNear = Boolean(topConstraint && !topConstraint.waived && topConstraint.status === 'near-limit');
        const isFlagged = nodeViolations.length > 0 || constraintExceeded;
        const statusHex = isFlagged
          ? '#f43f5e'
          : constraintNear
            ? '#f59e0b'
            : metric?.status === 'bottleneck'
              ? '#ef4444'
              : metric?.status === 'elevated'
                ? '#f59e0b'
                : '#10b981';

        const { root, hitProxy, structuralMats, internalBusMat } = buildCompositeNodeModel(
          node,
          prov.accentHex,
          statusHex,
          selId === node.id,
          isFlagged,
          shadowTex,
          activeWireframe,
        );

        structuralMaterials.push(...structuralMats);
        internalBusMaterials.push(internalBusMat);

        const { x, z } = map2DTo3D(node, bp.nodes);
        const y = 0.08 + node.tier * currentExploded;
        root.position.set(x, y, z);
        topologyGroup.add(root);
        hitProxies.push(hitProxy);
        tierEntries.push({ group: root, tier: node.tier, baseX: x, baseZ: z, nodeId: node.id });
        nodeWorldPos.set(node.id, new THREE.Vector3(x, y, z));
      }

      rebuildConduits();
      requestRender();
    }

    // Software-WebGL safe render pacing (`afterDraw` + `requestRender`)
    let frameId = 0;
    let disposed = false;
    const startTimeMs = performance.now();
    let lastTimeMs = startTimeMs;

    function sampleTiming(): { dt: number; elapsed: number } {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTimeMs) / 1000));
      lastTimeMs = now;
      return { dt, elapsed: (now - startTimeMs) / 1000 };
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    let loopRunning = false;
    let renderBusy = false;
    let renderDirty = false;

    function stepScene(dt: number, elapsed: number): boolean {
      let needsMoreFrames = false;

      if (Math.abs(currentExploded - targetExploded) > 0.01) {
        currentExploded = THREE.MathUtils.damp(currentExploded, targetExploded, 7, dt);
        for (const child of topologyGroup.children) {
          if (child.userData?.isTierSlab) {
            child.position.y = 0.04 + child.userData.tier * currentExploded;
          }
        }
        for (const entry of tierEntries) {
          const ny = 0.08 + entry.tier * currentExploded;
          entry.group.position.y = ny;
          nodeWorldPos.get(entry.nodeId)?.set(entry.baseX, ny, entry.baseZ);
        }
        rebuildConduits();
        needsMoreFrames = true;
      }

      if (cameraFlyTarget) {
        camera.position.lerp(cameraFlyTarget.pos, 1 - Math.exp(-6 * dt));
        controls.target.lerp(cameraFlyTarget.look, 1 - Math.exp(-6 * dt));
        if (camera.position.distanceTo(cameraFlyTarget.pos) < 0.12) {
          cameraFlyTarget = null;
        } else {
          needsMoreFrames = true;
        }
      }

      if (packetInstancedMesh && edgeCurves.length > 0) {
        packetInstancedMesh.visible = flowActive;
        if (flowActive) {
          let idx = 0;
          for (let i = 0; i < edgeCurves.length; i++) {
            const ec = edgeCurves[i];
            for (let p = 0; p < 2; p++) {
              const t = (elapsed * (ec.sync ? 0.42 : 0.28) + p * 0.5 + i * 0.17) % 1;
              ec.curve.getPointAt(t, _vec3A);
              _dummyObj.position.copy(_vec3A);
              _dummyObj.updateMatrix();
              packetInstancedMesh.setMatrixAt(idx++, _dummyObj.matrix);
            }
          }
          packetInstancedMesh.instanceMatrix.needsUpdate = true;
          needsMoreFrames = true;
        }
      }

      controls.update();
      return needsMoreFrames;
    }

    function tickLoop() {
      if (disposed) return;
      const { dt, elapsed } = sampleTiming();
      const keepGoing = stepScene(dt, elapsed);
      renderer.render(scene, camera);

      if (keepGoing || flowActive) {
        loopRunning = true;
        if (isSoftwareGl) afterDraw(tickLoop);
        else frameId = requestAnimationFrame(tickLoop);
      } else {
        loopRunning = false;
      }
    }

    function requestRender() {
      if (disposed) return;
      if (flowActive) {
        if (!loopRunning) {
          loopRunning = true;
          lastTimeMs = performance.now();
          tickLoop();
        }
        return;
      }
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const { dt, elapsed } = sampleTiming();
        const more = stepScene(dt, elapsed);
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || more) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', () => {
      if (!loopRunning) requestRender();
    });

    // Raycasting on click for node selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
      if (hits.length > 0) {
        const hitNodeId = hits[0].object.userData?.nodeId as string | undefined;
        onSelectRef.current(hitNodeId ?? null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObs.observe(container);

    sceneApiRef.current = {
      rebuildTopology,
      setTargetExploded: (gap: number) => {
        targetExploded = gap;
        if (!loopRunning) {
          loopRunning = true;
          tickLoop();
        }
      },
      setFlowActive: (active: boolean) => {
        flowActive = active;
        requestRender();
      },
      setOrbitEnabled: (enabled: boolean) => {
        controls.enabled = enabled;
        controls.enableRotate = enabled;
        controls.enableZoom = enabled;
        controls.enablePan = enabled;
        renderer.domElement.style.cursor = enabled ? 'grab' : 'default';
        requestRender();
      },
      setWireframeMode: (wireframe: boolean) => {
        applyWireframeMaterials(wireframe);
        rebuildConduits();
        requestRender();
      },
      flyToPreset: (preset: 'iso' | 'top' | 'front') => {
        _vec3B.set(0, 2.2, 0);
        if (preset === 'iso') {
          cameraFlyTarget = { pos: new THREE.Vector3(16, 15, 20), look: _vec3B.clone() };
        } else if (preset === 'top') {
          cameraFlyTarget = { pos: new THREE.Vector3(0, 28, 3.5), look: _vec3B.clone() };
        } else {
          cameraFlyTarget = { pos: new THREE.Vector3(0, 8.5, 25), look: _vec3B.clone() };
        }
        if (!loopRunning) {
          loopRunning = true;
          tickLoop();
        }
      },
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      gridTex.dispose();
      shadowTex.dispose();
      envTexture.dispose();
      floorMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Synchronize 3D topology dynamically whenever blueprint, telemetry, compliance, or selection updates
  useEffect(() => {
    sceneApiRef.current?.rebuildTopology(blueprint, perfReport, complianceReport, selectedNodeId);
  }, [blueprint, perfReport, complianceReport, selectedNodeId]);

  useEffect(() => {
    sceneApiRef.current?.setTargetExploded(explodedGap);
  }, [explodedGap]);

  useEffect(() => {
    sceneApiRef.current?.setFlowActive(animatePackets);
  }, [animatePackets]);

  useEffect(() => {
    sceneApiRef.current?.setOrbitEnabled(orbitEnabled);
  }, [orbitEnabled]);

  useEffect(() => {
    sceneApiRef.current?.setWireframeMode(wireframeMode);
  }, [wireframeMode]);

  const selectedNode = blueprint.nodes.find((n) => n.id === selectedNodeId);

  return (
    <div
      data-testid="spatial-3d"
      data-node-count={blueprint.nodes.length}
      data-orbit-enabled={String(orbitEnabled)}
      data-wireframe-mode={String(wireframeMode)}
      className="relative w-full h-full bg-[#0b1120] overflow-hidden select-none"
    >
      {/* Dedicated WebGL Mount Container (Zero backdrop-blur over WebGL) */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {/* Minimal Top-Left Spec Header */}
      <div className="absolute top-3 left-4 pointer-events-none text-xs text-slate-300">
        <div className="font-semibold text-slate-100">
          3D Spatial Infrastructure Topology
        </div>
        <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
          {blueprint.nodes.length} assemblies · {blueprint.edges.length} conduits
          {' · '}
          {orbitEnabled ? 'Orbit Active' : 'Orbit Locked'}
          {wireframeMode ? ' · Wireframe X-Ray' : ''}
          {selectedNode ? ` · Selected: ${selectedNode.name}` : ''}
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Side-Panel Viewport Occlusion) */}
      <div
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[min(920px,96%)] flex flex-col items-center transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-28px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-md bg-slate-900 border border-b-0 border-slate-700 text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Controls (H)
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls (H)
            </>
          )}
        </button>

        <div className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 shadow-lg overflow-x-auto max-w-full">
          {/* Exploded Tier Separation Slider */}
          <div className="flex items-center gap-1.5 shrink-0">
            <label
              htmlFor="exploded-tier-slider"
              className="text-slate-400 whitespace-nowrap shrink-0"
            >
              Tier
            </label>
            <input
              id="exploded-tier-slider"
              aria-label="Tier Elevation"
              type="range"
              min={0}
              max={4.2}
              step={0.2}
              value={explodedGap}
              onChange={(e) => setExplodedGap(Number(e.target.value))}
              className="w-16 accent-sky-500"
            />
            <span className="font-mono tabular-nums text-slate-300 w-7">
              {explodedGap.toFixed(1)}m
            </span>
          </div>

          <span aria-hidden="true" className="text-slate-700 shrink-0">
            |
          </span>

          {/* Camera View Presets */}
          <div className="flex items-center gap-1 shrink-0">
            {(['iso', 'top', 'front'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setCameraPreset(preset);
                  sceneApiRef.current?.flyToPreset(preset);
                }}
                className={`px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cameraPreset === preset
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {preset === 'iso' ? 'Iso' : preset === 'top' ? 'Top' : 'Front'}
              </button>
            ))}
          </div>

          <span aria-hidden="true" className="text-slate-700 shrink-0">
            |
          </span>

          {/* Orbit Control Toggle */}
          <button
            type="button"
            data-testid="toggle-orbit-control"
            aria-pressed={orbitEnabled}
            onClick={() => setOrbitEnabled((v) => !v)}
            title={
              orbitEnabled
                ? 'Orbit navigation unlocked (drag to rotate/zoom/pan)'
                : 'Orbit navigation locked for fixed-angle node inspection'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
              orbitEnabled
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40 hover:bg-sky-500/30'
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
          >
            {orbitEnabled ? (
              <Compass className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Lock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Orbit Control</span>
          </button>

          {/* Wireframe Mode Toggle */}
          <button
            type="button"
            data-testid="toggle-wireframe-mode"
            aria-pressed={wireframeMode}
            onClick={() => setWireframeMode((v) => !v)}
            title="Toggle wireframe hulls to inspect internal cluster bus hubs and conduits"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
              wireframeMode
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/45 hover:bg-amber-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5 shrink-0" />
            <span>Wireframe Mode</span>
          </button>

          <span aria-hidden="true" className="text-slate-700 shrink-0">
            |
          </span>

          {/* Packet Flow Toggle */}
          <button
            type="button"
            aria-pressed={animatePackets}
            onClick={() => setAnimatePackets((v) => !v)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              animatePackets
                ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-800 text-slate-400 border border-slate-700'
            }`}
          >
            {animatePackets ? 'Packets: Live' : 'Packets: Paused'}
          </button>
        </div>
      </div>
    </div>
  );
};
