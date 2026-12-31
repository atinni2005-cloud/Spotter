import type { Goal, MealLog, Profile } from './types';

export type Targets = { calories: number; protein_g: number; carbs_g: number; fat_g: number };

export const LB_PER_KG = 2.20462;
export const CM_PER_IN = 2.54;

/** Grams of protein per kg of body weight, by goal. */
const PROTEIN_PER_KG: Record<Goal, number> = {
  lose_fat: 2.2,
  build_muscle: 2.0,
  get_stronger: 1.8,
  general_fitness: 1.6,
};

/** Calorie change from maintenance, by goal. */
const CALORIE_ADJUST: Record<Goal, number> = {
  lose_fat: -0.2,
  build_muscle: 0.1,
  get_stronger: 0.05,
  general_fitness: 0,
};

function activityFactor(daysPerWeek: number): number {
  if (daysPerWeek <= 1) return 1.3;
  if (daysPerWeek <= 3) return 1.45;
  if (daysPerWeek <= 5) return 1.55;
  return 1.7;
}

/**
 * Daily targets from body stats and goal (Mifflin-St Jeor BMR x activity,
 * adjusted for the goal). Returns null when body stats are missing.
 */
export function suggestTargets(
  p: Pick<Profile, 'sex' | 'birth_year' | 'height_cm' | 'weight_kg' | 'goal' | 'days_per_week'>,
): Targets | null {
  if (!p.sex || !p.birth_year || !p.height_cm || !p.weight_kg) return null;
  const age = new Date().getFullYear() - p.birth_year;
  const w = Number(p.weight_kg);
  const h = Number(p.height_cm);
  const bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === 'male' ? 5 : -161);
  const goal: Goal = p.goal ?? 'general_fitness';
  const calories = Math.round((bmr * activityFactor(p.days_per_week ?? 3) * (1 + CALORIE_ADJUST[goal])) / 10) * 10;
  const protein_g = Math.round(w * PROTEIN_PER_KG[goal]);
  const fat_g = Math.round(w * 0.8);
  const carbs_g = Math.max(0, Math.round((calories - protein_g * 4 - fat_g * 9) / 4));
  return { calories, protein_g, carbs_g, fat_g };
}

export function profileTargets(p: Profile | null): Targets | null {
  if (!p?.calorie_target || !p.protein_target_g) return null;
  return {
    calories: p.calorie_target,
    protein_g: p.protein_target_g,
    carbs_g: p.carbs_target_g ?? 0,
    fat_g: p.fat_target_g ?? 0,
  };
}

export type Totals = { calories: number; protein_g: number; carbs_g: number; fat_g: number };

export function sumMeals(meals: Pick<MealLog, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>[]): Totals {
  const sum = (k: keyof Totals) => Math.round(meals.reduce((t, m) => t + (Number(m[k]) || 0), 0));
  return { calories: sum('calories'), protein_g: sum('protein_g'), carbs_g: sum('carbs_g'), fat_g: sum('fat_g') };
}

