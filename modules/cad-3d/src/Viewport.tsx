'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { MeshData, Transform } from '@engineering-platform/geometry-engine';
import type { Pose } from '@engineering-platform/physics-engine';
import type { CadFeature } from './document';

type Props = {
  features: CadFeature[];
  meshes: MeshData[];
  selected: string[];
  poses: Pose[] | undefined;
  workplane: 'XY' | 'XZ' | 'YZ';
  projection: 'perspective' | 'orthographic';
  mode: 'translate' | 'rotate' | 'scale';
  snap: boolean;
  editable: boolean;
  onSelect: (id: string | undefined, additive: boolean) => void;
  onTransform: (id: string, transform: Transform) => void;
  onError: (message: string) => void;
};

type RenderMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const colors = [0x7165ff, 0x2fbb97, 0xef945b, 0xe154a4];

export function Viewport(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const refresh = useRef<() => void>(undefined);
  useEffect(() => {
    latest.current = props;
    refresh.current?.();
  }, [props]);

  useEffect(() => {
    const element = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      latest.current.onError('WebGL2 is unavailable. You can still edit through the object list.');
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    element.append(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', '3D model viewport');

    const scene = new THREE.Scene();
    function palette(name: string, fallback: string) {
      return getComputedStyle(element).getPropertyValue(name).trim() || fallback;
    }
    function makeGrid() {
      return new THREE.GridHelper(240, 24,
        palette('--cad-grid-main', '#7d8fcd'), palette('--cad-grid-detail', '#c1ccee'));
    }
    const background = new THREE.Color(palette('--cad-canvas-bg', '#eaf0ff'));
    scene.background = background;
    let grid = makeGrid();
    const themeObserver = new MutationObserver(() => {
      background.set(palette('--cad-canvas-bg', '#eaf0ff'));
      const next = makeGrid();
      next.rotation.copy(grid.rotation);
      scene.remove(grid);
      grid.dispose();
      grid = next;
      scene.add(grid);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    grid.rotation.x = Math.PI / 2;
    const axes = new THREE.AxesHelper(42);
    scene.add(grid, axes, new THREE.HemisphereLight(0xedf9ff, 0x687782, 2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(40, -70, 100);
    scene.add(key);
    const perspective = new THREE.PerspectiveCamera(45, 1, 0.1, 100_000);
    const orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100_000);
    perspective.up.set(0, 0, 1);
    orthographic.up.copy(perspective.up);
    perspective.position.set(130, -165, 120);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspective;
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.target.set(0, 0, 10);
    orbit.enableDamping = true;
    orbit.update();

    const gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.setSize(0.8);
    scene.add(gizmo.getHelper());
    const objects = new Map<string, RenderMesh>();
    const initialColors = new Map<string, number>();
    let displayed: MeshData[] | undefined;
    let suppressPick = false;
    let start: [number, number] | undefined;
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();

    function resize() {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      perspective.aspect = width / height;
      perspective.updateProjectionMatrix();
      const halfHeight = orbit.target.distanceTo(camera.position) * Math.tan(Math.PI / 8);
      orthographic.left = -halfHeight * width / height;
      orthographic.right = -orthographic.left;
      orthographic.top = halfHeight;
      orthographic.bottom = -halfHeight;
      orthographic.updateProjectionMatrix();
    }

    function clear() {
      gizmo.detach();
      for (const mesh of objects.values()) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      objects.clear();
      initialColors.clear();
    }

    function update() {
      const { features, meshes, selected, poses, projection, workplane, mode, snap, editable } = latest.current;
      grid.rotation.set(workplane === 'XY' ? Math.PI / 2 : 0, 0, workplane === 'YZ' ? Math.PI / 2 : 0);
      const nextCamera = projection === 'perspective' ? perspective : orthographic;
      if (nextCamera !== camera) {
        nextCamera.position.copy(camera.position);
        nextCamera.quaternion.copy(camera.quaternion);
        nextCamera.zoom = 1;
        camera = nextCamera;
        orbit.object = camera;
        gizmo.camera = camera;
        orbit.update();
        resize();
      }
      if (meshes !== displayed) {
        clear();
        displayed = meshes;
        for (const [index, model] of meshes.entries()) {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.BufferAttribute(model.vertices, 3));
          geometry.setIndex(new THREE.BufferAttribute(model.triangles, 1));
          geometry.computeVertexNormals();
          const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colors[index % colors.length], flatShading: true }));
          mesh.userData.id = model.id;
          scene.add(mesh);
          objects.set(model.id, mesh);
          initialColors.set(model.id, colors[index % colors.length]);
        }
      }
      for (const feature of features) {
        const mesh = objects.get(feature.id);
        if (!mesh) continue;
        if (mesh !== gizmo.object || !gizmo.dragging) {
          const pose = poses?.find(pose => pose.id === feature.id);
          mesh.position.fromArray(pose?.position ?? feature.transform.position);
          mesh.quaternion.fromArray(pose?.rotation ?? feature.transform.rotation);
          mesh.scale.fromArray(feature.transform.scale);
        }
        mesh.material.color.set(feature.color ?? initialColors.get(feature.id) ?? colors[0]);
        mesh.material.emissive.setHex(selected.includes(feature.id) ? 0x254b50 : 0x000000);
      }
      gizmo.setMode(mode);
      gizmo.setTranslationSnap(snap ? 5 : null);
      gizmo.setRotationSnap(snap ? Math.PI / 12 : null);
      gizmo.setScaleSnap(snap ? 0.1 : null);
      const target = editable && !poses && selected.length === 1 ? objects.get(selected[0]) : undefined;
      if (target && gizmo.object !== target) gizmo.attach(target);
      if (!target && gizmo.object) gizmo.detach();
    }

    gizmo.addEventListener('dragging-changed', () => { orbit.enabled = !gizmo.dragging; });
    gizmo.addEventListener('mouseDown', () => { suppressPick = true; });
    gizmo.addEventListener('mouseUp', () => {
      const object = gizmo.object;
      if (!object) return;
      latest.current.onTransform(object.userData.id, {
        position: object.position.toArray(),
        rotation: object.quaternion.normalize().toArray(),
        scale: object.scale.toArray(),
      });
    });
    const down = (event: PointerEvent) => {
      start = event.button === 0 ? [event.clientX, event.clientY] : undefined;
    };
    const up = (event: PointerEvent) => {
      const blocked = suppressPick;
      suppressPick = false;
      if (!start || blocked || Math.hypot(start[0] - event.clientX, start[1] - event.clientY) > 4) return;
      const box = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects([...objects.values()], false)[0];
      latest.current.onSelect(hit?.object.userData.id, event.shiftKey);
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointerup', up);
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    refresh.current = update;
    update();
    resize();
    renderer.setAnimationLoop(() => {
      orbit.update();
      renderer.render(scene, camera);
    });
    return () => {
      refresh.current = undefined;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      themeObserver.disconnect();
      clear();
      grid.dispose();
      axes.dispose();
      gizmo.dispose();
      orbit.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} className="cad-canvas" />;
}
