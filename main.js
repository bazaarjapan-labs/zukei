import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const canvas = document.querySelector("#scene");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const frustumSize = 5.6;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
const fixedCameraPosition = new THREE.Vector3(0, 0, 10);
const fixedCameraTarget = new THREE.Vector3(0, 0, 0);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.copy(fixedCameraTarget);
controls.enableRotate = false;
controls.enablePan = false;
controls.enableZoom = true;
controls.minZoom = 0.25;
controls.maxZoom = 1.7;

function resetCameraView() {
  camera.position.copy(fixedCameraPosition);
  camera.up.set(0, 1, 0);
  camera.zoom = 1.08;
  camera.lookAt(fixedCameraTarget);
  controls.target.copy(fixedCameraTarget);
  controls.update();
  camera.updateProjectionMatrix();
}

resetCameraView();

scene.add(new THREE.HemisphereLight(0xf7ffff, 0x8fa2a6, 2.2));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.7);
keyLight.position.set(4, 5, 6);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x8be9f0, 1.2);
rimLight.position.set(-4, 2, -2);
scene.add(rimLight);

const root = new THREE.Group();
scene.add(root);

let axisGroup;
let crystalGroup;
let lastObjData = { vertices: [], faces: [] };
const maxLayers = 5;

const state = {
  model: "cornerCut",
  sides: 4,
  height: 2.2,
  width: 1.05,
  depth: 1.05,
  cornerCut: 0.28,
  stackCount: 1,
  stackGap: 0,
  rotateX: -12,
  rotateY: -26,
  cameraZoom: 1.08,
  perspective: 0.12,
  opacity: 0.86,
  showAxes: false,
};

const defaults = { ...state };
let selectedLayer = 1;
let layerSettings = Array.from({ length: maxLayers }, createDefaultLayerSetting);

const presets = {
  cubic: {
    model: "cornerCut",
    sides: 4,
    height: 1.8,
    width: 1.25,
    depth: 1.25,
    cornerCut: 0.28,
    stackCount: 1,
    stackGap: 0,
  },
  tetragonal: {
    model: "cornerCut",
    sides: 4,
    height: 3.1,
    width: 1.05,
    depth: 1.05,
    cornerCut: 0.24,
    stackCount: 1,
    stackGap: 0,
  },
  hexagonal: {
    model: "cornerCut",
    sides: 6,
    height: 2.45,
    width: 1.15,
    depth: 1.15,
    cornerCut: 0.24,
    stackCount: 1,
    stackGap: 0,
  },
  orthorhombic: {
    model: "cornerCut",
    sides: 4,
    height: 2.55,
    width: 1.42,
    depth: 0.82,
    cornerCut: 0.22,
    stackCount: 1,
    stackGap: 0,
  },
  mixedFaces: {
    model: "mixedFaces",
    sides: 7,
    height: 2.7,
    width: 0.95,
    depth: 1.15,
    cornerCut: 0.18,
    stackCount: 1,
    stackGap: 0,
  },
  cornerCut: {
    model: "cornerCut",
    sides: 4,
    height: 2.2,
    width: 1.05,
    depth: 1.05,
    cornerCut: 0.28,
    stackCount: 1,
    stackGap: 0,
    opacity: 0.86,
    cameraZoom: 1.08,
    showAxes: false,
  },
};

const inputs = new Map();
for (const key of Object.keys(state)) {
  const input = document.querySelector(`#${key}`);
  if (input) inputs.set(key, input);
}

const modeLabel = document.querySelector("#modeLabel");
const dragHint = document.querySelector("#dragHint");
const faceSummary = document.querySelector("#faceSummary");
const modeButtons = [...document.querySelectorAll(".mode-button")];
const presetButtons = [...document.querySelectorAll("[data-preset]")];
const layerControls = {
  selectedLayer: document.querySelector("#selectedLayer"),
  layerWidthScale: document.querySelector("#layerWidthScale"),
  layerDepthScale: document.querySelector("#layerDepthScale"),
  layerHeightScale: document.querySelector("#layerHeightScale"),
  layerCornerCut: document.querySelector("#layerCornerCut"),
};
const resetLayerButton = document.querySelector("#resetLayerButton");

let mode = "orbit";
let sculptDrag = null;
let rotateDrag = null;
let lastObjText = "";

