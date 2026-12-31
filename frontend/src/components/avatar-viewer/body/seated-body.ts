import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Vector3 } from "three";
import type { AvatarPerformance } from "../avatar-director";
import type { CueEmotion } from "../motions/vocabulary";
import {
  planSpeechMotion,
  sampleSpeechMotion,
  type SpeechMotionPlan,
} from "../lipsync/speech-motion";
import { createArm, type Arm } from "./arm";
import { createFigure } from "./figure";
import {
  bodyAt,
  gestures,
  handsAt,
  rests,
  type GestureName,
  type HandPose,
  type RestName,
} from "./gestures";
import { createListener } from "./reactions";
import { approach, clamp, drift, ease, plateau, pulse, Soft } from "./maths";
import { beatAt, planGestures, type GesturePlan } from "./speech-gestures";

const { degToRad, radToDeg } = MathUtils;

/** What the interviewer does now. */
export type Mood =
  | "waiting"
  | "speaking"
  | "listening"
  /** Takes a note, eyes on the paper. */
  | "writing";

/** Places of the room, in its own metres. The interviewer sits facing +X. */
export type Seat = {
  /** The top of the cushion. */
  cushion: Vector3;
  /** The middle of the edge of the desk, on its top. */
  desk: Vector3;
  /** The line of the notebook where the next note goes. */
  paper: Vector3;
};

/** How quickly each part of a hand pose follows, compared with where the hand is. */
const PACE: HandPose = {
  out: 1,
  up: 1.1,
  ahead: 0.9,
  turn: 0.75,
  tilt: 0.65,
  roll: 0.7,
  curl: 0.5,
  spread: 0.5,
};

/** Metres up and aside from the middle of the Candidate's eyes. */
const FIXATIONS = [
  [0, 0.07],
  [0, -0.07],
  [-0.11, 0],
  [0.015, 0.02],
] as const;

/** Seconds. */
const NOTE = 4.2;
const NOTE_GAP = [9, 16] as const;
/** Degrees that the neck turns at most. The body and the eyes do the rest. */
const NECK = 58;

type Springs<T> = { [Key in keyof T]: Soft };
const springs = <T extends Record<string, number>>(values: T) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, new Soft(value)]),
  ) as Springs<T>;

/**
 * Brings the body of a seated interviewer to life. Every frame builds the whole pose again from a few
 * numbers that move softly, so gestures begin, end and cross at any moment without a jump. The face
 * belongs to the AvatarDirector.
 */
export class SeatedBody {
  /** The point the eyes rest on, for the AvatarDirector. */
  readonly look = new Vector3();
  /** The pen: its tip, and where its other end points. */
  readonly pen = { tip: new Vector3(), along: new Quaternion() };

  private time = 0;
  private readonly figure: ReturnType<typeof createFigure>;
  private readonly arms: Record<"left" | "right", Arm | null>;
  private readonly desk: Vector3;
  private readonly paper: Vector3;
  private readonly hips: Vector3;

  private readonly hands = {
    left: springs(rests.folded.left),
    right: springs(rests.folded.right),
  };
  private rest: RestName = "folded";
  private restSince = 0;
  private gesture: {
    name: GestureName;
    since: number;
    /** Nobody makes the same movement twice: how large this one is. */
    size: number;
  } | null = null;
  private readonly clavicle = { left: new Soft(0), right: new Soft(0) };

  /** Degrees, and degrees for the shoulders. */
  private readonly body = springs({ lean: 3, turn: 0, tilt: 0, shoulders: 0 });
  private readonly head = springs({ pitch: 0, yaw: 0, roll: 0 });
  private readonly grip = new Soft(0);
  /** 1 while words are heard: talking hands do not lie on the desk. */
  private readonly talk = new Soft(0);
  private talking = false;
  /** When somebody who only listens moves next. */
  private fidgetAt = 4;
  /** How the head is held just now. People never keep one angle for long. */
  private readonly poise = springs({ yaw: 0, roll: 0 });
  private poiseGoal = { yaw: 0, roll: 0 };
  private poiseUntil = 0;
  private lookAt: "eyes" | "paper" | "aside" = "eyes";
  private lookUntil = 0;
  private wrote = false;
  private flick = new Vector3();
  private flickUntil = 0;

