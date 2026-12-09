import { Component, useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  ErrorInfo,
  MutableRefObject,
  ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { Device, DeviceType, Plan, Room } from "../domain/types";
import { resolveLinkPath } from "../domain/routes";
import PolygonRoom from "./PolygonRoom";
import ArchitectureMeshes from "./ArchitectureMeshes";
import { floorElevation, floorHeight } from "../domain/architecture";
import { roomAnchor } from "../domain/geometry";
import { radioFor } from "../domain/radios";
import { DEFAULT_RF_SETTINGS } from "../domain/profiles";

export interface SceneLayers {
  architecture: boolean;
  devices: boolean;
  cables: boolean;
  traffic: boolean;
  labels: boolean;
}
export interface BuildingSceneProps {
  plan: Plan;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  layers: SceneLayers;
  floor: number | null;
  exploded: boolean;
  view: "isometric" | "top";
  resetKey: number;
  captureRef?: MutableRefObject<(() => string) | null>;
  cutaway?: boolean;
}

const COLORS = {
  ink: "#34465e",
  blue: "#3e79f3",
  aqua: "#16a9ba",
  ground: "#edf1f5",
  wood: "#d8c8ae",
};
const ROOM_COLORS: Record<Room["type"], string> = {
  office: "#eaf0f8",
  server: "#dce9fc",
  meeting: "#e7edef",
  reception: "#f2eee7",
  utility: "#e7ebef",
};
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const BOX_MATERIALS = new Map<string, THREE.MeshStandardMaterial>();
function boxMaterial(color: string, roughness: number, opacity: number) {
  const key = `${color}/${roughness}/${opacity}`;
  let material = BOX_MATERIALS.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      roughness,
      transparent: opacity < 1,
      opacity,
    });
    BOX_MATERIALS.set(key, material);
  }
  return material;
}
type BoxPart = [
  position: [number, number, number],
  size: [number, number, number],
  color: string,
];
function assembly(
  parts: BoxPart[],
  extra: { geometry: THREE.BufferGeometry; color: string }[] = [],
) {
  const geometries = [
    ...parts.map(([position, size, color]) => ({
      geometry: UNIT_BOX.clone()
        .scale(...size)
        .translate(...position),
      color,
    })),
    ...extra,
  ].map(({ geometry, color }) => {
    const tint = new THREE.Color(color);
    const values = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < values.length; i += 3) {
      values[i] = tint.r;
      values[i + 1] = tint.g;
      values[i + 2] = tint.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
    return geometry;
  });
  const merged = mergeGeometries(geometries)!;
  geometries.forEach((geometry) => geometry.dispose());
  merged.computeBoundingSphere();
  return merged;
}
const ASSEMBLY_MATERIAL = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.7,
});
// One draw call per workstation, rather than thirteen separate furniture pieces.
const COMPUTER_GEOMETRY = assembly(
  [
    [[0, 0.75, 0], [1.25, 0.09, 0.72], "#fdfefe"],
    ...[-0.48, 0.48].map(
      (x) => [[x, 0.37, 0.03], [0.055, 0.74, 0.52], "#aab8c9"] as BoxPart,
    ),
    [[0, 1.09, -0.14], [0.67, 0.41, 0.055], "#475c77"],
    [[0, 1.09, -0.106], [0.6, 0.34, 0.014], "#a8cdf9"],
    [[0, 0.85, -0.14], [0.055, 0.15, 0.07], "#697d98"],
    [[0, 0.8, -0.14], [0.3, 0.025, 0.15], "#b6c4d3"],
    [[-0.04, 0.81, 0.15], [0.4, 0.022, 0.14], "#b6c4d3"],
    [[0.36, 0.815, 0.15], [0.09, 0.035, 0.13], "#7d8fa7"],
    [[0, 0.45, 0.67], [0.43, 0.08, 0.42], "#6284ad"],
    [[0, 0.71, 0.87], [0.43, 0.49, 0.055], "#6284ad"],
    [[0, 0.045, 0.67], [0.49, 0.04, 0.055], "#8296ad"],
  ],
  [
    {
      geometry: new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8).translate(
        0,
        0.23,
        0.67,
      ),
      color: "#899bad",
    },
  ],
);
function rackGeometry(server: boolean) {
  const parts: BoxPart[] = [
    [[0, 1, 0], [0.78, 2, 0.76], "#344761"],
    [[0, 1.02, 0.395], [0.66, 1.82, 0.035], "#253a54"],
    [[0, 2.015, 0], [0.66, 0.025, 0.6], "#8aa0ba"],
  ];
  for (let i = 0; i < (server ? 7 : 5); i++) {
    const y = 0.3 + i * 0.22;
    parts.push([
      [0, y, 0.426],
      [0.56, 0.14, 0.025],
      i % 2 ? "#7d93ae" : "#627a98",
    ]);
    parts.push([
      [0.18, y, 0.446],
      [0.045, 0.035, 0.02],
      i % 3 ? "#7ce3c9" : "#68a9ff",
    ]);
    for (const x of [-0.2, -0.13, -0.06])
      parts.push([[x, y, 0.446], [0.035, 0.045, 0.02], "#304761"]);
  }
  return assembly(parts);
}
const RACK_GEOMETRY = rackGeometry(false);
const SERVER_GEOMETRY = rackGeometry(true);
const labelStyle = {
  padding: "5px 9px",
  borderRadius: 7,
  background: "rgba(255,255,255,.94)",
  border: "1px solid rgba(145,164,187,.25)",
  color: "#53647d",
  fontFamily: "Inter, Segoe UI, sans-serif",
  fontSize: 10,
  fontWeight: 600,
  whiteSpace: "nowrap",
  boxShadow: "0 2px 8px #20344d0a",
  pointerEvents: "none",
} as const;