function createDefaultLayerSetting() {
  return {
    widthScale: 1,
    depthScale: 1,
    heightScale: 1,
    cornerCut: null,
  };
}

function resetLayerSettings() {
  layerSettings = Array.from({ length: maxLayers }, createDefaultLayerSetting);
}

function activeLayerIndex() {
  return THREE.MathUtils.clamp(Math.round(selectedLayer) - 1, 0, state.stackCount - 1);
}

function layerSetting(index) {
  return layerSettings[index] || createDefaultLayerSetting();
}

function effectiveLayerSetting(index) {
  const setting = layerSetting(index);
  return {
    widthScale: setting.widthScale,
    depthScale: setting.depthScale,
    heightScale: setting.heightScale,
    cornerCut: setting.cornerCut ?? state.cornerCut,
  };
}

function withLayerValues(layer, callback) {
  const previous = {
    width: state.width,
    depth: state.depth,
    height: state.height,
    cornerCut: state.cornerCut,
  };
  state.width = previous.width * layer.widthScale;
  state.depth = previous.depth * layer.depthScale;
  state.height = previous.height * layer.heightScale;
  state.cornerCut = layer.cornerCut;
  const result = callback();
  Object.assign(state, previous);
  return result;
}

function transformPoint(point) {
  return point.clone();
}

function projectPoint(point, modelOffsetY = 0) {
  const rotated = point.clone();
  rotated.y += modelOffsetY;
  rotated.applyEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(-state.rotateX),
      THREE.MathUtils.degToRad(-state.rotateY),
      0,
      "XYZ",
    ),
  );

  const scale = cameraPerspectiveScale(rotated.z);

  return new THREE.Vector3(
    rotated.x * scale,
    rotated.y * scale,
    rotated.z,
  );
}

function cameraPerspectiveScale(z) {
  const curve = state.perspective * 1.05;
  const denominator = Math.max(1 - z * curve, 0.35);
  return THREE.MathUtils.clamp(1 / denominator, 0.58, 1.7);
}

function polygonRing(y, scale, ringOffset = 0) {
  const points = [];
  const start = state.sides === 4 ? Math.PI / 4 : Math.PI / 2;
  for (let i = 0; i < state.sides; i += 1) {
    const angle = start + (i / state.sides) * Math.PI * 2 + ringOffset;
    const raw = new THREE.Vector3(
      Math.cos(angle) * state.width * scale,
      y,
      Math.sin(angle) * state.depth * scale,
    );
    points.push(transformPoint(raw));
  }
  return points;
}

function connectRings(aRing, bRing, aIds, bIds, addTriangle) {
  for (let i = 0; i < state.sides; i += 1) {
    const j = (i + 1) % state.sides;
    addTriangle(aRing[i], aRing[j], bRing[j], aIds[i], aIds[j], bIds[j]);
    addTriangle(aRing[i], bRing[j], bRing[i], aIds[i], bIds[j], bIds[i]);
  }
}

function buildGeometry(modelOffsetY = 0) {
  if (state.model === "cornerCut") {
    return buildCornerCutGeometry(modelOffsetY);
  }
  if (state.model === "mixedFaces") {
    return buildMixedFaceGeometry(modelOffsetY);
  }
  return buildParametricGeometry(modelOffsetY);
}

