import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('1. Vessel3DViewer - Controles OrbitControls con inercia suave y zoomSpeed acotado', () => {
  const viewerSource = readFileSync(new URL('../vessel-3d-viewer.js', import.meta.url), 'utf8');

  // enableDamping y dampingFactor = 0.08
  assert.match(viewerSource, /controls\.enableDamping\s*=\s*true;/, 'enableDamping debe ser true');
  assert.match(viewerSource, /controls\.dampingFactor\s*=\s*0\.08;/, 'dampingFactor debe ser 0.08');

  // zoomSpeed en rango 0.35 - 0.5 (configurado a 0.4)
  assert.match(viewerSource, /controls\.zoomSpeed\s*=\s*0\.[3-5]/, 'zoomSpeed debe estar entre 0.35 y 0.5');

  // controls.update() dentro de animate()
  assert.match(viewerSource, /if\s*\(this\.controls\)\s*\{\s*this\.controls\.update\(\);|if\s*\(this\.controls\)\s*this\.controls\.update\(\);/, 'controls.update() debe ejecutarse en el loop de animación');
});

test('2. Vessel3DViewer - Normalización del evento wheel, factor exponencial y lerp suave', () => {
  const viewerSource = readFileSync(new URL('../vessel-3d-viewer.js', import.meta.url), 'utf8');

  // Intercepción en fase de captura para evitar saltos en Windows y doble zoom
  assert.match(viewerSource, /addEventListener\(\s*['"]wheel['"],\s*this\.onWheel,\s*\{[^}]*capture:\s*true/s, 'El listener de wheel debe capturar en fase de captura');
  assert.match(viewerSource, /e\.preventDefault\(\);/, 'preventDefault() debe llamarse en wheel');
  assert.match(viewerSource, /e\.stopPropagation\(\);/, 'stopPropagation() debe evitar propagación y doble zoom');

  // Normalización del paso delta
  assert.match(viewerSource, /Math\.max\(-1,\s*Math\.min\(1,\s*e\.deltaY\s*\/\s*100\)\)/, 'Delta normalizado entre -1 y 1 con e.deltaY / 100');

  // Multiplicador del 9% por paso
  assert.match(viewerSource, /targetDistance\s*\*=\s*Math\.pow\(1\.09,\s*delta\)/, 'Multiplicador suave del 9% (1.09) sobre targetDistance');

  // Interpolación suave del 14% por frame
  assert.match(viewerSource, /this\.currentDistance\s*\+=\s*diff\s*\*\s*0\.14;/, 'Interpolación suave lerp de currentDistance con 0.14');
});

test('3. Vessel3DViewer - Bounding box, bounding sphere, minDistance, maxDistance y clipping near/far', () => {
  const viewerSource = readFileSync(new URL('../vessel-3d-viewer.js', import.meta.url), 'utf8');

  // Cálculo de boundingBox / boundingSphere
  assert.match(viewerSource, /new THREE\.Box3\(\)/, 'Debe calcular Box3');
  assert.match(viewerSource, /box\.getBoundingSphere\(sphere\)/, 'Debe calcular Sphere');

  // minDistance seguro
  assert.match(viewerSource, /minDistance\s*=\s*Math\.max\(R\s*\*\s*0\.18,\s*6\)/, 'minDistance debe ser Math.max(R * 0.18, 6)');

  // maxDistance razonable (R * 3.8)
  assert.match(viewerSource, /maxDistance\s*=\s*R\s*\*\s*3\.[5-9]/, 'maxDistance debe estar entre R * 3.5 y R * 4.0');

  // Calibración de near y far para evitar recortes al acercarse a la carga
  assert.match(viewerSource, /camera\.near\s*=\s*Math\.max\(0\.2,\s*R\s*\*\s*0\.005\)/, 'camera.near ajustado');
  assert.match(viewerSource, /camera\.far\s*=\s*Math\.max\(2000,\s*R\s*\*\s*20\)/, 'camera.far ajustado');
  assert.match(viewerSource, /camera\.updateProjectionMatrix\(\)/, 'updateProjectionMatrix ejecutado');
});

test('4. Vessel3DViewer - Sincronización de targetDistance en presets y limpieza con AbortController', () => {
  const viewerSource = readFileSync(new URL('../vessel-3d-viewer.js', import.meta.url), 'utf8');

  // Sincronización en setViewPreset
  assert.match(viewerSource, /this\.targetDistance\s*=\s*Math\.max\(this\.minDistance/, 'targetDistance sincronizado en setViewPreset');
  assert.match(viewerSource, /this\.currentDistance\s*=\s*this\.targetDistance;/, 'currentDistance sincronizado en setViewPreset');

  // Presets soportados (3D Libre, Perfil, Planta, Popa)
  assert.match(viewerSource, /3d libre|3d_libre|threequarter/i, 'Soporta preset 3D Libre / threeQuarter');
  assert.match(viewerSource, /perfil|profile/i, 'Soporta preset Perfil');
  assert.match(viewerSource, /planta|top/i, 'Soporta preset Planta');
  assert.match(viewerSource, /popa|stern/i, 'Soporta preset Popa');

  // Limpieza con AbortController y removeEventListeners
  assert.match(viewerSource, /this\.abortController\s*=\s*new AbortController\(\);/, 'AbortController instanciado en setupEventListeners');
  assert.match(viewerSource, /this\.abortController\.abort\(\);/, 'AbortController abortado en limpieza');
  assert.match(viewerSource, /removeEventListener\(\s*['"]wheel['"]/i, 'removeEventListener para wheel');
});

test('5. UI - Botones de preset 3D Libre, Perfil, Planta, Popa y Cerrar Simulador Espacial en index.html', () => {
  const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  // Modal y título de visor
  assert.match(indexHtml, /Visor de Bote \/ Bodega \/ Carga y Grúas 3D V2/, 'Título oficial en index.html');

  // Botón 3D Libre
  assert.match(indexHtml, /onclick="setStowageH18Camera3D\('threeQuarter'\)"[^>]*title="3D Libre"[^>]*>3D Libre<\/button>/, 'Botón 3D Libre presente');

  // Botón Perfil
  assert.match(indexHtml, /onclick="setStowageH18Camera3D\('profile'\)"[^>]*>Perfil<\/button>/, 'Botón Perfil presente');

  // Botón Planta
  assert.match(indexHtml, /onclick="setStowageH18Camera3D\('top'\)"[^>]*>Planta<\/button>/, 'Botón Planta presente');

  // Botón Popa
  assert.match(indexHtml, /onclick="setStowageH18Camera3D\('stern'\)"[^>]*>Popa<\/button>/, 'Botón Popa presente');

  // Botón Cerrar Simulador Espacial
  assert.match(indexHtml, /onclick="closeStowageH183D\(\)"[^>]*title="Cerrar Simulador Espacial"/, 'Botón Cerrar Simulador Espacial');
});