// Labels stay in the DOM without creating a React root for every object.
// This avoids React 19 nested-root unmount warnings when isolating floors.
function SceneLabel({
  position,
  text,
  style = {},
  order = 2,
}: {
  position: [number, number, number];
  text: string;
  style?: CSSProperties;
  order?: number;
}) {
  const marker = useRef<THREE.Group>(null);
  const element = useRef<HTMLDivElement | null>(null);
  const point = useMemo(() => new THREE.Vector3(), []);
  const { gl, camera, size } = useThree();
  useEffect(() => {
    const node = document.createElement("div");
    node.dataset.sceneLabel = "true";
    Object.assign(node.style, {
      position: "absolute",
      left: "0",
      top: "0",
      pointerEvents: "none",
      zIndex: String(order),
      willChange: "transform",
    });
    const inner = document.createElement("div");
    inner.textContent = text;
    const css = { ...labelStyle, ...style };
    for (const [key, value] of Object.entries(css)) {
      const converted =
        typeof value === "number" &&
        !["fontWeight", "opacity", "zIndex", "lineHeight"].includes(key)
          ? `${value}px`
          : String(value);
      (inner.style as unknown as Record<string, string>)[key] = converted;
    }
    node.appendChild(inner);
    gl.domElement.parentElement?.appendChild(node);
    element.current = node;
    return () => {
      node.remove();
      element.current = null;
    };
  }, [gl, text, order, style]);
  useFrame(() => {
    if (!marker.current || !element.current) return;
    marker.current.getWorldPosition(point);
    point.project(camera);
    element.current.style.display =
      point.z < -1 || point.z > 1 ? "none" : "block";
    element.current.style.transform = `translate(-50%,-50%) translate3d(${(point.x * 0.5 + 0.5) * size.width}px,${(-point.y * 0.5 + 0.5) * size.height}px,0)`;
  });
  return <group ref={marker} position={position} />;
}

function Box({
  position,
  size,
  color = "#fff",
  roughness = 0.7,
  opacity = 1,
  ...rest
}: {
  position?: [number, number, number];
  size: [number, number, number];
  color?: string;
  roughness?: number;
  opacity?: number;
}) {
  return (
    <mesh
      position={position}
      scale={size}
      geometry={UNIT_BOX}
      material={boxMaterial(color, roughness, opacity)}
      dispose={null}
      castShadow
      receiveShadow
      {...rest}
    />
  );
}

