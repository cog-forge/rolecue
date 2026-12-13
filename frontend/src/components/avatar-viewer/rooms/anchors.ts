import { Vector3, type Object3D } from "three";

// Coordinates are metres in glTF world space. Handle is relative to the lever spindle.
// A room's entry faces +Z and the interviewer faces +X at the seat.
export function roomAnchors(root: Object3D) {
  const get = (name: string) => {
    const node = root.getObjectByName(name);
    if (!node) throw new Error("Missing room marker " + name);
    return node;
  };
  const world = (name: string) => get(name).getWorldPosition(new Vector3());
  const door = get("Door"),
    lever = get("Lever"),
    handle = get("Handle");
  if (lever.parent !== door || handle.parent !== lever)
    throw new Error("Expected Door > Lever > Handle");
  return {
    door,
    lever,
    spindle: lever.position.clone(),
    hinge: world("Door"),
    handle: handle.position.clone(),
    spawn: world("Spawn"),
    seat: world("Seat"),
    arms: [world("ArmLeft"), world("ArmRight")],
    chair: root.getObjectByName("Chair"),
    desk: root.getObjectByName("DeskFocus")?.getWorldPosition(new Vector3()),
    window: root.getObjectByName("Window")?.getWorldPosition(new Vector3()),
    candidate: world("Candidate"),
    focus: world("Focus"),
  };
}
export type Contacts = Pick<
  ReturnType<typeof roomAnchors>,
  "hinge" | "spindle" | "handle" | "seat" | "arms" | "spawn"
>;
