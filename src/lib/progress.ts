import { LB_PER_KG, type Targets } from './nutrition';
import { repRange } from './workout';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" for a date in this device's timezone. */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function keyToTime(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function toDisplayWeight(kg: number, units: 'kg' | 'lb'): number {
  return Math.round((units === 'lb' ? kg * LB_PER_KG : kg) * 10) / 10;
}

export function fromDisplayWeight(value: number, units: 'kg' | 'lb'): number {
  return Math.round((units === 'lb' ? value / LB_PER_KG : value) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Goal weight progress
// ---------------------------------------------------------------------------

export type WeightLog = { weight_kg: number; logged_on: string };

export type GoalProgress = {
  startKg: number;
  currentKg: number;
  goalKg: number;
  /** 0..1 of the way from the start weight to the goal. */
  fraction: number;
  /** Trend over the last 4 weeks, kg per week (negative = losing). null when there's too little data. */
  ratePerWeek: number | null;
  /** Estimated date the goal is reached at the current pace. */
  eta: Date | null;
  status: 'reached' | 'on_track' | 'stalled' | 'wrong_way' | 'need_data';
  message: string;
};

/** Least-squares slope of weight against time, in kg per week. */
function slopePerWeek(points: { t: number; kg: number }[]): number {
  const n = points.length;
  const mt = points.reduce((s, p) => s + p.t, 0) / n;
  const mk = points.reduce((s, p) => s + p.kg, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.t - mt) * (p.kg - mk);
    den += (p.t - mt) ** 2;
  }
  return den === 0 ? 0 : (num / den) * 7 * DAY_MS;
}

export function goalProgress(
  logs: WeightLog[],
  goalKg: number | null,
  units: 'kg' | 'lb',
  now = new Date(),
): GoalProgress | null {
  if (!goalKg || !logs.length) return null;
  const sorted = [...logs].sort((a, b) => a.logged_on.localeCompare(b.logged_on));
  const startKg = Number(sorted[0].weight_kg);
  const currentKg = Number(sorted[sorted.length - 1].weight_kg);
  const total = startKg - goalKg;
  const done = startKg - currentKg;
  const remainingKg = Math.abs(currentKg - goalKg);
  const fraction = total === 0 ? 1 : Math.max(0, Math.min(1, done / total));
  const fmt = (kg: number) => `${toDisplayWeight(kg, units)} ${units}`;

  const base = { startKg, currentKg, goalKg, fraction };
  if (remainingKg < 0.3 || (total !== 0 && done / total >= 1)) {
    return {
      ...base,
      ratePerWeek: null,
      eta: null,
      status: 'reached',
      message: `You hit your goal of ${fmt(goalKg)}. Time to set a new one.`,
    };
  }

  const since = now.getTime() - 28 * DAY_MS;
  const recent = sorted
    .map((l) => ({ t: keyToTime(l.logged_on), kg: Number(l.weight_kg) }))
    .filter((p) => p.t >= since);
  const span = recent.length ? recent[recent.length - 1].t - recent[0].t : 0;
  if (recent.length < 3 || span < 7 * DAY_MS) {
    return {
      ...base,
      ratePerWeek: null,
      eta: null,
      status: 'need_data',
      message: `${fmt(remainingKg)} to go. Weigh in a few times a week for 2 weeks and I'll tell you when you'll get there.`,
    };
  }

  const rate = slopePerWeek(recent);
  const towardGoal = goalKg < currentKg ? -rate : rate; // positive = moving the right way
  const rateText = `${toDisplayWeight(Math.abs(rate), units)} ${units} a week`;

  if (Math.abs(rate) < 0.05) {
    return {
      ...base,
      ratePerWeek: rate,
      eta: null,
      status: 'stalled',
      message: `Your weight has been flat for the last few weeks. ${fmt(remainingKg)} to go. ${
        goalKg < currentKg ? 'Try eating about 200 kcal less a day.' : 'Try eating about 200 kcal more a day.'
      }`,
    };
  }
  if (towardGoal < 0) {
    return {
      ...base,
      ratePerWeek: rate,
      eta: null,
      status: 'wrong_way',
      message: `You're moving away from your goal (${rate > 0 ? 'gaining' : 'losing'} about ${rateText}). Check your calories against your target.`,
    };
  }
  const weeks = remainingKg / towardGoal;
  const eta = new Date(now.getTime() + weeks * 7 * DAY_MS);
  return {
    ...base,
    ratePerWeek: rate,
    eta,
    status: 'on_track',
    message: `${fmt(remainingKg)} to go at about ${rateText}. At this pace you'll get there around ${eta.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: eta.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}.`,
  };
}

// ---------------------------------------------------------------------------
// Strength: estimated max and when to add weight
// ---------------------------------------------------------------------------

export type LoggedSet = {
  session_id: string;
  exercise_name: string;
  set_number: number;
  reps: number | null;
  weight: number | null;
  created_at: string;
  /** The planned rep target, e.g. "8-12", when the set was logged against a plan exercise. */
  target_reps: string | null;
};

export type LiftProgress = {
  name: string;
  sessions: number;
  /** Best estimated one-rep max in the first and latest session (same units as logged). */
  firstE1rm: number | null;
  latestE1rm: number | null;
  changePct: number | null;
  lastDate: string;
  lastWeight: number | null;
  /** Best estimated max per session, oldest first, for the chart. */
  history: { date: string; e1rm: number }[];
  ready: 'now' | 'soon' | 'not_yet' | 'unknown';
  /** e.g. "Add 2.5 kg next time" or "About 2 more sessions at 60 kg". */
  advice: string;
};

/** Epley estimate of a one-rep max. */
export function e1rm(weight: number, reps: number): number {
  return reps <= 1 ? weight : weight * (1 + reps / 30);
}

const LOWER_BODY = /squat|deadlift|leg press|lunge|hip thrust|rdl|romanian|split squat|hack/i;

export function weightStep(name: string, units: 'kg' | 'lb'): number {
  const lower = LOWER_BODY.test(name);
  if (units === 'lb') return lower ? 10 : 5;
  return lower ? 5 : 2.5;
}

export function liftProgress(sets: LoggedSet[], units: 'kg' | 'lb'): LiftProgress[] {
  const byExercise = new Map<string, LoggedSet[]>();
  for (const s of sets) {
    const key = s.exercise_name.trim();
    if (!byExercise.has(key)) byExercise.set(key, []);
    byExercise.get(key)!.push(s);
  }

  const out: LiftProgress[] = [];
  for (const [name, list] of byExercise) {
    // Group into sessions, oldest first.
    const sessions = new Map<string, LoggedSet[]>();
    for (const s of [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      if (!sessions.has(s.session_id)) sessions.set(s.session_id, []);
      sessions.get(s.session_id)!.push(s);
    }
    const ordered = [...sessions.values()];
    const best = (ss: LoggedSet[]) => {
      const vals = ss
        .filter((s) => Number(s.weight) > 0 && (s.reps ?? 0) > 0)
        .map((s) => e1rm(Number(s.weight), s.reps!));
      return vals.length ? Math.round(Math.max(...vals) * 10) / 10 : null;
    };
    const first = best(ordered[0]);
    const latestSets = ordered[ordered.length - 1];
    const latest = best(latestSets);
    const changePct = first && latest && ordered.length > 1 ? Math.round(((latest - first) / first) * 100) : null;
    const lastWeight = Math.max(0, ...latestSets.map((s) => Number(s.weight) || 0)) || null;
    const target = [...list].reverse().find((s) => s.target_reps)?.target_reps ?? null;

    out.push({
      name,
      sessions: ordered.length,
      firstE1rm: first,
      latestE1rm: latest,
      changePct,
      lastDate: latestSets[0].created_at,
      lastWeight,
      history: ordered.flatMap((ss) => {
        const v = best(ss);
        return v ? [{ date: ss[0].created_at, e1rm: v }] : [];
      }),
      ...readiness(name, ordered, target, units),
    });
  }
  return out.sort((a, b) => b.lastDate.localeCompare(a.lastDate));
}

/**
 * Double progression: once every working set reaches the top of the rep range,
 * add weight. Otherwise estimate how many sessions it'll take from the recent rep gains.
 */
function readiness(
  name: string,
  sessions: LoggedSet[][],
  target: string | null,
  units: 'kg' | 'lb',
): Pick<LiftProgress, 'ready' | 'advice'> {
  const range = target ? repRange(target) : null;
  const latest = sessions[sessions.length - 1];
  const top = Math.max(0, ...latest.map((s) => Number(s.weight) || 0));
  if (!range || top === 0) {
    return { ready: 'unknown', advice: 'Log weight and reps from a plan workout to get a "when to go heavier" tip.' };
  }
  const step = weightStep(name, units);
  const working = (ss: LoggedSet[]) => ss.filter((s) => (Number(s.weight) || 0) === top);
  const missing = (ss: LoggedSet[]) => working(ss).reduce((t, s) => t + Math.max(0, range.high - (s.reps ?? 0)), 0);

  const now = missing(latest);
  if (now === 0) {
    return {
      ready: 'now',
      advice: `Ready: you hit ${range.high} reps on every set. Go up to ${top + step} ${units} next time.`,
    };
  }

  // Rep gain per session at this weight, from the sessions done at the same top weight.
  const sameWeight = sessions.filter((ss) => Math.max(0, ...ss.map((s) => Number(s.weight) || 0)) === top);
  let sessionsLeft: number | null = null;
  if (sameWeight.length >= 2) {
    const firstMissing = missing(sameWeight[0]);
    const gainPerSession = (firstMissing - now) / (sameWeight.length - 1);
    if (gainPerSession > 0) sessionsLeft = Math.max(1, Math.ceil(now / gainPerSession));
  }

  const repsText = `${now} more rep${now === 1 ? '' : 's'} across your sets`;
  if (sessionsLeft !== null && sessionsLeft <= 2) {
    return {
      ready: 'soon',
      advice: `Almost: ${repsText}. About ${sessionsLeft} more session${sessionsLeft === 1 ? '' : 's'} at ${top} ${units}, then go up to ${top + step} ${units}.`,
    };
  }
  if (sessionsLeft !== null) {
    return {
      ready: 'not_yet',
      advice: `${repsText} to go. At your pace, about ${sessionsLeft} more sessions at ${top} ${units} before going up to ${top + step} ${units}.`,
    };
  }
  return {
    ready: now <= working(latest).length ? 'soon' : 'not_yet',
    advice: `Stay at ${top} ${units} and add reps: ${repsText}. At ${range.high} reps on every set, go up to ${top + step} ${units}.`,
  };
}

// ---------------------------------------------------------------------------
// Diet: daily score and week-over-week trend
// ---------------------------------------------------------------------------

export type MealRow = {
  eaten_at: string;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

export type DayDiet = {
  date: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  /** 0..100: how close the day was to the targets. */
  score: number;
};

export type DietAverages = {
  days: number;
  score: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type DietTrend = {
  thisWeek: DietAverages | null;
  lastWeek: DietAverages | null;
  direction: 'improving' | 'worsening' | 'steady' | 'need_data';
  headline: string;
  details: string[];
  /** Last 14 days, oldest first; null where nothing was logged. */
  daily: (DayDiet | null)[];
};

export function dayScore(d: Omit<DayDiet, 'score' | 'date'>, t: Targets): number {
  const off = (value: number, target: number, fullAt: number) =>
    target ? Math.min(1, Math.abs(value - target) / target / fullAt) : 0;
  const cal = off(d.calories, t.calories, 0.3);
  const protein = t.protein_g ? Math.min(1, Math.max(0, (t.protein_g - d.protein_g) / t.protein_g) / 0.5) : 0;
  const carbs = off(d.carbs_g, t.carbs_g, 0.5);
  const fat = off(d.fat_g, t.fat_g, 0.5);
  return Math.round(100 * (1 - (0.4 * cal + 0.35 * protein + 0.125 * carbs + 0.125 * fat)));
}

export function dailyDiet(meals: MealRow[], targets: Targets): Map<string, DayDiet> {
  const days = new Map<string, DayDiet>();
  for (const m of meals) {
    const key = localDateKey(new Date(m.eaten_at));
    const d = days.get(key) ?? { date: key, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, score: 0 };
    d.calories += Number(m.calories) || 0;
    d.protein_g += Number(m.protein_g) || 0;
    d.carbs_g += Number(m.carbs_g) || 0;
    d.fat_g += Number(m.fat_g) || 0;
    days.set(key, d);
  }
  for (const d of days.values()) d.score = dayScore(d, targets);
  return days;
}

function average(days: DayDiet[]): DietAverages | null {
  if (!days.length) return null;
  const avg = (k: keyof Omit<DayDiet, 'date'>) => Math.round(days.reduce((t, d) => t + d[k], 0) / days.length);
  return {
    days: days.length,
    score: avg('score'),
    calories: avg('calories'),
    protein_g: avg('protein_g'),
    carbs_g: avg('carbs_g'),
    fat_g: avg('fat_g'),
  };
}

/** Compares the last 7 days (not counting today, which isn't over) with the 7 before. */
export function dietTrend(meals: MealRow[], targets: Targets, now = new Date()): DietTrend {
  const days = dailyDiet(meals, targets);
  const keyFor = (offset: number) => localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset));
  const daily = Array.from({ length: 14 }, (_, i) => days.get(keyFor(14 - i)) ?? null);
  const pick = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => days.get(keyFor(from + i))).filter((d): d is DayDiet => !!d);
  const thisWeek = average(pick(1, 7));
  const lastWeek = average(pick(8, 14));

  if (!thisWeek || thisWeek.days < 3 || !lastWeek || lastWeek.days < 3) {
    return {
      thisWeek,
      lastWeek,
      direction: 'need_data',
      headline: 'Log your meals on at least 3 days a week to see how your diet is trending.',
      details: [],
      daily,
    };
  }

  const delta = thisWeek.score - lastWeek.score;
  const details: string[] = [];
  const proteinGap = (a: DietAverages) => Math.max(0, targets.protein_g - a.protein_g);
  if (targets.protein_g && Math.abs(proteinGap(thisWeek) - proteinGap(lastWeek)) >= 15) {
    details.push(`Protein: ${lastWeek.protein_g} g → ${thisWeek.protein_g} g a day (target ${targets.protein_g} g).`);
  }
  const calOff = (a: DietAverages) => Math.abs(a.calories - targets.calories);
  if (targets.calories && Math.abs(calOff(thisWeek) - calOff(lastWeek)) >= 150) {
    details.push(`Calories: ${lastWeek.calories} → ${thisWeek.calories} kcal a day (target ${targets.calories}).`);
  }
  if (thisWeek.days !== lastWeek.days) {
    details.push(`Days logged: ${lastWeek.days} → ${thisWeek.days}.`);
  }

  if (delta >= 8) {
    return {
      thisWeek,
      lastWeek,
      direction: 'improving',
      headline: `Your diet is improving: score up from ${lastWeek.score} to ${thisWeek.score} this week. Keep it going!`,
      details,
      daily,
    };
  }
  if (delta <= -8) {
    return {
      thisWeek,
      lastWeek,
      direction: 'worsening',
      headline: `Your diet slipped this week: score down from ${lastWeek.score} to ${thisWeek.score}.`,
      details,
      daily,
    };
  }
  return {
    thisWeek,
    lastWeek,
    direction: 'steady',
    headline: `Your diet is steady: score ${thisWeek.score} this week (${lastWeek.score} last week).`,
    details,
    daily,
  };
}

// ---------------------------------------------------------------------------
// Muscle groups: strength and sets per week, from logged sets
// ---------------------------------------------------------------------------

export type Muscle = 'Chest' | 'Back' | 'Shoulders' | 'Arms' | 'Legs' | 'Core';
export const MUSCLES: Muscle[] = ['Chest', 'Back', 'Shoulders', 'Legs', 'Arms', 'Core'];

// Checked in this order, so "leg curl" is Legs and "leg raise" is Core.
const MUSCLE_RULES: [Muscle, RegExp][] = [
  [
    'Core',
    /plank|crunch|sit-?up|\babs?\b|hanging|leg raise|knee raise|russian twist|wood ?chop|pallof|ab wheel|rollout|dead ?bug|hollow/i,
  ],
  [
    'Shoulders',
    /lateral raise|side raise|front raise|rear delt|reverse fly|face pull|overhead press|shoulder|military|arnold|upright row|\bohp\b|delt/i,
  ],
  [
    'Legs',
    /squat|\blegs?\b|lunge|calf|calves|hip thrust|glute|hamstring|quad|romanian|\brdl\b|stiff|step-?up|hack|good morning|adductor|abductor/i,
  ],
  ['Back', /deadlift|row|pull-?up|chin|\blats?\b|pull-?down|shrug|back extension|hyperextension|superman/i],
  ['Chest', /bench|chest|push-?up|\bfly|flye|pec|\bdips?\b|incline|decline|floor press|\bpress\b/i],
  ['Arms', /curl|tricep|bicep|skull|extension|push-?down|hammer|kickback|close-grip|preacher|forearm|wrist/i],
];

export function muscleOf(exercise: string): Muscle | null {
  for (const [m, re] of MUSCLE_RULES) if (re.test(exercise)) return m;
  return null;
}

/** Monday of the week (local time) as "YYYY-MM-DD". */
export function weekKey(d: Date): string {
  const day = (d.getDay() + 6) % 7;
  return localDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - day));
}