function Cylinder({
  position,
  radius,
  height,
  color,
  radiusTop,
}: {
  position: [number, number, number];
  radius: number;
  height: number;
  color: string;
  radiusTop?: number;
}) {
  return (
    <mesh position={position} castShadow receiveShadow>
      <cylinderGeometry args={[radiusTop ?? radius, radius, height, 10]} />
      <meshStandardMaterial color={color} roughness={0.8} />
    </mesh>
  );
}

function Plant({ x, z, scale = 1 }: { x: number; z: number; scale?: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <Cylinder
        position={[0, 0.18, 0]}
        radius={0.23}
        radiusTop={0.18}
        height={0.36}
        color="#c9d4de"
      />
      <Cylinder
        position={[0, 0.57, 0]}
        radius={0.045}
        height={0.7}
        color="#867563"
      />
      <mesh position={[0, 0.85, 0]} castShadow>
        <icosahedronGeometry args={[0.4, 1]} />
        <meshStandardMaterial color="#8cae99" />
      </mesh>
      <mesh position={[0.15, 0.72, -0.08]} castShadow>
        <icosahedronGeometry args={[0.26, 0]} />
        <meshStandardMaterial color="#a4c0ac" />
      </mesh>
    </group>
  );
}

function Computer() {
  return (
    <mesh
      geometry={COMPUTER_GEOMETRY}
      material={ASSEMBLY_MATERIAL}
      castShadow
      receiveShadow
      dispose={null}
    />
  );
}

function Rack({ server = false }: { server?: boolean }) {
  return (
    <mesh
      geometry={server ? SERVER_GEOMETRY : RACK_GEOMETRY}
      material={ASSEMBLY_MATERIAL}
      castShadow
      receiveShadow
      dispose={null}
    />
  );
}

function Appliance({ type }: { type: DeviceType }) {
  if (type === "computer") return <Computer />;
  if (type === "server" || type === "rack")
    return <Rack server={type === "server"} />;
  if (type === "ap")
    return (
      <>
        <Cylinder
          position={[0, 0.92, 0]}
          radius={0.26}
          height={0.08}
          color="#ffffff"
        />
        <Cylinder
          position={[0, 0.97, 0]}
          radius={0.045}
          height={0.012}
          color={COLORS.blue}
        />
      </>
    );
  if (type === "printer")
    return (
      <>
        <Box position={[0, 0.45, 0]} size={[0.58, 0.8, 0.57]} color="#f9fbfd" />
        <Box
          position={[0, 0.87, -0.07]}
          size={[0.4, 0.06, 0.42]}
          color="#9eafc1"
        />
        <Box
          position={[0, 0.7, 0.3]}
          size={[0.36, 0.08, 0.04]}
          color="#62758f"
        />
      </>
    );
  const color =
    type === "firewall" ? "#6e87a6" : type === "router" ? "#4381eb" : "#7e9bbc";
  return (
    <>
      <Box position={[0, 0.71, 0]} size={[0.95, 0.23, 0.48]} color={color} />
      <Box position={[0, 0.55, 0]} size={[1.15, 0.07, 0.65]} color="#e3e9f0" />
      <Box
        position={[0, 0.27, -0.22]}
        size={[0.7, 0.54, 0.07]}
        color="#b3c1d1"
      />
      {Array.from({ length: type === "switch" ? 8 : 4 }, (_, i) => (
        <Box
          key={i}
          position={[-0.35 + i * 0.095, 0.71, 0.25]}
          size={[0.06, 0.065, 0.015]}
          color="#b9e1f6"
        />
      ))}
      {type === "router" &&
        [-0.34, 0.34].map((x) => (
          <Box
            key={x}
            position={[x, 1.03, -0.15]}
            size={[0.035, 0.48, 0.035]}
            color="#607c9f"
          />
        ))}
    </>
  );
}

function Selection({ type }: { type: DeviceType }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ring.current) ring.current.rotation.z = clock.elapsedTime * 0.15;
  });
  return (
    <>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
        <ringGeometry
          args={[
            type === "computer" ? 0.87 : 0.7,
            type === "computer" ? 0.93 : 0.76,
            48,
          ]}
        />
        <meshBasicMaterial
          color={COLORS.blue}
          transparent
          opacity={0.8}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[type === "computer" ? 0.88 : 0.71, 32]} />
        <meshBasicMaterial
          color={COLORS.blue}
          transparent
          opacity={0.12}
          depthWrite={false}
        />
      </mesh>
    </>
  );
}

