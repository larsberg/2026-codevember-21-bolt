import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';

export function createRadialBackground() {
  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({
    uniforms: {
      startColor: { value: new Color() },
      stopColor: { value: new Color() },
      viewportScale: { value: new Vector2(1, 1) },
    },
    depthTest: false,
    depthWrite: false,
    allowOverride: false,
    dithering: true,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }
    `,
    fragmentShader: `
      #include <common>
      #include <dithering_pars_fragment>
      uniform vec3 startColor, stopColor;
      uniform vec2 viewportScale;
      varying vec2 vUv;
      void main() {
        float radius = length((vUv - 0.5) * viewportScale);
        float falloff = smoothstep(0.04, 0.60, radius);
        gl_FragColor = vec4(mix(startColor, stopColor, falloff), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Radial background';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;

  return {
    mesh,
    setColors({ backgroundStart, backgroundStop }) {
      material.uniforms.startColor.value.set(backgroundStart);
      material.uniforms.stopColor.value.set(backgroundStop);
    },
    resize(width, height) {
      const shortestSide = Math.max(1, Math.min(width, height));
      material.uniforms.viewportScale.value.set(width / shortestSide, height / shortestSide);
    },
    dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); },
  };
}