export type MuscleWeek = {
  week: string;
  /** Strength vs the first week this muscle was trained, in % (0 = same, 10 = 10% stronger). */
  strengthPct: number;
  /** Working sets logged that week. */
  sets: number;
};

export type MuscleProgress = {
  muscle: Muscle;
  weeks: MuscleWeek[];
  /** Latest strength change vs the start, in %. */
  changePct: number;
  /** Average sets per week over the last 4 weeks with training. */
  setsPerWeek: number;
  exercises: string[];
  trend: 'up' | 'flat' | 'down' | 'new';
};

/**
 * Per muscle group, a weekly strength score: for each exercise, its best set
 * that week (estimated max, or reps for bodyweight moves) compared with its
 * first week, averaged across the muscle's exercises.
 */
export function muscleProgress(sets: LoggedSet[]): MuscleProgress[] {
  type Best = Map<string, Map<string, number>>; // exercise -> week -> best metric
  const byMuscle = new Map<Muscle, { best: Best; sets: Map<string, number> }>();

  for (const s of sets) {
    const muscle = muscleOf(s.exercise_name);
    if (!muscle || !(s.reps && s.reps > 0)) continue;
    const week = weekKey(new Date(s.created_at));
    const w = Number(s.weight) || 0;
    const metric = w > 0 ? e1rm(w, s.reps) : s.reps;
    const entry = byMuscle.get(muscle) ?? { best: new Map(), sets: new Map() };
    const name = s.exercise_name.trim().toLowerCase() + (w > 0 ? '' : ' (bw)');
    const weeks = entry.best.get(name) ?? new Map<string, number>();
    weeks.set(week, Math.max(weeks.get(week) ?? 0, metric));
    entry.best.set(name, weeks);
    entry.sets.set(week, (entry.sets.get(week) ?? 0) + 1);
    byMuscle.set(muscle, entry);
  }

  const out: MuscleProgress[] = [];
  for (const muscle of MUSCLES) {
    const entry = byMuscle.get(muscle);
    if (!entry) continue;
    const allWeeks = [...entry.sets.keys()].sort();
    const first = new Map<string, number>();
    for (const [name, weeks] of entry.best) first.set(name, weeks.get([...weeks.keys()].sort()[0])!);

    // Carry each exercise's latest best forward so a week that skips one lift doesn't dip.
    const last = new Map<string, number>();
    const weeks: MuscleWeek[] = allWeeks.map((week) => {
      for (const [name, ws] of entry.best) if (ws.has(week)) last.set(name, ws.get(week)!);
      const ratios = [...last.entries()].map(([name, v]) => v / first.get(name)!);
      const avg = ratios.reduce((t, r) => t + r, 0) / ratios.length;
      return { week, strengthPct: Math.round((avg - 1) * 1000) / 10, sets: entry.sets.get(week) ?? 0 };
    });
    const latest = weeks[weeks.length - 1];
    const recent = weeks.slice(-4);
    const prev = weeks.length >= 2 ? weeks[Math.max(0, weeks.length - 4)].strengthPct : null;
    const delta = prev === null ? null : latest.strengthPct - prev;
    out.push({
      muscle,
      weeks,
      changePct: latest.strengthPct,
      setsPerWeek: Math.round((recent.reduce((t, w) => t + w.sets, 0) / recent.length) * 10) / 10,
      exercises: [
        ...new Set(sets.filter((s) => muscleOf(s.exercise_name) === muscle).map((s) => s.exercise_name.trim())),
      ],
      trend: delta === null ? 'new' : delta >= 1 ? 'up' : delta <= -1 ? 'down' : 'flat',
    });
  }
  return out;
}
