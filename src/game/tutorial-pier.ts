import * as T from 'three';
import type { TutorialStep } from './tutorial';

// Faixa isolada no lado leste da passarela do cais. O vão e a borda são colidíveis.
// Mais alto que um salto seguido de autostep, mas ao alcance das mãos na descida.
const x = 5.6, width = 3.6, deck = 0.52, top = deck + 2.08;
const arrival = 18, takeoff = 15.45, landing = 14.24, lip = 11.2, end = 8.43;

export function makeTutorialPier() {
  const root = new T.Group();
  root.name = 'Treino do cais';
  const concrete = new T.MeshStandardMaterial({ color: 0xb8b4a3, roughness: 0.89 });
  const blue = new T.MeshStandardMaterial({ color: 0x21616c, roughness: 0.84 });
  const stripe = new T.MeshStandardMaterial({ color: 0xf6c55f, roughness: 0.8 });
  function box(cx: number, y: number, z: number, w: number, h: number, d: number,
    material: T.MeshStandardMaterial, collidable = true) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.set(cx, y, z);
    if (!collidable) mesh.userData.decorativo = true;
    mesh.castShadow = collidable;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  function platform(back: number, front: number, y: number, height: number) {
    box(x, y - height / 2, (back + front) / 2, width, height, back - front, concrete);
    for (const side of [-1, 1]) {
      box(x + side * (width / 2 - 0.14), y + 0.012, (back + front) / 2, 0.09, 0.02, back - front - 0.16, blue, false);
      box(x + side * 1.12, -0.95, (back + front) / 2, 0.42, 2.5, 0.42, blue, false);
    }
  }
  platform(arrival, takeoff, deck, 0.46);
  platform(landing, lip, deck, 0.46);
  platform(lip, end, top, top - deck + 0.46);
  for (const [edge, y, inside] of [[takeoff, deck, 1], [landing, deck, -1], [lip, top, -1]]) {
    box(x, y + 0.015, edge + inside * 0.13, width - 0.36, 0.024, 0.22, stripe, false);
    box(x, y - 0.055, edge - inside * 0.009, width - 0.36, 0.09, 0.012, stripe, false);
  }
  for (const z of [16.85, 16.48, 16.11, 13.35, 12.98, 12.61])
    box(x, deck + 0.014, z, 0.10, 0.022, 0.22, stripe, false);

  const spawn = new T.Vector3(x, deck, 16.3);
  const afterJump = new T.Vector3(x, deck, 12.86);
  const afterClimb = new T.Vector3(x, top, 10.67);
  const relay = new T.Vector3(x + 0.82, top, 8.92);
  const goals: Partial<Record<TutorialStep, { point: T.Vector3; label: string }>> = {
    jump: { point: new T.Vector3(x, deck + 0.48, landing - 0.55), label: 'Plataforma de chegada' },
    grab: { point: new T.Vector3(x, top + 0.15, lip), label: 'Borda amarela' },
    relay: { point: relay.clone().add(new T.Vector3(0, 1.85, 0)), label: 'Relé de treino' },
  };
  const inLane = (feet: T.Vector3) => Math.abs(feet.x - x) < width / 2;
  const onDeck = (feet: T.Vector3) => inLane(feet) && Math.abs(feet.y - deck) < 0.17;
  return {
    root, spawn, afterJump, afterClimb, relay, goals,
    onDeparture: (feet: T.Vector3) => onDeck(feet) && feet.z >= takeoff - 0.29 && feet.z <= arrival,
    onLanding: (feet: T.Vector3) => onDeck(feet) && feet.z >= lip && feet.z <= landing + 0.03,
    atLedge: (feet: T.Vector3) => inLane(feet) && feet.z >= lip && feet.z < lip + 0.56 && feet.y > deck,
    offPier: (feet: T.Vector3) => Math.abs(feet.x - x) > width / 2 + 0.65 ||
      feet.z < end - 0.65 || feet.z > arrival + 0.65 || feet.y < -0.62,
  };
}

export type TutorialPier = ReturnType<typeof makeTutorialPier>;