  /** What the face shows because of what was just said; the AvatarDirector reads it. */
  feeling: CueEmotion | null = null;
  private feelingUntil = 0;
  private readonly listener = createListener();
  private was: AvatarPerformance["state"] = "idle";
  /** The Candidate has begun to answer. */
  private answering = false;
  /** Until the next small "go on" of the head. */
  private goOn = 2;
  /** Until then an answer that just ended is taken in, before the note is written. */
  private takingIn = 0;

  private nodAt = Number.NEGATIVE_INFINITY;
  private nodMuch = 1;
  /** Seconds that the Candidate has spoken, and has been quiet since. */
  private heard = 0;
  private quiet = 0;
  /** Seconds of speech until the next note, and when the current one ends. */
  private untilNote: number;
  private noteUntil = 0;

  private line:
    | {
        speech: NonNullable<AvatarPerformance["speech"]>;
        motion: SpeechMotionPlan;
        plan: GesturePlan;
        told: Set<number>;
      }
    | undefined;
  /** For a voice without word times. */
  private nextFree = 0;
  private rambled: GestureName | undefined;

  constructor(
    private readonly vrm: VRM,
    seat: Seat,
    private readonly still: boolean,
    private readonly random: () => number = Math.random,
  ) {
    vrm.humanoid.resetNormalizedPose();
    const figure = createFigure(vrm, Math.PI / 2);
    this.figure = figure;
    vrm.scene.position.set(0, 0, 0);
    vrm.scene.updateWorldMatrix(true, true);
    this.arms = {
      left: createArm(vrm, figure, "left"),
      right: createArm(vrm, figure, "right"),
    };
    const hips = this.bone("hips")!.getWorldPosition(new Vector3());
    const shoulders = this.bone("leftUpperArm")!.getWorldPosition(
      new Vector3(),
    );
    // The hip joint is a little above the cushion. Somebody small sits higher, as with a chair that
    // is set for them, so that everybody has the desk at the elbows.
    const tall = shoulders.y - hips.y;
    this.hips = seat.cushion.clone();
    this.hips.y = clamp(
      seat.desk.y + 0.255 - tall,
      seat.cushion.y + 0.05,
      seat.cushion.y + 0.17,
    );
    vrm.scene.position.copy(this.hips).sub(hips);
    figure.origin.copy(this.hips);
    this.desk = figure.toFigure(seat.desk.clone());
    this.paper = figure.toFigure(seat.paper.clone());
    this.untilNote = this.between(NOTE_GAP);
    this.sit();
  }

  /** Lets some time pass at once, so nobody unfolds in front of the Candidate. */
  settle(input: AvatarPerformance, eye: Vector3) {
    for (let step = 0; step < 40; step++) this.update(0.05, input, eye);
  }

  /** Plays a gesture now, for example the hand that says hello. */
  play(name: GestureName) {
    if (!this.still)
      this.gesture = {
        name,
        since: this.time,
        size: 0.9 + this.random() * 0.3,
      };
  }

  /** One friendly nod. */
  nod(much = 1) {
    if (this.time - this.nodAt < 1.1) return;
    this.nodAt = this.time;
    this.nodMuch = much;
  }