function DeviceMesh({
  device,
  selected,
  onSelect,
  showLabel,
  elevation = 0,
}: {
  device: Device;
  selected: boolean;
  onSelect: (id: string) => void;
  showLabel: boolean;
  elevation?: number;
}) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (hovered) document.body.style.cursor = "pointer";
    return () => {
      document.body.style.cursor = "";
    };
  }, [hovered]);
  return (
    <group
      position={[device.x, elevation, device.z]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(device.id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <Appliance type={device.type} />
      {(selected || hovered) && <Selection type={device.type} />}
      {(showLabel || selected || hovered) && (
        <SceneLabel
          position={[
            0,
            device.type === "server" || device.type === "rack" ? 2.35 : 1.5,
            0,
          ]}
          text={device.label}
          order={7}
          style={{
            borderColor: selected ? "#6f9ffa" : "rgba(145,164,187,.25)",
            color: selected ? "#2863cf" : "#53647d",
          }}
        />
      )}
    </group>
  );
}

function RoomInterior({ room }: { room: Room }) {
  if (room.boundary) return null;
  const cx = room.x + room.width / 2;
  const cz = room.z + room.depth / 2;
  if (room.type === "meeting")
    return (
      <group>
        <Box
          position={[cx, 0.76, cz]}
          size={[
            Math.min(room.width * 0.5, 3.5),
            0.11,
            Math.min(room.depth * 0.4, 1.4),
          ]}
          color={COLORS.wood}
        />
        {[-1, 1].map((side) =>
          [-0.8, 0.8].map((offset) => (
            <group key={`${side}-${offset}`}>
              <Box
                position={[cx + offset, 0.45, cz + side * 1]}
                size={[0.43, 0.08, 0.43]}
                color="#92a8bd"
              />
              <Box
                position={[cx + offset, 0.68, cz + side * 1.2]}
                size={[0.43, 0.48, 0.06]}
                color="#92a8bd"
              />
              <Box
                position={[cx + offset, 0.22, cz + side * 1]}
                size={[0.06, 0.42, 0.06]}
                color="#a1b2c6"
              />
            </group>
          )),
        )}
        <Box
          position={[cx, 0.84, cz]}
          size={[0.42, 0.035, 0.3]}
          color="#5b7ea5"
        />
      </group>
    );
  if (room.type === "reception")
    return (
      <>
        <Box
          position={[cx, 0.58, cz]}
          size={[Math.min(room.width * 0.5, 2.8), 1.16, 0.85]}
          color="#edf2f6"
        />
        <Box
          position={[cx, 1.19, cz]}
          size={[Math.min(room.width * 0.5, 2.8) + 0.1, 0.06, 1]}
          color={COLORS.wood}
        />
        <Plant x={room.x + 0.65} z={room.z + 0.65} />
        <Box
          position={[room.x + room.width - 1, 0.36, cz]}
          size={[0.75, 0.5, Math.min(2, room.depth * 0.4)]}
          color="#96afc6"
        />
      </>
    );
  if (room.type === "office")
    return <Plant x={room.x + room.width - 0.6} z={room.z + 0.6} scale={0.8} />;
  if (room.type === "server")
    return (
      <>
        <Box
          position={[room.x + room.width - 0.5, 1.3, room.z + 0.18]}
          size={[0.7, 0.6, 0.25]}
          color="#c2cddb"
        />
        <Box
          position={[room.x + room.width - 0.5, 1.28, room.z + 0.32]}
          size={[0.5, 0.23, 0.02]}
          color="#91a5bd"
        />
      </>
    );
  return null;
}

function FloorArchitecture({
  plan,
  floor,
  labels,
  roomLabels,
  cutaway,
}: {
  plan: Plan;
  floor: number;
  labels: boolean;
  roomLabels: boolean;
  cutaway: boolean;
}) {
  const rooms = plan.design.rooms.filter((r) => r.floor === floor);
  return (
    <>
      <ArchitectureMeshes plan={plan} floor={floor} cutaway={cutaway} />
      {rooms.map((room) => (
        <group key={room.id}>
          <PolygonRoom room={room} color={ROOM_COLORS[room.type]} floorOnly />
          <RoomInterior room={room} />
          {roomLabels && (
            <SceneLabel
              position={[roomAnchor(room)[0], 0.14, roomAnchor(room)[1]]}
              text={room.name}
              order={2}
              style={{
                color: "#7187a2",
                background: "rgba(255,255,255,.7)",
                padding: "3px 7px",
                borderRadius: 4,
                border: "none",
                boxShadow: "none",
              }}
            />
          )}
        </group>
      ))}
      {labels && (
        <SceneLabel
          position={[-0.7, 0.3, plan.brief.depth + 0.35]}
          text={`PLANTA ${floor + 1}`}
          order={3}
          style={{ fontSize: 9, color: "#3864a3" }}
        />
      )}
    </>
  );
}

function Person({
  width,
  depth,
  offset,
}: {
  width: number;
  depth: number;
  offset: number;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = (clock.elapsedTime * 0.022 + offset) % 1;
    ref.current.position.set(2 + t * Math.max(2, width - 4), 0.03, depth + 2.5);
    ref.current.rotation.y = Math.PI / 2;
  });
  return (
    <group ref={ref}>
      <Cylinder
        position={[0, 0.7, 0]}
        radius={0.13}
        height={0.45}
        color={offset ? "#8aa3bd" : "#658bc3"}
      />
      <mesh position={[0, 1.05, 0]} castShadow>
        <sphereGeometry args={[0.12, 8, 8]} />
        <meshStandardMaterial color="#dfc4ad" />
      </mesh>
      {[-0.07, 0.07].map((x) => (
        <Box
          key={x}
          position={[x, 0.27, 0]}
          size={[0.09, 0.48, 0.1]}
          color="#5c6d82"
        />
      ))}
    </group>
  );
}