/** Midnight today on this phone, as an ISO string. */
export function startOfTodayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Choices for the meal reminder time ("HH:MM"). */
export const REMINDER_TIMES = ['17:00', '18:00', '19:00', '20:00', '21:00'];

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hour}:${String(m).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`;
}

export type Overage = { key: keyof Totals; label: string; unit: string; over: number; tip: string };

const OVER_RULES: { key: keyof Totals; label: string; unit: string; margin: number; tip: string }[] = [
  {
    key: 'calories',
    label: 'Calories',
    unit: 'kcal',
    margin: 0.05,
    tip: "No stress, one day won't undo your progress. Keep the rest of today light: water, veg or a lean protein snack if you're hungry.",
  },
  {
    key: 'fat_g',
    label: 'Fat',
    unit: 'g',
    margin: 0.15,
    tip: 'Usually from oils, sauces, cheese or fried food. Pick grilled or lean options for the next meal.',
  },
  {
    key: 'carbs_g',
    label: 'Carbs',
    unit: 'g',
    margin: 0.15,
    tip: 'Fine on a hard training day. Otherwise lean on protein and veg for the next meal.',
  },
  {
    key: 'protein_g',
    label: 'Protein',
    unit: 'g',
    margin: 0.25,
    tip: 'Extra protein is generally fine for healthy people, it just uses up calories you could spend elsewhere.',
  },
];

/** Targets the user has gone over today, most important first (small overshoots are ignored). */
export function overTargets(totals: Totals, targets: Targets | null): Overage[] {
  if (!targets) return [];
  const goalFor: Record<keyof Totals, number> = {
    calories: targets.calories,
    protein_g: targets.protein_g,
    carbs_g: targets.carbs_g,
    fat_g: targets.fat_g,
  };
  return OVER_RULES.flatMap((r) => {
    const goal = goalFor[r.key];
    const value = totals[r.key];
    if (!goal || value <= goal * (1 + r.margin)) return [];
    return [{ key: r.key, label: r.label, unit: r.unit, over: Math.round(value - goal), tip: r.tip }];
  });
}

// ---------------------------------------------------------------------------
// Targets from a goal body weight, at a safe, steady pace
// ---------------------------------------------------------------------------

type BodyStats = Pick<Profile, 'sex' | 'birth_year' | 'height_cm' | 'weight_kg' | 'goal' | 'days_per_week'>;

/** Calories a day to stay the same weight (Mifflin-St Jeor BMR x activity). */
export function maintenanceCalories(p: BodyStats): { maintenance: number; bmr: number } | null {
  if (!p.sex || !p.birth_year || !p.height_cm || !p.weight_kg) return null;
  const age = new Date().getFullYear() - p.birth_year;
  const bmr = 10 * Number(p.weight_kg) + 6.25 * Number(p.height_cm) - 5 * age + (p.sex === 'male' ? 5 : -161);
  return { maintenance: bmr * activityFactor(p.days_per_week ?? 3), bmr };
}

export function bmi(weightKg: number, heightCm: number): number {
  return weightKg / (heightCm / 100) ** 2;
}

/** Roughly 7,700 kcal per kg of body weight. */
const KCAL_PER_KG = 7700;
/** Lowest daily calories Spotter will ever suggest. */
const CALORIE_FLOOR = { male: 1500, female: 1200 } as const;

export type GoalPlan = {
  targets: Targets;
  direction: 'lose' | 'gain' | 'maintain';
  /** Planned change in kg per week (negative = losing). */
  weeklyKg: number;
  /** Weeks to reach the goal at this pace, null when maintaining. */
  weeks: number | null;
  /** Why the plan is gentler than asked, or why there's no loss plan. */
  note: string | null;
};

/**
 * Daily targets that move the user toward their goal body weight:
 * lose about 0.5% of body weight a week (at most 0.75 kg), or gain about
 * 0.25% a week (at most 0.35 kg). Never below a calorie floor or the BMR,
 * no weight-loss plan for under-18s, and never toward an underweight goal.
 */
export function goalPlan(p: BodyStats, goalKg: number): GoalPlan | null {
  const m = maintenanceCalories(p);
  if (!m || !p.height_cm || !p.weight_kg || !p.sex) return null;
  const weight = Number(p.weight_kg);
  const age = new Date().getFullYear() - (p.birth_year ?? 0);
  const diff = goalKg - weight;
  const proteinPerKg = PROTEIN_PER_KG[p.goal ?? 'general_fitness'];

  const build = (
    calories: number,
    direction: GoalPlan['direction'],
    weeklyKg: number,
    note: string | null,
  ): GoalPlan => {
    const cals = Math.round(calories / 10) * 10;
    const protein_g = Math.round(weight * Math.max(proteinPerKg, direction === 'lose' ? 2.0 : 1.6));
    const fat_g = Math.round(weight * 0.8);
    const carbs_g = Math.max(0, Math.round((cals - protein_g * 4 - fat_g * 9) / 4));
    return {
      targets: { calories: cals, protein_g, carbs_g, fat_g },
      direction,
      weeklyKg: Math.round(weeklyKg * 100) / 100,
      weeks: weeklyKg ? Math.ceil(Math.abs(diff / weeklyKg)) : null,
      note,
    };
  };

  if (Math.abs(diff) < 1) return build(m.maintenance, 'maintain', 0, null);

  if (diff < 0) {
    if (age < 18) {
      return build(
        m.maintenance,
        'maintain',
        0,
        "Spotter doesn't make weight-loss plans for under-18s. These targets keep your weight steady while you train.",
      );
    }
    if (bmi(goalKg, Number(p.height_cm)) < 18.5) {
      return build(
        m.maintenance,
        'maintain',
        0,
        "That goal is below a healthy weight for your height, so Spotter won't plan a loss toward it. These targets keep your weight steady.",
      );
    }
    const rate = Math.min(0.75, weight * 0.005);
    const floor = Math.max(CALORIE_FLOOR[p.sex], m.bmr);
    const wanted = m.maintenance - (rate * KCAL_PER_KG) / 7;
    const calories = Math.max(floor, wanted);
    const actualRate = ((m.maintenance - calories) * 7) / KCAL_PER_KG;
    if (actualRate < 0.1) {
      return build(
        m.maintenance,
        'maintain',
        0,
        'Your calories are already close to the safe minimum, so Spotter keeps them steady. Training and protein will still help you lean out.',
      );
    }
    return build(
      calories,
      'lose',
      -actualRate,
      calories > wanted ? 'Kept at a safe minimum, so the pace is a little slower.' : null,
    );
  }

  const rate = Math.min(0.35, weight * 0.0025);
  return build(m.maintenance + (rate * KCAL_PER_KG) / 7, 'gain', rate, null);
}

export type WeeklyCheck = {
  status: 'on_track' | 'too_slow' | 'too_fast' | 'wrong_way';
  message: string;
  /** Suggested new targets; null when nothing needs to change. */
  suggestion: Targets | null;
};

/**
 * Compares the real weight trend with the plan and suggests a small calorie
 * change (150 kcal) when it's clearly off. The user decides whether to apply it.
 */
export function weeklyCheck(
  plan: GoalPlan,
  current: Targets,
  actualKgPerWeek: number,
  p: Pick<Profile, 'sex'> & { bmr: number },
  formatKg: (kg: number) => string = (v) => `${Math.round(v * 100) / 100} kg`,
): WeeklyCheck {
  const step = 150;
  const withCalories = (calories: number): Targets => ({
    ...current,
    calories,
    carbs_g: Math.max(0, Math.round((calories - current.protein_g * 4 - current.fat_g * 9) / 4)),
  });
  const floor = Math.max(p.sex ? CALORIE_FLOOR[p.sex] : 1500, p.bmr);
  const kg = (v: number) => formatKg(Math.abs(v));

  if (plan.direction === 'maintain') {
    return { status: 'on_track', message: 'Your targets are set to keep your weight steady.', suggestion: null };
  }
  const planned = plan.weeklyKg; // negative when losing
  const sign = planned < 0 ? -1 : 1;
  const toward = actualKgPerWeek * sign; // positive = moving toward the goal
  const plannedAbs = Math.abs(planned);

  if (toward < -0.05) {
    const next = current.calories + step * sign;
    const ok = sign > 0 || next >= floor;
    return {
      status: 'wrong_way',
      message: `Your weight is moving away from your goal (${kg(actualKgPerWeek)} a week ${actualKgPerWeek > 0 ? 'up' : 'down'}). ${
        ok
          ? `Try ${sign < 0 ? 'eating about 150 kcal less' : 'eating about 150 kcal more'} a day, and log every meal so the numbers are accurate.`
          : 'Your calories are already at the safe minimum, so check your meal logs are complete before changing anything.'
      }`,
      suggestion: ok ? withCalories(next) : null,
    };
  }
  if (toward < plannedAbs * 0.5) {
    const next = current.calories + step * sign;
    const ok = sign > 0 || next >= floor;
    return {
      status: 'too_slow',
      message: `You're ${sign < 0 ? 'losing' : 'gaining'} ${kg(toward)} a week, slower than the planned ${kg(plannedAbs)}. ${
        ok
          ? `${sign < 0 ? 'Eat about 150 kcal less' : 'Eat about 150 kcal more'} a day to get back on pace.`
          : 'Your calories are already at the safe minimum, so keep going. Slow progress is still progress.'
      }`,
      suggestion: ok ? withCalories(next) : null,
    };
  }
  if (toward > plannedAbs * 1.6 && toward > 0.3) {
    return {
      status: 'too_fast',
      message: `You're ${sign < 0 ? 'losing' : 'gaining'} ${kg(toward)} a week, faster than the planned ${kg(plannedAbs)}. ${
        sign < 0
          ? 'Eat about 150 kcal more a day so you keep your muscle and energy.'
          : 'Eat about 150 kcal less a day so most of the gain is muscle, not fat.'
      }`,
      suggestion: withCalories(current.calories - step * sign),
    };
  }
  return {
    status: 'on_track',
    message: `You're on track: ${sign < 0 ? 'losing' : 'gaining'} about ${kg(toward)} a week, close to the plan. Keep it up.`,
    suggestion: null,
  };
}