  /** `eye` is where the Candidate looks from. `mood` overrides what the performance says. */
  update(seconds: number, input: AvatarPerformance, eye: Vector3, mood?: Mood) {
    const dt = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 0.1);
    this.time += dt;
    const ms = this.follow(input, dt);
    const now = mood ?? this.react(input, this.moodOf(input, dt), dt);
    this.talking =
      !this.still &&
      input.state === "speaking" &&
      (ms !== null || !input.speech);
    if (!this.still) {
      this.settleHands(now);
      this.fidget(now);
    }
    const speech =
      this.line && ms !== null
        ? sampleSpeechMotion(this.line.motion, ms, this.still ? 0.3 : 1)
        : null;
    const beat = this.line && ms !== null ? beatAt(this.line.plan, ms) : 0;
    const looking = this.watch(now, dt, eye, speech?.gazeX ?? 0);
    this.pose(now, dt, looking, speech, beat);
  }

  dispose() {
    this.vrm.humanoid.resetNormalizedPose();
    this.vrm.scene.position.set(0, 0, 0);
    this.vrm.scene.rotation.set(0, this.figure.flip < 0 ? Math.PI : 0, 0);
  }

  private bone(name: VRMHumanBoneName) {
    return this.vrm.humanoid.getNormalizedBoneNode(name);
  }
  private between([low, high]: readonly [number, number]) {
    return low + this.random() * (high - low);
  }
  private turnBone(name: VRMHumanBoneName, x: number, y: number, z: number) {
    const { flip } = this.figure;
    this.bone(name)?.rotation.set(
      degToRad(x) * flip,
      degToRad(y),
      degToRad(z) * flip,
      "YXZ",
    );
  }

  /** The legs do not move: the desk hides them. */
  private sit() {
    for (const side of ["left", "right"] as const) {
      const out = side === "left" ? 1 : -1;
      this.turnBone(`${side}UpperLeg`, -84, 0, 6 * out);
      this.turnBone(`${side}LowerLeg`, 82, 0, 0);
    }
  }

  /** Starts the gestures of a line at their words. Returns the time in the line. */
  private follow({ state, speech }: AvatarPerformance, dt: number) {
    if (state !== "speaking" || !speech) {
      this.line = undefined;
      if (state === "speaking") this.ramble();
      return null;
    }
    if (this.line?.speech !== speech)
      this.line = {
        speech,
        motion: planSpeechMotion(speech.words, speech.text),
        plan: planGestures(speech.words, speech.text, speech.cues, this.random),
        told: new Set(),
      };
    const { audio } = speech;
    if (audio.paused || audio.ended) return null;
    const ms = audio.currentTime * 1000;
    if (this.still) return ms;
    const { plan, told } = this.line;
    if (!speech.words.length && !plan.gestures.length) this.ramble();
    const late = 500 + dt * 1000;
    plan.gestures.forEach(({ at, name }, index) => {
      if (ms < at || ms > at + late || told.has(index)) return;
      told.add(index);
      this.play(name);
    });
    for (const at of plan.nods) if (ms >= at && ms < at + 200) this.nod(0.8);
    return ms;
  }

  /** Hands of somebody whose words we do not know. */
  private ramble() {
    if (this.still || this.time < this.nextFree) return;
    const all: GestureName[] = ["explain", "open", "offer", "explainLeft"];
    // Never the same one twice in a row, and the left hand alone only after the right one: people
    // lead with the hand they write with.
    const free = all.filter(
      (name) =>
        name !== this.rambled && (name !== "explainLeft" || this.rambled),
    );
    this.rambled = free[Math.floor(this.random() * free.length)];
    this.play(this.rambled);
    this.nextFree = this.time + this.between([2.4, 3.6]);
  }

  /** Takes the words of the Candidate in, and answers them with the face and the body. */
  private react(input: AvatarPerformance, mood: Mood, dt: number): Mood {
    const { state } = input;
    if (this.still) return mood;
    if (this.was === "listening" && state === "processing") {
      // "Right, thank you": a nod and a look up, and only then the pen.
      this.takingIn = this.time + 1.5;
      this.feel("friendly", 1.5);
      this.nod(1.1);
    }
    // The question is asked: an open hand gives the floor to the Candidate.
    if (this.was === "speaking" && state === "listening") {
      this.play(this.random() < 0.7 ? "offer" : "offerLeft");
      this.nod(0.7);
    }
    // Their first words bring the interviewer nearer.
    if (state !== "listening") this.answering = false;
    else if (input.candidateSpeaking && !this.answering) {
      this.answering = true;
      this.play("lean");
      this.nod(0.6);
    }
    if (state === "speaking") this.listener.reset();
    this.was = state;
    if (state === "listening") {
      const reaction = this.listener.listen(
        input.heard?.() ?? "",
        input.candidateSpeaking === true,
        dt,
      );
      if (reaction) {
        this.feel(reaction.feel, 2.4);
        if (reaction.nod) this.nod(reaction.nod);
        if (reaction.lean && !this.gesture) this.play("lean");
      }
    }
    if (this.time > this.feelingUntil) this.feeling = null;
    return this.time < this.takingIn ? "listening" : mood;
  }

  private feel(name: CueEmotion, seconds: number) {
    this.feeling = name;
    this.feelingUntil = this.time + seconds;
  }

  /** Also decides when to nod and when to take a note: when the Candidate pauses. */
  private moodOf(
    { state, candidateSpeaking }: AvatarPerformance,
    dt: number,
  ): Mood {
    if (state === "processing") return this.still ? "waiting" : "writing";
    if (state !== "listening") {
      this.heard = this.quiet = this.noteUntil = 0;
      return state === "speaking" ? "speaking" : "waiting";
    }
    if (this.still) return "listening";
    if (candidateSpeaking) {
      this.heard += dt;
      this.quiet = 0;
      this.untilNote -= dt;
      // Small nods that say "go on", without waiting for a pause.
      this.goOn -= dt;
      if (this.goOn <= 0) {
        this.goOn = this.between([1.8, 3.4]);
        this.nod(0.25 + this.random() * 0.2);
      }
    } else {
      this.quiet += dt;
      // People nod when the other one pauses, not in the middle of a word.
      if (this.heard > 1.6 && this.quiet > 0.3) {
        this.nod(0.6 + this.random() * 0.5);
        this.heard = this.quiet = 0;
      }
    }
    // Somebody who talks without a pause still gets an answer.
    if (this.heard > 4) {
      this.nod(0.5 + this.random() * 0.4);
      this.heard = 1.7;
    }
    if (this.untilNote <= 0) {
      this.untilNote = this.between(NOTE_GAP);
      this.noteUntil = this.time + NOTE;
    }
    return this.time < this.noteUntil ? "writing" : "listening";
  }

  /** Nobody who listens or waits holds one position for long. */
  private fidget(mood: Mood) {
    if (mood !== "listening" && mood !== "waiting") {
      this.fidgetAt = this.time + this.between([2.5, 4.5]);
      return;
    }
    if (this.gesture || this.time < this.fidgetAt) return;
    const chance = this.random();
    this.play(
      chance < 0.3
        ? "steeple"
        : chance < 0.65
          ? "regrip"
          : chance < 0.8
            ? "settle"
            : "lean",
    );
    this.fidgetAt = this.time + this.between([2.5, 4.5]);
  }

  private settleHands(mood: Mood) {
    if (
      this.gesture &&
      this.time - this.gesture.since > gestures[this.gesture.name].length
    )
      this.gesture = null;
    const writing = mood === "writing";
    if (writing !== (this.rest === "writing")) {
      this.rest = writing ? "writing" : "folded";
      this.restSince = this.time;
    }
    // Nobody keeps their hands in one place for minutes.
    if (!writing && !this.gesture && this.time - this.restSince > 8) {
      this.restSince = this.time - this.random() * 3;
      this.rest = this.rest === "folded" ? "apart" : "folded";
    }
  }

  /** Where the eyes rest. They jump, as eyes do, and the head follows more slowly. */
  private watch(mood: Mood, dt: number, eye: Vector3, glance: number) {
    // The eyes go to the paper with the pen, and stay there for the first words.
    if (mood === "writing" && !this.wrote) {
      this.lookAt = "paper";
      this.lookUntil = this.time + this.between([2.2, 4]);
    }
    this.wrote = mood === "writing";
    if (this.time > this.lookUntil) {
      const chance = this.random();
      if (mood === "writing") this.lookAt = chance < 0.82 ? "paper" : "eyes";
      else if (mood === "listening")
        this.lookAt = chance < 0.92 ? "eyes" : "aside";
      // Somebody who puts a question together looks away now and then.
      else this.lookAt = chance < 0.84 ? "eyes" : "aside";
      const away = this.lookAt === "aside";
      this.lookUntil = this.time + this.between(away ? [0.6, 1.3] : [2.2, 5]);
    }
    // A change of mood is a reason to look up, or down, at once.
    if (mood !== "writing" && this.lookAt === "paper") this.lookUntil = 0;
    if (mood === "writing" && this.lookAt === "aside") this.lookUntil = 0;
    if (this.time > this.flickUntil) {
      this.flickUntil = this.time + this.between([0.5, 1.7]);
      // One eye, the other eye, the mouth: eyes on a face never rest on one point.
      const [down, side] =
        FIXATIONS[Math.floor(this.random() * FIXATIONS.length)];
      this.flick.set(0, down, side);
    }
    const goal = eye.clone();
    if (!this.still) {
      // From one eye of the Candidate to the other.
      goal.add(this.flick);
      if (this.lookAt === "paper")
        goal.copy(this.figure.toWorld(this.paper.clone()));
      if (this.lookAt === "aside") goal.add(new Vector3(0, 0.26, 0.7));
      goal.z -= glance * 0.7;
    }
    for (const axis of ["x", "y", "z"] as const)
      this.look[axis] =
        this.time > dt
          ? approach(this.look[axis], goal[axis], 0.022, dt)
          : goal[axis];
    return this.figure.toFigure(goal);
  }

  private pose(
    mood: Mood,
    dt: number,
    looking: Vector3,
    speech: ReturnType<typeof sampleSpeechMotion> | null,
    beat: number,
  ) {
    const { time: t, body, head, still } = this;
    const lively = still ? 0 : 1;
    const active = this.gesture;
    const moving = active
      ? bodyAt(active.name, t - active.since)
      : { turn: 0, lean: 0 };
    const attentive = { waiting: 2, speaking: 4, listening: 7, writing: 11 }[
      mood
    ];
    // Somebody at the door is far to the side: the shoulders turn as well.
    const chest = new Vector3(0, 0.42, 0);
    const aside = radToDeg(Math.atan2(looking.x, looking.z));
    const lean = body.lean.follow(
      attentive + moving.lean + drift(t * 0.75, 1) * 4.5 * lively,
      2.6,
      dt,
    );
    const turn = body.turn.follow(
      moving.turn +
        Math.sign(aside) * clamp(Math.abs(aside) - 28, 0, 90) * 0.42 +
        drift(t * 0.68, 2) * 8.5 * lively,
      3,
      dt,
    );
    const tilt = body.tilt.follow(drift(t * 0.55, 3) * 4 * lively, 2.4, dt);

    // Breathing in takes less time than breathing out.
    const phase = (t / 4.1) % 1;
    const breath =
      lively *
      (phase < 0.42
        ? Math.sin((phase / 0.42) * Math.PI - Math.PI / 2)
        : Math.cos(((phase - 0.42) / 0.58) * Math.PI));
    const upper = this.bone("upperChest") ? 1 : 0;
    this.turnBone("hips", -3 + lean * 0.3, turn * 0.2, tilt * 0.3);
    this.turnBone("spine", 3 + lean * 0.34, turn * 0.25, tilt * 0.3);
    this.turnBone(
      "chest",
      lean * (0.36 - 0.1 * upper) - breath * (0.9 - 0.55 * upper),
      turn * (0.55 - 0.2 * upper),
      tilt * (0.4 - 0.15 * upper),
    );
    this.turnBone(
      "upperChest",
      lean * 0.1 - breath * 0.55,
      turn * 0.2,
      tilt * 0.15,
    );
    // These figures are made with raised arms. Arms on a desk let the shoulders down.
    const lift = breath * 0.55 + body.shoulders.value * 0.4 - 7;
    // The shoulder of a raised hand rises and comes forward with it, or the jacket stays a box.
    const left = this.clavicle.left.value;
    const right = this.clavicle.right.value;
    this.turnBone("leftShoulder", 0, -left * 0.7, lift + left);
    this.turnBone("rightShoulder", 0, right * 0.7, -lift - right);

    // The head goes part of the way to what the eyes look at, and stays level above the body.
    const neck = this.bone("neck") ?? this.bone("head");
    const from = neck
      ? this.figure.at(neck).add(new Vector3(0, 0.13, 0))
      : chest;
    const to = looking.sub(from);
    const yaw = radToDeg(Math.atan2(to.x, to.z));
    const pitch = -radToDeg(Math.atan2(to.y, Math.hypot(to.x, to.z)));
    const nodding =
      (pulse(t, this.nodAt, this.nodAt + 0.46) +
        0.55 * pulse(t, this.nodAt + 0.4, this.nodAt + 0.8)) *
      7.5 *
      this.nodMuch *
      (still ? 0.3 : 1);
    const across = head.yaw.follow(
      clamp((yaw - turn) * 0.7, -NECK, NECK) + turn,
      6.5,
      dt,
    );
    const down = head.pitch.follow(clamp(pitch * 0.66, -18, 30), 6.5, dt);
    const askew = head.roll.follow(
      (mood === "listening" ? 2.8 : 0.6) * drift(t * 0.21, 5) * lively,
      2.6,
      dt,
    );
    if (t > this.poiseUntil) {
      this.poiseUntil =
        t + this.between(mood === "speaking" ? [1, 2.6] : [1.6, 3.8]);
      const much = mood === "speaking" ? 1 : mood === "writing" ? 0.2 : 0.7;
      this.poiseGoal = {
        yaw: (this.random() - 0.5) * 19 * much,
        roll: (this.random() - 0.5) * 14 * much,
      };
    }
    const poseYaw = this.poise.yaw.follow(this.poiseGoal.yaw * lively, 3.2, dt);
    // A head on one side is the clearest sign of somebody who is taking something in.
    const tipped =
      this.feeling === "curious" ? 8 : this.feeling === "encouraging" ? -7 : 0;
    const poseRoll = this.poise.roll.follow(
      (this.poiseGoal.roll + tipped) * lively,
      2.8,
      dt,
    );
    const x =
      down +
      nodding +
      // The head goes along with the words the hands stress.
      beat * 1.8 * lively +
      radToDeg(speech?.pitch ?? 0) * 1.3 +
      drift(t * 1.25, 6) * 2 * lively -
      lean;
    const y =
      across +
      radToDeg(speech?.yaw ?? 0) +
      drift(t * 1, 7) * 3.5 * lively +
      poseYaw -
      turn;
    const z = askew + radToDeg(speech?.roll ?? 0) * 1.4 + poseRoll - tilt;
    this.turnBone("neck", x * 0.42, y * 0.42, z * 0.4);
    this.turnBone("head", x * 0.58, y * 0.58, z * 0.6);

    this.moveHands(dt, beat * lively, lively);
  }

  private moveHands(dt: number, beat: number, lively: number) {
    const { time: t, gesture, desk } = this;
    const rest = rests[this.rest];
    const goal = gesture
      ? handsAt(gesture.name, rest, t - gesture.since, gesture.size)
      : rest;
    this.bone("hips")!.updateWorldMatrix(true, true);
    let raised = 0;
    const writes = this.rest === "writing" && !gesture && lively > 0;
    const held = this.grip.follow(writes ? 1 : 0, writes ? 7 : 11, dt);
    const talk = this.talk.follow(this.talking ? 1 : 0, 3, dt);
    // Folded hands travel together, or one would pass through the other.
    const busy = lively * (1 - held);
    const sway = {
      out: drift(t * 1.5, 21) * 0.022 * busy,
      ahead: drift(t * 1.3, 22) * 0.028 * busy,
    };
    for (const side of ["left", "right"] as const) {
      const arm = this.arms[side];
      if (!arm) continue;
      // From one rest to another at the pace of a person, along a gesture right behind it.
      const pose = { ...goal[side] };
      const before = { ...this.hands[side] };
      const from = { out: before.out.value, ahead: before.ahead.value };
      // The arm leads, the wrist follows and the fingers arrive last.
      for (const key of Object.keys(pose) as (keyof HandPose)[])
        pose[key] = this.hands[side][key].follow(
          pose[key],
          (gesture ? 10 : 5.5) * PACE[key],
          dt,
        );
      const out = side === "left" ? 1 : -1;
      const own = side === "left" ? 31 : 41;
      const wander = (pace: number, seed: number) =>
        drift(t * pace, own + seed) * busy;
      const free = clamp((pose.up - 0.05) / 0.05, 0, 1);
      // A talking hand draws small loops in the air; a silent one only shifts.
      const loop = talk * (0.5 + 0.5 * free);
      // A hand that travels goes over an arc, not along a ruler.
      const speed =
        dt > 0
          ? Math.hypot(pose.out - from.out, pose.ahead - from.ahead) / dt
          : 0;
      const arc = Math.min(0.03, speed * 0.09) * lively;
      this.clavicle[side].follow(
        clamp((pose.up - 0.05) * 45 + (pose.ahead - 0.12) * 30, 0, 8),
        4,
        dt,
      );
      const wrist = new Vector3(
        desk.x +
          (pose.out + sway.out + (wander(2.4, 1) * 0.038 + 0.014) * loop) *
            out *
            arm.reach,
        desk.y +
          pose.up +
          arc -
          beat * 0.048 * Math.max(free, talk * 0.5) +
          loop * (0.035 + wander(2.7, 2) * 0.025) +
          // Never below where the hand rests.
          (wander(1.5, 3) + 1) * 0.004,
        desk.z +
          pose.ahead +
          sway.ahead +
          wander(2.1, 4) * 0.038 * loop +
          beat * 0.022 * talk,
      );
      const stroke = new Vector3();
      // The strokes grow in as the fingers close on the pen, or the wrist would jump.
      if (side === "right" && held > 0.5)
        wrist.add(this.write(stroke).multiplyScalar(ease((held - 0.5) * 2)));
      arm.solve(
        wrist,
        {
          ...pose,
          turn: pose.turn + wander(1.6, 5) * (8 + 14 * loop),
          tilt: pose.tilt - beat * 11 * free + wander(1.9, 6) * (5 + 15 * loop),
          roll: pose.roll + wander(1.4, 7) * (10 + 22 * loop) + 22 * loop,
          curl: pose.curl + wander(1.4, 8) * 0.07 - 0.03 * loop,
        },
        // Each finger has a life of its own.
        (finger) => drift(t * 1.7, finger * 2.3 + out * 5) * 0.08 * lively,
      );
      if (side === "right") this.hold(arm, held, stroke);
      raised += free * 0.9;
    }
    this.body.shoulders.follow(raised, 6, dt);
  }

  /** Small strokes along a line, then back to the start of the next one. */
  private write(stroke: Vector3) {
    const t = this.time;
    const line = (t * 0.36) % 1;
    const busy = plateau(line, 0.04, 0.74, 0.08, 0.08);
    const along = line < 0.76 ? line / 0.76 : 1 - ease((line - 0.76) / 0.24);
    // From the left to the right of the interviewer.
    return stroke.set(
      0.03 - 0.06 * along,
      Math.sin(t * 17 + 1) * 0.0012 * busy + (1 - busy) * 0.004,
      Math.sin(t * 13) * 0.0028 * busy,
    );
  }

  /** The pen lies next to the notebook until the hand takes it. */
  private hold(arm: Arm, held: number, stroke: Vector3) {
    const up = new Vector3(0, 1, 0);
    const lying = this.paper.clone().add(new Vector3(-0.1, 0.004, -0.05));
    const flat = new Quaternion().setFromUnitVectors(
      up,
      new Vector3(0.12, 0.02, 1).normalize(),
    );
    const tip = this.paper.clone().add(stroke);
    const between = arm.knuckle().add(new Vector3(0.012, 0.022, 0.004));
    const grip = new Quaternion().setFromUnitVectors(
      up,
      between.sub(tip).normalize(),
    );
    const share = ease((held - 0.35) / 0.6);
    this.figure.toWorld(this.pen.tip.copy(lying.lerp(tip, share)));
    this.pen.tip.y += Math.sin(Math.PI * share) * 0.03;
    this.pen.along.copy(this.figure.front).multiply(flat.slerp(grip, share));
  }
}