function buildParametricGeometry(modelOffsetY = 0) {
  const positions = [];
  const colors = [];
  const objVertices = [];
  const objFaces = [];
  const topScale = 1;
  const bottomScale = 1;
  const half = state.height / 2;
  const topRing = polygonRing(half, topScale);
  const bottomRing = polygonRing(-half, bottomScale);
  const palette = {
    base: new THREE.Color("#7f9ccc"),
    light: new THREE.Color("#c5d2e8"),
    dark: new THREE.Color("#3f72b6"),
  };
  const lightDirection = new THREE.Vector3(0.45, 0.72, 0.54).normalize();

  function addVertex(v) {
    objVertices.push(v);
    return objVertices.length;
  }

  const topIds = topRing.map(addVertex);
  const bottomIds = bottomRing.map(addVertex);

  function shade(a, b, c) {
    const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3()).normalize();
    const amount = THREE.MathUtils.clamp(normal.dot(lightDirection) * 0.58 + 0.48, 0, 1);
    return palette.dark.clone().lerp(palette.base, 0.32).lerp(palette.light, amount * 0.82);
  }

  function pushTriangle(a, b, c) {
    const pa = projectPoint(a, modelOffsetY);
    const pb = projectPoint(b, modelOffsetY);
    const pc = projectPoint(c, modelOffsetY);
    const color = shade(pa, pb, pc);
    positions.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, pc.x, pc.y, pc.z);
    for (let i = 0; i < 3; i += 1) colors.push(color.r, color.g, color.b);
  }

  function addTriangle(a, b, c, ia, ib, ic) {
    pushTriangle(a, b, c);
    objFaces.push([ia, ib, ic]);
  }

  connectRings(bottomRing, topRing, bottomIds, topIds, addTriangle);

  const topCenter = transformPoint(new THREE.Vector3(0, half, 0));
  const bottomCenter = transformPoint(new THREE.Vector3(0, -half, 0));
  const topCenterId = addVertex(topCenter);
  const bottomCenterId = addVertex(bottomCenter);
  for (let i = 0; i < state.sides; i += 1) {
    const j = (i + 1) % state.sides;
    addTriangle(topRing[i], topRing[j], topCenter, topIds[i], topIds[j], topCenterId);
    addTriangle(bottomRing[j], bottomRing[i], bottomCenter, bottomIds[j], bottomIds[i], bottomCenterId);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  lastObjText = makeObj(objVertices, objFaces);
  setFaceCounts(objFaces);
  return {
    geometry,
    edgeGeometry: new THREE.EdgesGeometry(geometry, 18),
    modelBounds: boundsFromPoints([...topRing, ...bottomRing, topCenter, bottomCenter]),
  };
}

function buildMixedFaceGeometry(modelOffsetY = 0) {
  const rawFaces = clipMixedFaceCrystal();
  const polygons = rawFaces.map((face) => face.map((point) => transformPoint(point)));
  return buildPolygonGeometry(polygons, modelOffsetY);
}

function buildCornerCutGeometry(modelOffsetY = 0) {
  const { faces, vertices } = basePrism();
  let clippedFaces = faces;
  const cutAmount = state.cornerCut;
  if (cutAmount > 0.001) {
    for (const vertex of vertices) {
      const normal = vertex.clone().normalize();
      const distance = normal.dot(vertex) * (1 - cutAmount);
      clippedFaces = clipPolygonsByPlane(clippedFaces, normal, distance);
    }
  }
  return buildPolygonGeometry(clippedFaces.filter((face) => polygonArea(face) > 0.0001), modelOffsetY);
}

function basePrism() {
  const sides = state.sides;
  const half = state.height / 2;
  const topScale = 1;
  const bottomScale = 1;
  const top = [];
  const bottom = [];

  if (sides === 4) {
    const topX = state.width * topScale;
    const topZ = state.depth * topScale;
    const bottomX = state.width * bottomScale;
    const bottomZ = state.depth * bottomScale;
    top.push(
      new THREE.Vector3(-topX, half, -topZ),
      new THREE.Vector3(topX, half, -topZ),
      new THREE.Vector3(topX, half, topZ),
      new THREE.Vector3(-topX, half, topZ),
    );
    bottom.push(
      new THREE.Vector3(-bottomX, -half, -bottomZ),
      new THREE.Vector3(bottomX, -half, -bottomZ),
      new THREE.Vector3(bottomX, -half, bottomZ),
      new THREE.Vector3(-bottomX, -half, bottomZ),
    );
  } else {
    for (let i = 0; i < sides; i += 1) {
      const angle = Math.PI / 2 + (i / sides) * Math.PI * 2;
      top.push(new THREE.Vector3(Math.cos(angle) * state.width * topScale, half, Math.sin(angle) * state.depth * topScale));
      bottom.push(
        new THREE.Vector3(
          Math.cos(angle) * state.width * bottomScale,
          -half,
          Math.sin(angle) * state.depth * bottomScale,
        ),
      );
    }
  }

  const faces = [top, [...bottom].reverse()];
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    faces.push([bottom[i], bottom[j], top[j], top[i]]);
  }
  return { faces, vertices: [...top, ...bottom] };
}