function Landscape({
  width,
  depth,
  traffic,
}: {
  width: number;
  depth: number;
  traffic: boolean;
}) {
  return (
    <>
      <Box
        position={[width / 2, -0.52, depth / 2]}
        size={[width + 10, 0.3, depth + 10]}
        color="#e3e9ee"
      />
      <Box
        position={[width / 2, -0.35, depth + 2.4]}
        size={[width + 6, 0.055, 2.4]}
        color="#f7f9fb"
      />
      <Box
        position={[width / 2, -0.34, depth + 4.2]}
        size={[width + 10, 0.04, 1.1]}
        color="#d2dce7"
      />
      {[1, Math.max(2, width / 2), width - 1].map((x, i) => (
        <group key={i} position={[0, -0.3, 0]}>
          <Box
            position={[x, 0.08, -2.5]}
            size={[2.3, 0.15, 1.8]}
            color="#d2ddd6"
          />
          <Plant x={x} z={-2.5} scale={2} />
        </group>
      ))}
      {[-2.5, width + 2.5].map((x) => (
        <group key={x} position={[0, -0.3, 0]}>
          <Plant x={x} z={depth * 0.35} scale={2.2} />
          <Plant x={x} z={depth * 0.8} scale={1.7} />
        </group>
      ))}
      {traffic && (
        <>
          <Person width={width} depth={depth} offset={0} />
          <Person width={width} depth={depth} offset={0.55} />
        </>
      )}
    </>
  );
}

