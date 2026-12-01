import * as THREE from "three";
import { DRAWING_SIZE } from "./objects.js";

export const GPU_FILTERS = { off: -1, original: 0, sobel: 1, limiar: 2 };

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Cada fragmento (pixel) é processado em paralelo na GPU.
const fragmentShader = /* glsl */ `
uniform sampler2D map;
uniform vec2 texel;      // tamanho de 1 pixel em coordenadas UV
uniform int mode;        // 0 original, 1 Sobel, 2 limiar
uniform float threshold;
varying vec2 vUv;

// Luminância com os mesmos pesos do cvtColor RGBA2GRAY (BT.601).
float luma(vec2 offset) {
  return dot(texture2D(map, vUv + offset * texel).rgb, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 color = texture2D(map, vUv).rgb;
  if (mode == 1) {
    // Vizinhança 3x3
    float tl = luma(vec2(-1.0,  1.0)), t = luma(vec2(0.0,  1.0)), tr = luma(vec2(1.0,  1.0));
    float l  = luma(vec2(-1.0,  0.0)),                             r  = luma(vec2(1.0,  0.0));
    float bl = luma(vec2(-1.0, -1.0)), b = luma(vec2(0.0, -1.0)), br = luma(vec2(1.0, -1.0));
    // Kernels de Sobel: Gx = [-1 0 1; -2 0 2; -1 0 1], Gy = [1 2 1; 0 0 0; -1 -2 -1]
    float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    float gy =  tl + 2.0 * t + tr - bl - 2.0 * b - br;
    float magnitude = length(vec2(gx, gy));
    float edge = smoothstep(threshold * 0.5, threshold, magnitude);
    color = mix(vec3(0.06, 0.10, 0.14), vec3(0.53, 0.84, 0.74), edge);
  } else if (mode == 2) {
    // Limiarização global: tinta (escura) vira branco, papel vira preto, como na máscara do OpenCV.
    color = vec3(1.0 - step(threshold, luma(vec2(0.0))));
  }
  gl_FragColor = vec4(color, 1.0);
}
`;

/** Plano atrás do objeto que mostra a folha corrigida filtrada por um shader próprio. */
export function createGpuFilter() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      texel: { value: new THREE.Vector2(1 / 384, 1 / 384) },
      mode: { value: GPU_FILTERS.sobel },
      threshold: { value: 0.4 },
    },
    vertexShader,
    fragmentShader,
    toneMapped: false,
  });
  const geometry = new THREE.PlaneGeometry(DRAWING_SIZE, DRAWING_SIZE);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "filtro-gpu";
  mesh.position.z = -1.3;
  mesh.visible = false;
  let texture = null;
  let source = null;

  function setSource(canvas) {
    if (!canvas?.width || canvas === source) return;
    source = canvas;
    texture?.dispose();
    // Sem conversão de espaço de cor: o shader lê os valores RGB crus, como o OpenCV.
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    material.uniforms.map.value = texture;
    material.uniforms.texel.value.set(1 / canvas.width, 1 / canvas.height);
  }

  function setOptions({ filter, threshold } = {}) {
    if (filter !== undefined) {
      const mode = GPU_FILTERS[filter] ?? GPU_FILTERS.off;
      mesh.visible = mode !== GPU_FILTERS.off;
      if (mesh.visible) material.uniforms.mode.value = mode;
    }
    if (threshold !== undefined)
      material.uniforms.threshold.value = Number(threshold);
  }

  function dispose() {
    texture?.dispose();
    geometry.dispose();
    material.dispose();
  }

  return { mesh, setSource, setOptions, dispose };
}