function clipMixedFaceCrystal() {
  let faces = mixedPrism();
  const sides = state.sides;
  const mixedFaceDetail = 0.7;
  const cutDepth = state.height * 0.43;
  const topIndices = uniqueIndices([0, Math.floor(sides / 3), Math.floor((sides * 2) / 3)]);
  const bottomIndices = topIndices.map((index) => (index + 1) % sides);
  const topCuts = topIndices.map((index) => {
    const angle = Math.PI / 2 + (index / sides) * Math.PI * 2;
    return new THREE.Vector3(
      Math.cos(angle) * THREE.MathUtils.lerp(0.45, 0.85, mixedFaceDetail),
      1,
      Math.sin(angle) * THREE.MathUtils.lerp(0.45, 0.85, mixedFaceDetail),
    ).normalize();
  });
  const bottomCuts = bottomIndices.map((index) => {
    const angle = Math.PI / 2 + (index / sides) * Math.PI * 2;
    return new THREE.Vector3(
      Math.cos(angle) * THREE.MathUtils.lerp(0.35, 0.7, mixedFaceDetail),
      -1,
      Math.sin(angle) * THREE.MathUtils.lerp(0.35, 0.7, mixedFaceDetail),
    ).normalize();
  });

  for (const normal of topCuts) faces = clipPolygonsByPlane(faces, normal, cutDepth);
  for (const normal of bottomCuts) faces = clipPolygonsByPlane(faces, normal, cutDepth);
  faces = clipPolygonsByPlane(faces, new THREE.Vector3(0.9, 0.05, 0.3).normalize(), 1.0);
  if (state.cornerCut > 0.001) {
    const { vertices } = basePrism();
    for (const vertex of vertices) {
      const normal = vertex.clone().normalize();
      const distance = normal.dot(vertex) * (1 - state.cornerCut);
      faces = clipPolygonsByPlane(faces, normal, distance);
    }
  }
  return faces.filter((face) => polygonArea(face) > 0.0001);
}

function uniqueIndices(indices) {
  return [...new Set(indices)];
}

function mixedPrism() {
  const mixedFaceDetail = 0.7;
  const sides = state.sides;
  const half = state.height / 2;
  const topScale = 1;
  const bottomScale = 1;
  const top = [];
  const bottom = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = Math.PI / 2 + (i / sides) * Math.PI * 2;
    const ridge = 1 + Math.cos((i / sides) * Math.PI * 4) * mixedFaceDetail * 0.04;
    top.push(new THREE.Vector3(Math.cos(angle) * state.width * topScale * ridge, half, Math.sin(angle) * state.depth * topScale * ridge));
    bottom.push(
      new THREE.Vector3(
        Math.cos(angle) * state.width * bottomScale * ridge,
        -half,
        Math.sin(angle) * state.depth * bottomScale * ridge,
      ),
    );
  }

  const faces = [top, [...bottom].reverse()];
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    faces.push([bottom[i], bottom[j], top[j], top[i]]);
  }
  return faces;
}

function clipPolygonsByPlane(faces, normal, distance) {
  const clippedFaces = [];
  let capPoints = [];

  for (const face of faces) {
    const clipped = [];
    for (let i = 0; i < face.length; i += 1) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const da = normal.dot(a) - distance;
      const db = normal.dot(b) - distance;
      const aInside = da <= 0.000001;
      const bInside = db <= 0.000001;

      if (aInside && Math.abs(da) < 0.0001) capPoints.push(a);

      if (aInside && bInside) {
        clipped.push(b);
      } else if (aInside !== bInside) {
        const t = da / (da - db);
        const point = a.clone().lerp(b, t);
        clipped.push(point);
        capPoints.push(point);
        if (!aInside && bInside) clipped.push(b);
      }
    }

    const facePoints = uniquePoints(clipped);
    if (facePoints.length >= 3) clippedFaces.push(facePoints);
  }

  capPoints = uniquePoints(capPoints);
  if (capPoints.length >= 3) clippedFaces.push(sortPointsOnPlane(capPoints, normal));
  return clippedFaces;
}

function uniquePoints(points) {
  const result = [];
  for (const point of points) {
    if (!result.some((item) => item.distanceTo(point) < 0.00001)) result.push(point);
  }
  return result;
}

function sortPointsOnPlane(points, normal) {
  const center = points.reduce((sum, point) => sum.add(point), new THREE.Vector3()).divideScalar(points.length);
  const reference = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = reference.clone().sub(normal.clone().multiplyScalar(reference.dot(normal))).normalize();
  const v = new THREE.Vector3().crossVectors(normal, u).normalize();
  return [...points].sort((a, b) => {
    const da = a.clone().sub(center);
    const db = b.clone().sub(center);
    return Math.atan2(da.dot(v), da.dot(u)) - Math.atan2(db.dot(v), db.dot(u));
  });
}

