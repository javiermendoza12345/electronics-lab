import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildBoard3D, disposeBoard3D } from './board3d';
import type { PcbLayout } from './layout';
import { t } from '../../../app/i18n';

type View = 'iso' | 'top' | 'bottom';

/**
 * Vista 3D de la placa montada: se gira arrastrando, se acerca con la rueda y se desplaza
 * con el botón derecho. Se carga aparte (three.js solo se descarga al abrirla).
 */
export default function Board3DView({ layout, name, onClose }: { readonly layout: PcbLayout; readonly name: string; readonly onClose: () => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const api = useRef<{ view: (v: View) => void; spin: (on: boolean) => void } | null>(null);
  const [spin, setSpin] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      el.textContent = t('Este navegador no puede mostrar gráficos 3D (WebGL desactivado).');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.domElement.setAttribute('aria-label', t('Placa de {0} en 3D', { 0: name }));
    renderer.domElement.setAttribute('role', 'img');
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');
    scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(60, 120, 80);
    sun.castShadow = true;
    scene.add(sun);
    const under = new THREE.DirectionalLight('#ffffff', 0.9);
    under.position.set(-40, -100, -60);
    scene.add(under);

    const board = buildBoard3D(layout);
    scene.add(board.group);
    const span = Math.max(board.size.width, board.size.depth, 20);
    sun.shadow.camera.left = -span;
    sun.shadow.camera.right = span;
    sun.shadow.camera.top = span;
    sun.shadow.camera.bottom = -span;

    const camera = new THREE.PerspectiveCamera(40, 1, 1, span * 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = span * 0.3;
    controls.maxDistance = span * 6;

    const views: Record<View, THREE.Vector3> = {
      iso: new THREE.Vector3(span * 0.35, span * 0.7, span * 0.7),
      top: new THREE.Vector3(0, span * 1.25, 0.001),
      bottom: new THREE.Vector3(0, -span * 1.25, 0.001),
    };
    const view = (v: View) => {
      camera.position.copy(views[v]);
      controls.target.set(0, 0, 0);
      controls.update();
    };
    view('iso');

    const resize = () => {
      const w = el.clientWidth || 800;
      const h = el.clientHeight || 500;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });
    api.current = {
      view,
      spin: (on) => {
        controls.autoRotate = on;
        controls.autoRotateSpeed = 2;
      },
    };
    return () => {
      api.current = null;
      ro.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      disposeBoard3D(board.group);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [layout, name]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parts = layout.parts.filter((p) => !p.external).length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Fondo: un clic fuera de la placa cierra la vista (con el teclado, Esc). */}
      <button type="button" aria-hidden="true" tabIndex={-1} className="absolute inset-0 cursor-default bg-slate-950/70" onClick={onClose} />
      <dialog open aria-modal="true" aria-label={t('Placa montada en 3D')} className="card relative flex h-[85vh] w-[min(1200px,95vw)] flex-col overflow-hidden text-inherit shadow-xl">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-sm">
          <h2 className="mr-auto font-semibold text-slate-800">
            {name}{t(': placa montada en 3D')}{' '}
            <span className="font-normal text-slate-500">
              ({parts} {t('piezas,')} {layout.jumpers.length} {t('puentes)')}
            </span>
          </h2>
          <button type="button" className="btn-secondary px-2 py-1" onClick={() => api.current?.view('iso')}>
            {t('Perspectiva')}
          </button>
          <button type="button" className="btn-secondary px-2 py-1" onClick={() => api.current?.view('top')}>
            {t('Piezas (arriba)')}
          </button>
          <button type="button" className="btn-secondary px-2 py-1" onClick={() => api.current?.view('bottom')}>
            {t('Cobre (abajo)')}
          </button>
          <button
            type="button"
            aria-pressed={spin}
            className="btn-secondary px-2 py-1"
            onClick={() => {
              api.current?.spin(!spin);
              setSpin(!spin);
            }}
          >
            {t('Girar')}
          </button>
          <button type="button" className="btn-primary px-3 py-1" onClick={onClose}>
            {t('Cerrar')}
          </button>
        </div>
        <div ref={host} className="min-h-0 flex-1 cursor-grab p-0 text-sm text-red-800 active:cursor-grabbing" />
        <p className="border-t border-slate-200 px-3 py-1.5 text-xs text-slate-500">{t('Arrastra para girar, rueda para acercar, botón derecho para desplazar. Esc para cerrar.')}</p>
      </dialog>
    </div>
  );
}
