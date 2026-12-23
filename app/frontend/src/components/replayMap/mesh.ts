import * as THREE from 'three';

const LIMIT = 96 * 1024 * 1024;

export function checkMeshSize(size: number) {
  if (size < 16 || size > LIMIT) throw new Error('size');
}

// AWMH v1 stores little-endian Hammer coordinates (X,Y,Z-up), followed by indexed triples.
export function readCollision(buffer: ArrayBuffer) {
  checkMeshSize(buffer.byteLength);
  const header = new DataView(buffer);
  if (header.getUint32(0, false) !== 0x41574d48 || header.getUint32(4, true) !== 1)
    throw new Error('format');
  const vertices = header.getUint32(8, true);
  const triangles = header.getUint32(12, true);
  if (vertices < 3 || triangles < 1 || 16 + (vertices + triangles) * 12 !== buffer.byteLength)
    throw new Error('length');
  const positions = new Float32Array(buffer, 16, 3 * vertices);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error('coordinate');
    positions[i + 1] = z;
    positions[i + 2] = -y;
  }
  const indices = new Uint32Array(buffer, 16 + 12 * vertices, triangles * 3);
  for (const index of indices) if (index >= vertices) throw new Error('index');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return {geometry, triangles};
}

// The source mesh contains world physics only. Face normals from derivatives preserve hard
// edges and show ramps, roofs and steps without manufacturing surface details or lighting data.
export function collisionSurface(geometry: THREE.BufferGeometry) {
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {cutHeight: {value: 1e10}, surfaceStyle:{value:0}, showGrid:{value:1}},
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorld;
      uniform float cutHeight;
      uniform float surfaceStyle;
      uniform float showGrid;
      // Anti-aliased section grid in physical map units, fades before it can alias at distance.
      float gridLine(vec2 plane, float spacing) {
        vec2 cells = plane / spacing;
        vec2 fw = max(fwidth(cells), vec2(0.0001));
        vec2 distanceToLine = abs(fract(cells + 0.5) - 0.5) / fw;
        return (1.0 - smoothstep(0.15, 1.05, min(distanceToLine.x, distanceToLine.y)))
          * (1.0 - smoothstep(0.15, 0.48, max(fw.x, fw.y)));
      }
      void main() {
        if (vWorld.y > cutHeight) discard;
        vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        vec3 n = abs(normal);
        vec3 warmSide = vec3(0.59, 0.48, 0.37);
        vec3 coolSide = vec3(0.36, 0.47, 0.56);
        vec3 wall = mix(coolSide, warmSide, 0.5 + 0.5 * dot(normal.xz, normalize(vec2(-0.78, 0.63))));
        float sun = dot(normal, normalize(vec3(-0.85, 1.0, 0.46))) * 0.5 + 0.5;
        vec3 color = mix(wall, vec3(0.75, 0.67, 0.52), smoothstep(0.52, 0.93, normal.y));
        color = mix(color, vec3(0.34, 0.40, 0.46), smoothstep(0.3, 0.96, -normal.y));
        color *= mix(0.62, 1.12, sun);
        vec2 plane = n.y >= max(n.x, n.z) ? vWorld.xz : n.x >= n.z ? vWorld.zy : vWorld.xy;
        float minor = gridLine(plane, 64.0);
        float major = gridLine(plane, 256.0);
        color *= 1.0 - showGrid * (0.075 * minor + 0.075 * major);
        float cameraDistance = distance(cameraPosition, vWorld);
        // Aerial perspective distinguishes near cover from buildings across the site.
        color = mix(color, vec3(0.51, 0.58, 0.61), 0.48 * smoothstep(240.0, 3800.0, cameraDistance));
        if (surfaceStyle > 0.5) {
          vec3 ink = surfaceStyle > 1.5 ? vec3(0.10,0.22,0.29) : vec3(0.26,0.29,0.30);
          vec3 paper = surfaceStyle > 1.5 ? vec3(0.42,0.63,0.66) : vec3(0.76,0.76,0.68);
          float light = clamp(0.18 + sun * 0.48 + 0.24 * normal.y, 0.0, 1.0);
          color = mix(ink, paper, light);
          vec3 line = surfaceStyle > 1.5 ? vec3(0.56,0.83,0.86) : ink;
          color = mix(color, line, showGrid * (0.16 * minor + 0.22 * major));
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geometry, material);
}