function polygonArea(face) {
  const origin = face[0];
  let area = 0;
  for (let i = 1; i < face.length - 1; i += 1) {
    area += new THREE.Triangle(origin, face[i], face[i + 1]).getArea();
  }
  return area;
}

function boundsFromPoints(points) {
  const bounds = new THREE.Box3();
  bounds.setFromPoints(points);
  return bounds;
}

function buildPolygonGeometry(polygons, modelOffsetY = 0) {
  const displayPolygons = polygons.map((polygon) => polygon.map((vertex) => projectPoint(vertex, modelOffsetY)));
  const positions = [];
  const colors = [];
  const edgePositions = [];
  const objVertices = [];
  const objFaces = [];
  const vertexIds = new Map();
  const palette = {
    base: new THREE.Color("#7f9ccc"),
    light: new THREE.Color("#c5d2e8"),
    dark: new THREE.Color("#3f72b6"),
  };
  const lightDirection = new THREE.Vector3(0.45, 0.72, 0.54).normalize();

  function vertexKey(vertex) {
    return `${vertex.x.toFixed(5)},${vertex.y.toFixed(5)},${vertex.z.toFixed(5)}`;
  }

  function getVertexId(vertex) {
    const key = vertexKey(vertex);
    if (!vertexIds.has(key)) {
      objVertices.push(vertex);
      vertexIds.set(key, objVertices.length);
    }
    return vertexIds.get(key);
  }

  function faceColor(face) {
    const normal = new THREE.Triangle(face[0], face[1], face[2]).getNormal(new THREE.Vector3()).normalize();
    const amount = THREE.MathUtils.clamp(Math.abs(normal.dot(lightDirection)) * 0.62 + 0.32, 0, 1);
    return palette.dark.clone().lerp(palette.base, 0.3).lerp(palette.light, amount * 0.82);
  }

  displayPolygons.forEach((polygon, index) => {
    const ids = polygons[index].map(getVertexId);
    objFaces.push(ids);
    const color = faceColor(polygon);
    for (let i = 1; i < polygon.length - 1; i += 1) {
      const triangle = [polygon[0], polygon[i], polygon[i + 1]];
      for (const vertex of triangle) {
        positions.push(vertex.x, vertex.y, vertex.z);
        colors.push(color.r, color.g, color.b);
      }
    }
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      edgePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(edgePositions, 3));
  lastObjText = makeObj(objVertices, objFaces);
  setFaceCounts(objFaces);
  return {
    geometry,
    edgeGeometry,
    modelBounds: boundsFromPoints(polygons.flat()),
  };
}

function setFaceCounts(faces) {
  window.__faceCounts = faces.reduce((counts, face) => {
    counts[face.length] = (counts[face.length] || 0) + 1;
    return counts;
  }, {});
}

function updateFaceSummary() {
  const counts = window.__faceCounts || {};
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const parts = Object.entries(counts)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([corners, count]) => `${corners}角形 ${count}`);
  faceSummary.textContent = `${total}面 / ${parts.join(" / ")}`;
}

function makeObj(vertices, faces) {
  lastObjData = {
    vertices: vertices.map((vertex) => vertex.clone()),
    faces: faces.map((face) => [...face]),
  };
  const lines = ["# Crystal Shape Lab export"];
  for (const vertex of vertices) {
    lines.push(`v ${vertex.x.toFixed(5)} ${vertex.y.toFixed(5)} ${vertex.z.toFixed(5)}`);
  }
  for (const face of faces) {
    lines.push(`f ${face.join(" ")}`);
  }
  return `${lines.join("\n")}\n`;
}

function makeStackedObj(offsets) {
  if (!lastObjData.vertices.length) return lastObjText;
  const lines = ["# Crystal Shape Lab stacked export"];
  const vertexCount = lastObjData.vertices.length;

  offsets.forEach((offset) => {
    for (const vertex of lastObjData.vertices) {
      lines.push(`v ${vertex.x.toFixed(5)} ${(vertex.y + offset).toFixed(5)} ${vertex.z.toFixed(5)}`);
    }
  });

  offsets.forEach((_, stackIndex) => {
    const base = stackIndex * vertexCount;
    for (const face of lastObjData.faces) {
      lines.push(`f ${face.map((id) => id + base).join(" ")}`);
    }
  });

  return `${lines.join("\n")}\n`;
}