function Packet({
  points,
  offset,
  color,
}: {
  points: THREE.Vector3[];
  offset: number;
  color: string;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const { distances, length } = useMemo(() => {
    const distances = [0];
    for (let i = 1; i < points.length; i++)
      distances.push(distances[i - 1] + points[i].distanceTo(points[i - 1]));
    return { distances, length: distances[distances.length - 1] };
  }, [points]);
  useFrame(({ clock }) => {
    const d = (clock.elapsedTime * 2.3 + offset) % Math.max(length, 0.01);
    let i = 1;
    while (i < distances.length - 1 && distances[i] < d) i++;
    const segment = distances[i] - distances[i - 1];
    ref.current?.position.lerpVectors(
      points[i - 1],
      points[i],
      segment > 0 ? (d - distances[i - 1]) / segment : 0,
    );
  });
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.065, 7, 7]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function Cables({
  plan,
  spacing,
  selectedId,
  floor,
  traffic,
}: {
  plan: Plan;
  spacing: number;
  selectedId: string | null;
  floor: number | null;
  traffic: boolean;
}) {
  const devices = useMemo(
    () => new Map(plan.devices.map((d) => [d.id, d])),
    [plan.devices],
  );
  const cables = useMemo(
    () =>
      plan.links.flatMap((link, index) => {
        const from = devices.get(link.from),
          to = devices.get(link.to);
        if (
          !from ||
          !to ||
          (floor !== null && (from.floor !== floor || to.floor !== floor))
        )
          return [];
        return [
          {
            link,
            points: resolveLinkPath(plan, link, spacing).map(
              (point) => new THREE.Vector3(...point),
            ),
            index,
          },
        ];
      }),
    [devices, floor, plan, spacing],
  );
  return (
    <group>
      {cables.map(({ link, points, index }) => {
        const active =
          !selectedId || link.from === selectedId || link.to === selectedId;
        const color = link.medium === "fiber" ? "#3b78ed" : "#37a9b8";
        return (
          <group key={link.id}>
            <Line
              points={points}
              color={color}
              lineWidth={link.medium === "fiber" ? 2.1 : 1.15}
              transparent
              opacity={active ? 0.75 : 0.12}
            />
            {traffic && active && index < 90 && (
              <Packet
                points={points}
                offset={index * 1.63}
                color={link.medium === "fiber" ? "#90bdff" : "#006fa8"}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}

function CameraRig({
  plan,
  floor,
  spacing,
  view,
  resetKey,
}: {
  plan: Plan;
  floor: number | null;
  spacing: number;
  view: "isometric" | "top";
  resetKey: number;
}) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size, invalidate } = useThree();
  const initialized = useRef(false);
  const transition = useRef({
    active: false,
    target: new THREE.Vector3(),
    position: new THREE.Vector3(),
    zoom: 12,
  });
  useEffect(() => {
    const width = plan.brief.width,
      depth = plan.brief.depth;
    const y =
      (floor === null
        ? floorElevation(plan, plan.brief.floors - 1, spacing - 3.6) * 0.45
        : floorElevation(plan, floor, spacing - 3.6)) + 0.6;
    const maxSide = Math.max(
      width,
      depth,
      floor === null
        ? floorElevation(plan, plan.brief.floors, spacing - 3.6)
        : floorHeight(plan, floor),
    );
    const target = new THREE.Vector3(width / 2, y, depth / 2);
    const position = target
      .clone()
      .add(
        view === "top"
          ? new THREE.Vector3(0, maxSide * 2, maxSide * 0.003)
          : new THREE.Vector3(maxSide, maxSide * 0.9, maxSide * 1.1),
      );
    const rotation = new THREE.Matrix4().lookAt(
      position,
      target,
      new THREE.Vector3(0, 1, 0),
    );
    const right = new THREE.Vector3().setFromMatrixColumn(rotation, 0),
      up = new THREE.Vector3().setFromMatrixColumn(rotation, 1);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    const bottom =
      floor === null ? -0.7 : floorElevation(plan, floor, spacing - 3.6) - 0.3;
    const top =
      floorElevation(
        plan,
        floor === null ? plan.brief.floors - 1 : floor,
        spacing - 3.6,
      ) + floorHeight(plan, floor === null ? plan.brief.floors - 1 : floor);
    for (const x of [-4, width + 4])
      for (const z of [-4, depth + 5])
        for (const elevation of [bottom, top]) {
          const point = new THREE.Vector3(x, elevation, z).sub(target);
          const px = point.dot(right),
            py = point.dot(up);
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
    const zoom = Math.max(
      2,
      Math.min(
        size.width / ((maxX - minX) * 1.12),
        size.height / ((maxY - minY) * 1.18),
      ),
    );
    transition.current = {
      active:
        initialized.current &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      target,
      position,
      zoom,
    };
    if (!transition.current.active) {
      camera.position.copy(position);
      camera.lookAt(target);
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
      }
      if (controls.current) {
        controls.current.target.copy(target);
        controls.current.update();
      }
    }
    initialized.current = true;
    invalidate();
  }, [
    plan.brief.width,
    plan.brief.depth,
    plan.brief.floors,
    floor,
    spacing,
    view,
    resetKey,
    camera,
    size.width,
    size.height,
    invalidate,
  ]);
  useFrame((_, delta) => {
    const state = transition.current;
    if (!state.active || !controls.current) return;
    const alpha = 1 - Math.exp(-Math.min(delta, 0.1) * 9);
    camera.position.lerp(state.position, alpha);
    controls.current.target.lerp(state.target, alpha);
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, state.zoom, alpha);
      camera.updateProjectionMatrix();
    }
    controls.current.update();
    if (
      camera.position.distanceToSquared(state.position) < 0.0001 &&
      controls.current.target.distanceToSquared(state.target) < 0.0001
    )
      state.active = false;
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.09}
      minZoom={2}
      maxZoom={100}
      onStart={() => {
        transition.current.active = false;
      }}
      maxPolarAngle={Math.PI / 2.03}
      minPolarAngle={0.001}
      enableRotate={view !== "top"}
      zoomSpeed={0.8}
      panSpeed={0.7}
    />
  );
}

function Capture({
  captureRef,
}: {
  captureRef?: MutableRefObject<(() => string) | null>;
}) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    if (captureRef)
      captureRef.current = () => {
        gl.render(scene, camera);
        return gl.domElement.toDataURL("image/png");
      };
    return () => {
      if (captureRef) captureRef.current = null;
    };
  }, [gl, scene, camera, captureRef]);
  return null;
}

function World({
  plan,
  floor,
  exploded,
  layers,
  selectedId,
  onSelect,
  view,
  resetKey,
  captureRef,
  cutaway = true,
}: BuildingSceneProps) {
  const spacing = exploded ? 7.5 : 3.6;
  const floors = Array.from({ length: plan.brief.floors }, (_, i) => i).filter(
    (i) => floor === null || i === floor,
  );
  return (
    <>
      <color attach="background" args={["#f1f4f8"]} />
      <ambientLight intensity={0.55} />
      <hemisphereLight args={["#ffffff", "#b6c7d8", 0.8]} />
      <directionalLight
        position={[15, 35, 20]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-80}
        shadow-camera-right={80}
        shadow-camera-top={80}
        shadow-camera-bottom={-80}
        shadow-camera-near={0.5}
        shadow-camera-far={180}
        shadow-bias={-0.001}
        shadow-normalBias={0.04}
      />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[plan.brief.width / 2, -0.7, plan.brief.depth / 2]}
        receiveShadow
      >
        <planeGeometry args={[600, 600]} />
        <meshBasicMaterial color="#f1f4f8" toneMapped={false} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[plan.brief.width / 2, -0.69, plan.brief.depth / 2]}
        receiveShadow
      >
        <planeGeometry args={[600, 600]} />
        <shadowMaterial color="#6c829d" opacity={0.16} transparent />
      </mesh>
      <gridHelper
        args={[200, 100, "#bfcddd", "#cfd9e5"]}
        position={[0, -0.68, 0]}
        onUpdate={(grid) => {
          const materials = Array.isArray(grid.material)
            ? grid.material
            : [grid.material];
          materials.forEach((material) => {
            material.transparent = true;
            material.opacity = 0.18;
            material.depthWrite = false;
          });
        }}
      />
      {layers.architecture && (
        <Landscape
          width={plan.brief.width}
          depth={plan.brief.depth}
          traffic={layers.traffic}
        />
      )}
      {floors.map((i) => (
        <group
          key={i}
          position={[0, floorElevation(plan, i, spacing - 3.6), 0]}
        >
          {layers.architecture && (
            <FloorArchitecture
              plan={plan}
              floor={i}
              cutaway={cutaway}
              labels={layers.labels}
              roomLabels={
                layers.labels && (floor !== null || i === plan.brief.floors - 1)
              }
            />
          )}
          {layers.devices &&
            plan.devices
              .filter((d) => d.floor === i)
              .map((device) => (
                <DeviceMesh
                  key={device.id}
                  device={device}
                  elevation={
                    device.type === "ap"
                      ? radioFor(
                          plan,
                          device.id,
                          plan.rf || DEFAULT_RF_SETTINGS,
                        ).heightM - 0.92
                      : 0
                  }
                  selected={device.id === selectedId}
                  onSelect={onSelect}
                  showLabel={
                    layers.labels &&
                    device.type === "rack" &&
                    (floor !== null || i === plan.brief.floors - 1)
                  }
                />
              ))}
        </group>
      ))}
      {layers.cables && (
        <Cables
          plan={plan}
          spacing={spacing}
          selectedId={selectedId}
          floor={floor}
          traffic={layers.traffic}
        />
      )}
      <CameraRig
        plan={plan}
        floor={floor}
        spacing={spacing}
        view={view}
        resetKey={resetKey}
      />
      <Capture captureRef={captureRef} />
    </>
  );
}

class SceneBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error("No se pudo iniciar el visor 3D:", error.message);
  }
  render() {
    return this.state.error ? (
      <Fallback onRetry={this.props.onRetry} />
    ) : (
      this.props.children
    );
  }
}

function Fallback({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeContent: "center",
        textAlign: "center",
        padding: 32,
        background: "#f1f4f8",
        color: "#52647b",
        fontFamily: "Segoe UI, sans-serif",
      }}
    >
      <div style={{ fontSize: 32, marginBottom: 12 }}>◇</div>
      <strong style={{ color: "#243c5d", fontSize: 18 }}>
        El visor 3D necesita WebGL 2
      </strong>
      <p style={{ maxWidth: 380, fontSize: 13, lineHeight: 1.7 }}>
        Activa la aceleración gráfica o actualiza los controladores de la
        tarjeta gráfica. Puedes seguir consultando y exportando el inventario y
        el plan de red.
      </p>
      <button
        type="button"
        onClick={onRetry}
        style={{
          justifySelf: "center",
          border: "1px solid #c8d6e9",
          borderRadius: 8,
          padding: "10px 16px",
          color: "#2862c9",
          background: "white",
          cursor: "pointer",
        }}
      >
        Reintentar visor
      </button>
    </div>
  );
}

export default function BuildingScene(props: BuildingSceneProps) {
  const [retry, setRetry] = useState(0);
  const [cutaway, setCutaway] = useState(true);
  const [contextLost, setContextLost] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  const restart = () => {
    cleanup.current?.();
    setContextLost(false);
    setRetry((i) => i + 1);
  };
  return (
    <div
      style={{ position: "absolute", inset: 0 }}
      data-testid="building-scene"
      aria-label="Visor 3D interactivo del edificio"
    >
      <SceneBoundary key={retry} onRetry={restart}>
        <Canvas
          orthographic
          shadows
          camera={{ position: [35, 30, 40], zoom: 12, near: 0.1, far: 1000 }}
          dpr={[1, 1.8]}
          gl={{
            antialias: true,
            preserveDrawingBuffer: true,
            powerPreference: "high-performance",
          }}
          fallback={<Fallback onRetry={restart} />}
          onPointerMissed={() => props.onSelect(null)}
          onCreated={({ gl }) => {
            gl.setClearColor("#f1f4f8");
            gl.shadowMap.type = THREE.PCFSoftShadowMap;
            const canvas = gl.domElement;
            const lost = (event: Event) => {
              event.preventDefault();
              setContextLost(true);
            };
            const restored = () => setContextLost(false);
            canvas.addEventListener("webglcontextlost", lost);
            canvas.addEventListener("webglcontextrestored", restored);
            cleanup.current = () => {
              canvas.removeEventListener("webglcontextlost", lost);
              canvas.removeEventListener("webglcontextrestored", restored);
            };
          }}
        >
          <World {...props} cutaway={cutaway} />
        </Canvas>
      </SceneBoundary>
      {props.layers.architecture && (
        <label
          style={{
            position: "absolute",
            bottom: 14,
            left: 14,
            display: "flex",
            gap: 7,
            alignItems: "center",
            padding: "8px 11px",
            background: "rgba(255,255,255,.9)",
            border: "1px solid #dae4f1",
            borderRadius: 8,
            fontSize: 11,
            color: "#5c7595",
          }}
        >
          <input
            type="checkbox"
            checked={cutaway}
            onChange={(e) => setCutaway(e.target.checked)}
          />
          Muros en corte
        </label>
      )}
      {contextLost && <Fallback onRetry={restart} />}
    </div>
  );
}