function makeLayeredObj(layers) {
  const lines = ["# Crystal Shape Lab layered export"];
  let vertexBase = 0;

  layers.forEach(({ objData, offset }) => {
    for (const vertex of objData.vertices) {
      lines.push(`v ${vertex.x.toFixed(5)} ${(vertex.y + offset).toFixed(5)} ${vertex.z.toFixed(5)}`);
    }
  });

  layers.forEach(({ objData }) => {
    for (const face of objData.faces) {
      lines.push(`f ${face.map((id) => id + vertexBase).join(" ")}`);
    }
    vertexBase += objData.vertices.length;
  });

  return `${lines.join("\n")}\n`;
}

function setAggregatedFaceCounts(layers) {
  window.__faceCounts = layers.reduce((counts, { objData }) => {
    objData.faces.forEach((face) => {
      counts[face.length] = (counts[face.length] || 0) + 1;
    });
    return counts;
  }, {});
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((material) => material.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
}

function createAxes() {
  const group = new THREE.Group();
  const material = new THREE.LineBasicMaterial({
    color: 0xd85b68,
    transparent: true,
    opacity: 0.78,
  });
  const vectors = [
    [new THREE.Vector3(-1.7, 0, 0), new THREE.Vector3(1.7, 0, 0)],
    [new THREE.Vector3(0, -2.3, 0), new THREE.Vector3(0, 2.3, 0)],
    [new THREE.Vector3(0, 0, -1.7), new THREE.Vector3(0, 0, 1.7)],
  ];
  vectors.forEach(([a, b]) => {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      transformPoint(a),
      transformPoint(b),
    ]);
    const line = new THREE.Line(geometry, material);
    group.add(line);
  });
  return group;
}

function stackLayerOffsets(layers) {
  const offsets = [];
  let nextBottomY = 0;

  layers.forEach((layer, index) => {
    const bounds = layer.modelBounds;
    const offset = index === 0 ? -bounds.min.y : nextBottomY - bounds.min.y;
    offsets.push(offset);
    nextBottomY = bounds.max.y + offset + state.stackGap;
  });

  return offsets;
}

function updateCrystal() {
  if (crystalGroup) {
    root.remove(crystalGroup);
    disposeObject(crystalGroup);
    crystalGroup = null;
  }
  if (axisGroup) {
    root.remove(axisGroup);
    axisGroup.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
    });
  }

  const stackCount = state.stackCount;
  const activeLayers = Array.from({ length: stackCount }, (_, index) => effectiveLayerSetting(index));
  const measuredLayers = activeLayers.map((layer) =>
    withLayerValues(layer, () => {
      const data = buildGeometry(0);
      const objData = {
        vertices: lastObjData.vertices.map((vertex) => vertex.clone()),
        faces: lastObjData.faces.map((face) => [...face]),
      };
      return { ...data, objData };
    }),
  );
  const offsets = stackLayerOffsets(measuredLayers);
  const exportLayers = measuredLayers.map((layer, index) => ({
    objData: layer.objData,
    offset: offsets[index],
  }));
  const layerData = activeLayers.map((layer, index) => withLayerValues(layer, () => buildGeometry(offsets[index])));
  const displayBounds = new THREE.Box3();
  layerData.forEach(({ geometry }) => {
    geometry.computeBoundingBox();
    displayBounds.union(geometry.boundingBox);
  });
  measuredLayers.forEach(({ geometry, edgeGeometry }) => {
    geometry.dispose();
    edgeGeometry.dispose();
  });

  const frontMaterial = new THREE.MeshPhongMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: Math.max(state.opacity, 0.92),
    shininess: 5,
    side: THREE.DoubleSide,
    depthWrite: true,
  });

  const hiddenEdgeMaterial = new THREE.LineDashedMaterial({
    color: 0x1f2730,
    transparent: true,
    opacity: 0.62,
    dashSize: 0.1,
    gapSize: 0.065,
    depthTest: false,
    depthWrite: false,
  });
  const edgeMaterial = new THREE.LineBasicMaterial({
    color: 0x101820,
    transparent: true,
    opacity: 0.94,
    depthTest: true,
    depthWrite: false,
  });

  crystalGroup = new THREE.Group();
  crystalGroup.position.y = -frustumSize * 0.36 - displayBounds.min.y;

  layerData.forEach(({ geometry, edgeGeometry }) => {
    const layer = new THREE.Group();

    const front = new THREE.Mesh(geometry, frontMaterial.clone());
    front.renderOrder = 2;

    const hiddenEdges = new THREE.LineSegments(edgeGeometry, hiddenEdgeMaterial.clone());
    hiddenEdges.computeLineDistances();
    hiddenEdges.renderOrder = 3;

    const edges = new THREE.LineSegments(edgeGeometry.clone(), edgeMaterial.clone());
    edges.renderOrder = 4;

    layer.add(front);
    layer.add(hiddenEdges);
    layer.add(edges);
    crystalGroup.add(layer);
  });

  lastObjText = makeLayeredObj(exportLayers);
  setAggregatedFaceCounts(exportLayers);

  root.add(crystalGroup);

  axisGroup = createAxes();
  axisGroup.visible = state.showAxes;
  root.add(axisGroup);
  updateFaceSummary();
}

function syncControls() {
  for (const [key, input] of inputs) {
    if (input.type === "checkbox") {
      input.checked = Boolean(state[key]);
    } else {
      input.value = state[key];
    }
    const output = document.querySelector(`#${key}Value`);
    if (output) {
      output.value = key === "sides" || key === "stackCount" ? `${state[key]}` : Number(state[key]).toFixed(2);
    }
  }
  syncLayerControls();
}

function syncCameraZoomControl() {
  const input = inputs.get("cameraZoom");
  if (input) input.value = state.cameraZoom;
  const output = document.querySelector("#cameraZoomValue");
  if (output) output.value = state.cameraZoom.toFixed(2);
}

function syncLayerControls() {
  selectedLayer = THREE.MathUtils.clamp(Math.round(selectedLayer), 1, state.stackCount);
  const index = activeLayerIndex();
  const setting = layerSetting(index);
  const effective = effectiveLayerSetting(index);

  layerControls.selectedLayer.max = state.stackCount;
  layerControls.selectedLayer.value = selectedLayer;
  document.querySelector("#selectedLayerValue").value = `${selectedLayer}`;

  layerControls.layerWidthScale.value = setting.widthScale;
  document.querySelector("#layerWidthScaleValue").value = setting.widthScale.toFixed(2);
  layerControls.layerDepthScale.value = setting.depthScale;
  document.querySelector("#layerDepthScaleValue").value = setting.depthScale.toFixed(2);
  layerControls.layerHeightScale.value = setting.heightScale;
  document.querySelector("#layerHeightScaleValue").value = setting.heightScale.toFixed(2);
  layerControls.layerCornerCut.value = effective.cornerCut;
  document.querySelector("#layerCornerCutValue").value = effective.cornerCut.toFixed(2);
}

function applyState(next) {
  Object.assign(state, next);
  state.sides = Math.round(THREE.MathUtils.clamp(state.sides, 3, 12));
  state.cornerCut = THREE.MathUtils.clamp(state.cornerCut, 0, 0.48);
  state.stackCount = Math.round(THREE.MathUtils.clamp(state.stackCount, 1, 5));
  state.stackGap = THREE.MathUtils.clamp(state.stackGap, 0, 0.35);
  state.rotateX = THREE.MathUtils.clamp(state.rotateX, -70, 70);
  state.rotateY = THREE.MathUtils.euclideanModulo(state.rotateY + 180, 360) - 180;
  state.cameraZoom = THREE.MathUtils.clamp(state.cameraZoom, controls.minZoom, controls.maxZoom);
  state.perspective = THREE.MathUtils.clamp(state.perspective, 0.03, 0.28);
  state.opacity = THREE.MathUtils.clamp(state.opacity, 0.35, 1);
  camera.zoom = state.cameraZoom;
  camera.updateProjectionMatrix();
  syncControls();
  updateCrystal();
}

function setMode(nextMode) {
  mode = nextMode;
  controls.enabled = mode === "orbit";
  modeLabel.textContent = mode === "orbit" ? "回転" : "削る";
  dragHint.textContent = mode === "orbit" ? "ドラッグで回転" : "縦ドラッグで角削り";
  modeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mode === mode);
  });
}

function markPreset(name) {
  presetButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.preset === name);
  });
}

for (const [key, input] of inputs) {
  input.addEventListener("input", () => {
    const value = input.type === "checkbox" ? input.checked : Number(input.value);
    applyState({ [key]: value });
    markPreset("");
  });
}

controls.addEventListener("change", () => {
  const nextZoom = THREE.MathUtils.clamp(camera.zoom, controls.minZoom, controls.maxZoom);
  if (Math.abs(nextZoom - state.cameraZoom) < 0.001) return;
  state.cameraZoom = nextZoom;
  syncCameraZoomControl();
});

layerControls.selectedLayer.addEventListener("input", () => {
  selectedLayer = Number(layerControls.selectedLayer.value);
  syncLayerControls();
});

[
  ["layerWidthScale", "widthScale"],
  ["layerDepthScale", "depthScale"],
  ["layerHeightScale", "heightScale"],
].forEach(([inputKey, settingKey]) => {
  layerControls[inputKey].addEventListener("input", () => {
    const setting = layerSetting(activeLayerIndex());
    setting[settingKey] = Number(layerControls[inputKey].value);
    syncLayerControls();
    updateCrystal();
    markPreset("");
  });
});

layerControls.layerCornerCut.addEventListener("input", () => {
  const setting = layerSetting(activeLayerIndex());
  setting.cornerCut = Number(layerControls.layerCornerCut.value);
  syncLayerControls();
  updateCrystal();
  markPreset("");
});

resetLayerButton.addEventListener("click", () => {
  layerSettings[activeLayerIndex()] = createDefaultLayerSetting();
  syncLayerControls();
  updateCrystal();
  markPreset("");
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});

presetButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const name = button.dataset.preset;
    applyState({
      ...presets[name],
      stackCount: state.stackCount,
      stackGap: state.stackGap,
      rotateX: state.rotateX,
      rotateY: state.rotateY,
    });
    markPreset(name);
  });
});

document.querySelector("#resetButton").addEventListener("click", () => {
  resetLayerSettings();
  selectedLayer = 1;
  applyState(defaults);
  markPreset("");
});

document.querySelector("#exportButton").addEventListener("click", () => {
  const blob = new Blob([lastObjText], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "crystal-shape.obj";
  link.click();
  URL.revokeObjectURL(url);
});

canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  if (mode === "orbit") {
    rotateDrag = {
      x: event.clientX,
      y: event.clientY,
      rotateX: state.rotateX,
      rotateY: state.rotateY,
    };
    return;
  }
  if (mode !== "sculpt") return;
  sculptDrag = {
    x: event.clientX,
    y: event.clientY,
    cornerCut: state.cornerCut,
  };
});

canvas.addEventListener("pointermove", (event) => {
  if (rotateDrag && mode === "orbit") {
    const dx = event.clientX - rotateDrag.x;
    const dy = event.clientY - rotateDrag.y;
    applyState({
      rotateY: rotateDrag.rotateY + dx * 0.35,
      rotateX: rotateDrag.rotateX - dy * 0.35,
    });
    markPreset("");
    return;
  }
  if (!sculptDrag || mode !== "sculpt") return;
  const dx = event.clientX - sculptDrag.x;
  const dy = event.clientY - sculptDrag.y;
  applyState({
    cornerCut: sculptDrag.cornerCut - dy * 0.003 + Math.abs(dx) * 0.0006,
  });
  markPreset("");
});

canvas.addEventListener("pointerup", () => {
  sculptDrag = null;
  rotateDrag = null;
});

canvas.addEventListener("pointercancel", () => {
  sculptDrag = null;
  rotateDrag = null;
});

function resize() {
  const { clientWidth, clientHeight } = canvas;
  if (canvas.width !== clientWidth || canvas.height !== clientHeight) {
    renderer.setSize(clientWidth, clientHeight, false);
    const aspect = clientWidth / Math.max(clientHeight, 1);
    camera.left = (-frustumSize * aspect) / 2;
    camera.right = (frustumSize * aspect) / 2;
    camera.top = frustumSize / 2;
    camera.bottom = -frustumSize / 2;
    camera.updateProjectionMatrix();
  }
}

function animate() {
  resize();
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

applyState(presets.cornerCut);
markPreset("cornerCut");
animate();
