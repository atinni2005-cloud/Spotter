import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { loadDietTrend } from '../../components/DietTrendBanner';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoalTargetsCard, SNOOZE_KEY } from '../../components/GoalTargetsCard';
import { BarChart, LineChart, Sparkline } from '../../components/Charts';
import { Button, Card, Chip, ErrorText, Input, Label, Screen } from '../../components/ui';
import { profileTargets, type Targets } from '../../lib/nutrition';
import {
  type DietTrend,
  fromDisplayWeight,
  goalProgress,
  type LiftProgress,
  liftProgress,
  type MuscleProgress,
  muscleProgress,
  type LoggedSet,
  localDateKey,
  toDisplayWeight,
  type WeightLog,
} from '../../lib/progress';
import { supabase } from '../../lib/supabase';
import { colors, radius, space } from '../../lib/theme';
import { useAuth } from '../../providers/AuthProvider';

export default function ProgressScreen() {
  const { session, profile, refreshProfile } = useAuth();
  const units = profile?.units ?? 'kg';
  const [loading, setLoading] = useState(true);
  const [weights, setWeights] = useState<WeightLog[]>([]);
  const [lifts, setLifts] = useState<LiftProgress[]>([]);
  const [muscles, setMuscles] = useState<MuscleProgress[]>([]);
  const [weightOpen, setWeightOpen] = useState(false);
  const [diet, setDiet] = useState<DietTrend | null>(null);
  const [weightInput, setWeightInput] = useState('');
  const [goalInput, setGoalInput] = useState('');
  const [editingGoal, setEditingGoal] = useState(false);
  const [busy, setBusy] = useState<'weight' | 'goal' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 12 * 7 * 24 * 60 * 60 * 1000).toISOString();
    const [weightRes, setRes, dietRes] = await Promise.all([
      supabase.from('weight_logs').select('weight_kg, logged_on').order('logged_on', { ascending: true }).limit(400),
      supabase
        .from('set_logs')
        .select('session_id, exercise_name, set_number, reps, weight, created_at, plan_exercises(reps)')
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .limit(3000),
      loadDietTrend(profile),
    ]);
    if (weightRes.error) setError(weightRes.error.message);
    setWeights((weightRes.data ?? []).map((w) => ({ weight_kg: Number(w.weight_kg), logged_on: w.logged_on })));
    const sets: LoggedSet[] = (setRes.data ?? []).map((s) => {
      // The join comes back as an object (or null) for this many-to-one link.
      const pe = s.plan_exercises as unknown as { reps: string } | { reps: string }[] | null;
      const target = Array.isArray(pe) ? (pe[0]?.reps ?? null) : (pe?.reps ?? null);
      return { ...s, target_reps: target } as LoggedSet;
    });
    setLifts(liftProgress(sets, units));
    setMuscles(muscleProgress(sets));
    setDiet(dietRes);
    setLoading(false);
  }, [profile, units]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const parse = (v: string) => Number(v.replace(',', '.'));

  async function logWeight() {
    const value = parse(weightInput);
    const kg = fromDisplayWeight(value, units);
    if (!Number.isFinite(value) || kg < 30 || kg > 300)
      return setError(`Enter your body weight in ${units}, e.g. 82.5.`);
    if (!session) return;
    setError(null);
    setBusy('weight');
    const { error: err } = await supabase
      .from('weight_logs')
      .upsert(
        { weight_kg: kg, logged_on: localDateKey(new Date()), user_id: session.user.id },
        { onConflict: 'user_id,logged_on' },
      );
    if (!err) await supabase.from('profiles').update({ weight_kg: kg }).eq('id', session.user.id);
    setBusy(null);
    if (err) return setError(err.message);
    setWeightInput('');
    await Promise.all([load(), refreshProfile()]);
  }

  async function saveGoal() {
    const value = parse(goalInput);
    const kg = fromDisplayWeight(value, units);
    if (!Number.isFinite(value) || kg < 30 || kg > 300)
      return setError(`Enter the body weight you want to reach in ${units}, e.g. 80.`);
    if (!session) return;
    setError(null);
    setBusy('goal');
    const { error: err } = await supabase.from('profiles').update({ goal_weight_kg: kg }).eq('id', session.user.id);
    // Start the history from the profile weight so progress has a starting point.
    if (!err && !weights.length && profile?.weight_kg) {
      await supabase
        .from('weight_logs')
        .upsert(
          { weight_kg: Number(profile.weight_kg), logged_on: localDateKey(new Date()), user_id: session.user.id },
          { onConflict: 'user_id,logged_on' },
        );
    }
    setBusy(null);
    if (err) return setError(err.message);
    setEditingGoal(false);
    await AsyncStorage.removeItem(SNOOZE_KEY);
    setGoalInput('');
    await refreshProfile();
    await load();
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const goalKg = profile?.goal_weight_kg ? Number(profile.goal_weight_kg) : null;
  const goal = goalProgress(weights, goalKg, units);
  // Body weight matters most for fat loss and muscle gain; others can turn it on.
  const showWeight =
    weightOpen ||
    profile?.goal === 'lose_fat' ||
    profile?.goal === 'build_muscle' ||
    Boolean(goalKg) ||
    weights.length > 0;
  const latest = weights[weights.length - 1];
  const loggedToday = latest?.logged_on === localDateKey(new Date());
  const fmt = (kg: number) => `${toDisplayWeight(kg, units)} ${units}`;

  return (
    <Screen scroll edges={[]}>
      <ErrorText>{error}</ErrorText>

      {/* ----------------------------- Muscles ---------------------------- */}
      <Label>Muscles</Label>
      <MuscleSection muscles={muscles} />

      {/* ---------------------------- Strength ---------------------------- */}
      <Label>Exercises</Label>
      {lifts.length ? (
        lifts.slice(0, 8).map((l) => <LiftCard key={l.name} lift={l} units={units} />)
      ) : (
        <Card>
          <Text style={styles.body}>
            Log your sets during a workout (Plan tab → Start workout). I'll track your lifts and tell you when it's time
            to go heavier.
          </Text>
        </Card>
      )}

      {/* --------------------------- Body weight -------------------------- */}
      {showWeight ? (
        <>
          <Label>Body weight goal</Label>
          <Card style={{ gap: space.md }}>
            {goalKg && !editingGoal ? (
              <>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.small}>Your body weight now</Text>
                    <Text style={styles.big}>{latest ? fmt(latest.weight_kg) : '—'}</Text>
                  </View>
                  <Pressable onPress={() => setEditingGoal(true)} style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.small}>Your goal</Text>
                    <Text style={styles.link}>{fmt(goalKg)} ✎</Text>
                  </Pressable>
                </View>
                {goal ? (
                  <>
                    <View style={styles.track}>
                      <View style={[styles.fill, { width: `${goal.fraction * 100}%` }]} />
                    </View>
                    <Text style={styles.muted}>
                      {Math.round(goal.fraction * 100)}% of the way from {fmt(goal.startKg)}
                    </Text>
                    <Text style={[styles.body, goal.status === 'wrong_way' && { color: colors.warn }]}>
                      {goal.message}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.body}>Log your body weight below to start tracking.</Text>
                )}
              </>
            ) : (
              <>
                <Text style={styles.body}>
                  Track your body weight (what you weigh on a scale) toward a goal. I'll show how close you are and when
                  you'll get there.
                </Text>
                <View style={{ gap: space.xs }}>
                  <Text style={styles.fieldTitle}>1. The body weight you want to reach</Text>
                  <Text style={styles.small}>
                    For example, if you weigh 85 {units} now and want to lose 5 {units}, enter 80. Want to gain? Enter a
                    higher number.
                  </Text>
                  <View style={styles.inputRow}>
                    <Input
                      style={{ flex: 1, minWidth: 0 }}
                      value={goalInput}
                      onChangeText={setGoalInput}
                      keyboardType="decimal-pad"
                      placeholder={
                        profile?.weight_kg
                          ? `e.g. ${Math.round(toDisplayWeight(Number(profile.weight_kg), units)) - 5}`
                          : 'e.g. 80'
                      }
                      accessibilityLabel={`Goal body weight in ${units}`}
                    />
                    <Text style={styles.unit}>{units}</Text>
                    <Button title="Save" onPress={saveGoal} loading={busy === 'goal'} style={{ minWidth: 84 }} />
                  </View>
                </View>
              </>
            )}

            <View style={{ gap: space.xs }}>
              <Text style={styles.fieldTitle}>
                {goalKg && !editingGoal ? 'Log your body weight' : '2. Your body weight today'}
              </Text>
              <Text style={styles.small}>
                {loggedToday
                  ? `Logged today: ${fmt(latest!.weight_kg)}. Enter a new number to change it.`
                  : 'Step on a scale (best in the morning, before eating) and enter the number. Do this a few times a week.'}
              </Text>
              <View style={styles.inputRow}>
                <Input
                  style={{ flex: 1, minWidth: 0 }}
                  value={weightInput}
                  onChangeText={setWeightInput}
                  keyboardType="decimal-pad"
                  placeholder={
                    profile?.weight_kg ? `e.g. ${toDisplayWeight(Number(profile.weight_kg), units)}` : 'e.g. 85'
                  }
                  accessibilityLabel={`Today's body weight in ${units}`}
                />
                <Text style={styles.unit}>{units}</Text>
                <Button
                  title="Log"
                  variant="secondary"
                  onPress={logWeight}
                  loading={busy === 'weight'}
                  style={{ minWidth: 84 }}
                />
              </View>
            </View>
            {weights.length > 1 ? <WeightChart logs={weights} goal={goal} goalKg={goalKg} units={units} /> : null}
          </Card>
          {goalKg && profile && !editingGoal ? (
            <GoalTargetsCard
              key={goalKg}
              profile={profile}
              goalKg={goalKg}
              ratePerWeek={goal?.status === 'need_data' ? null : (goal?.ratePerWeek ?? null)}
              onChanged={refreshProfile}
            />
          ) : null}
        </>
      ) : (
        <Pressable onPress={() => setWeightOpen(true)}>
          <Text style={styles.link}>+ Track your body weight too</Text>
        </Pressable>
      )}

      {/* ------------------------------ Diet ------------------------------ */}
      <Label>Diet</Label>
      <Card style={{ gap: space.md }}>
        {!profileTargets(profile) ? (
          <>
            <Text style={styles.body}>
              Set your daily calorie and protein targets so I can tell whether your diet is improving.
            </Text>
            <Button title="Set targets" variant="secondary" onPress={() => router.push('/nutrition-settings')} />
          </>
        ) : diet ? (
          <>
            <Text
              style={[
                styles.headline,
                diet.direction === 'improving' && { color: colors.accent },
                diet.direction === 'worsening' && { color: colors.warn },
              ]}
            >
              {diet.headline}
            </Text>
            {diet.details.map((d) => (
              <Text key={d} style={styles.muted}>
                • {d}
              </Text>
            ))}
            {diet.thisWeek ? (
              <Text style={styles.muted}>
                This week's average: {diet.thisWeek.calories} kcal · {diet.thisWeek.protein_g} g protein ·{' '}
                {diet.thisWeek.carbs_g} g carbs · {diet.thisWeek.fat_g} g fat
              </Text>
            ) : null}
            <DietCharts trend={diet} targets={profileTargets(profile)!} />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}

function MuscleSection({ muscles }: { muscles: MuscleProgress[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  if (!muscles.length) {
    return (
      <Card>
        <Text style={styles.body}>
          Log your sets during a workout (Plan tab → Start workout). You'll see how each muscle group (chest, back, legs
          and more) is getting stronger week by week.
        </Text>
      </Card>
    );
  }
  const current = muscles.find((m) => m.muscle === selected) ?? muscles[0];
  const weekLabel = (w: string) => {
    const [y, mo, d] = w.split('-').map(Number);
    return `Week of ${new Date(y, mo - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  };
  const trendColor = (m: MuscleProgress) =>
    m.trend === 'up' ? colors.accent : m.trend === 'down' ? colors.warn : colors.muted;
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;

  return (
    <>
      <View style={styles.tiles}>
        {muscles.map((m) => {
          const active = m.muscle === current.muscle;
          return (
            <Pressable
              key={m.muscle}
              onPress={() => setSelected(m.muscle)}
              style={[styles.tile, active && { borderColor: colors.accent }]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={styles.tileName}>{m.muscle}</Text>
              <Text style={styles.tileValue}>{m.weeks.length > 1 ? pct(m.changePct) : 'New'}</Text>
              {m.weeks.length > 1 ? (
                <Sparkline values={m.weeks.map((w) => w.strengthPct)} width={110} height={28} color={trendColor(m)} />
              ) : (
                <View style={{ height: 28 }} />
              )}
              <Text style={styles.small}>{m.setsPerWeek} sets a week</Text>
            </Pressable>
          );
        })}
      </View>

      <Card style={{ gap: space.sm }}>
        <Text style={styles.headline}>
          {current.muscle}:{' '}
          {current.weeks.length > 1
            ? current.changePct > 0
              ? `${Math.round(current.changePct)}% stronger since you started`
              : current.changePct < 0
                ? `${Math.abs(Math.round(current.changePct))}% weaker than when you started`
                : 'same strength as when you started'
            : 'trained for 1 week so far'}
        </Text>
        {current.weeks.length > 1 ? (
          <LineChart
            points={current.weeks.map((w) => {
              const [y, mo, d] = w.week.split('-').map(Number);
              return { x: new Date(y, mo - 1, d).getTime(), y: w.strengthPct, label: weekLabel(w.week) };
            })}
            formatY={(v) => pct(v)}
            target={0}
          />
        ) : (
          <Text style={styles.muted}>Keep logging and the chart appears after your second week.</Text>
        )}
        <Text style={styles.fieldTitle}>Sets per week</Text>
        <BarChart
          height={110}
          bars={current.weeks
            .slice(-12)
            .map((w) => ({ label: weekLabel(w.week).replace('Week of ', ''), value: w.sets }))}
          formatY={(v) => `${Math.round(v)}`}
        />
        <Text style={styles.small}>
          Strength is worked out from your best set of each exercise every week, compared with your first week. It shows
          strength, not muscle size. Based on: {current.exercises.slice(0, 5).join(', ')}
          {current.exercises.length > 5 ? ` and ${current.exercises.length - 5} more` : ''}. Tap a chart for exact
          values.
        </Text>
      </Card>
    </>
  );
}

function LiftCard({ lift, units }: { lift: LiftProgress; units: string }) {
  const [open, setOpen] = useState(false);
  const canChart = lift.history.length >= 2;
  const badge =
    lift.ready === 'now'
      ? { text: 'Add weight', color: colors.accent }
      : lift.ready === 'soon'
        ? { text: 'Almost', color: colors.warn }
        : lift.ready === 'not_yet'
          ? { text: 'Building', color: colors.muted }
          : null;
  return (
    <Pressable onPress={() => canChart && setOpen((o) => !o)} disabled={!canChart}>
      <Card style={{ gap: space.xs }}>
        <View style={styles.rowBetween}>
          <Text style={styles.liftName} numberOfLines={1}>
            {lift.name}
          </Text>
          {badge ? (
            <View style={[styles.badge, { borderColor: badge.color }]}>
              <Text style={[styles.badgeText, { color: badge.color }]}>{badge.text}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.rowBetween}>
          {lift.latestE1rm ? (
            <Text style={[styles.muted, { flex: 1 }]}>
              Est. max {lift.latestE1rm} {units}
              {lift.changePct !== null
                ? ` · ${lift.changePct >= 0 ? '+' : ''}${lift.changePct}% over ${lift.sessions} sessions`
                : ''}
            </Text>
          ) : (
            <View />
          )}
          {canChart && !open ? <Sparkline values={lift.history.map((h) => h.e1rm)} /> : null}
        </View>
        {open ? (
          <View style={{ marginVertical: space.sm, gap: space.xs }}>
            <LineChart
              points={lift.history.map((h) => ({
                x: new Date(h.date).getTime(),
                y: h.e1rm,
                label: new Date(h.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
              }))}
              formatY={(v) => `${Math.round(v)}`}
            />
            <Text style={styles.small}>
              Estimated one-rep max per session ({units}), worked out from your best set.
            </Text>
          </View>
        ) : null}
        <Text style={styles.body}>{lift.advice}</Text>
        {canChart ? <Text style={styles.small}>{open ? 'Tap to hide the chart' : 'Tap for the chart'}</Text> : null}
      </Card>
    </Pressable>
  );
}

function WeightChart({
  logs,
  goal,
  goalKg,
  units,
}: {
  logs: WeightLog[];
  goal: ReturnType<typeof goalProgress>;
  goalKg: number | null;
  units: 'kg' | 'lb';
}) {
  const recent = logs.slice(-60);
  const points = recent.map((l) => {
    const [y, m, d] = l.logged_on.split('-').map(Number);
    const x = new Date(y, m - 1, d).getTime();
    return {
      x,
      y: toDisplayWeight(l.weight_kg, units),
      label: new Date(x).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    };
  });
  // Show the projected path to the goal when it's within about 6 months.
  const lastX = points[points.length - 1].x;
  const showProjection = goal?.eta && goalKg && goal.eta.getTime() - lastX < 183 * 24 * 60 * 60 * 1000;
  const projection = showProjection
    ? { x: goal!.eta!.getTime(), y: toDisplayWeight(goalKg!, units), label: 'Goal (projected)' }
    : null;
  return (
    <View style={{ gap: space.xs }}>
      <LineChart
        points={points}
        formatY={(v) => `${Math.round(v * 10) / 10}`}
        target={goalKg ? toDisplayWeight(goalKg, units) : null}
        targetLabel="Goal"
        projection={projection}
      />
      <Text style={styles.small}>
        Your weigh-ins ({units}){projection ? '. Dotted line: where your current pace takes you.' : ''} Tap the chart
        for exact values.
      </Text>
    </View>
  );
}

type DietView = 'score' | 'calories' | 'protein';

function DietCharts({ trend, targets }: { trend: DietTrend; targets: Targets }) {
  const [view, setView] = useState<DietView>('score');
  const now = new Date();
  const label = (i: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - (14 - i)).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  const scoreColor = (s: number) => (s >= 75 ? colors.accent : s >= 50 ? colors.warn : colors.danger);
  const bars = trend.daily.map((d, i) => {
    if (!d) return { label: label(i), value: null };
    if (view === 'score')
      return {
        label: label(i),
        value: d.score,
        color: scoreColor(d.score),
        detail: `${Math.round(d.calories)} kcal · ${Math.round(d.protein_g)} g protein`,
      };
    if (view === 'calories') {
      const off = Math.abs(d.calories - targets.calories) / targets.calories;
      return { label: label(i), value: Math.round(d.calories), color: off <= 0.1 ? colors.accent : colors.warn };
    }
    return {
      label: label(i),
      value: Math.round(d.protein_g),
      color: d.protein_g >= targets.protein_g * 0.9 ? colors.accent : colors.warn,
    };
  });
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.chips}>
        <Chip label="Score" selected={view === 'score'} onPress={() => setView('score')} />
        <Chip label="Calories" selected={view === 'calories'} onPress={() => setView('calories')} />
        <Chip label="Protein" selected={view === 'protein'} onPress={() => setView('protein')} />
      </View>
      <BarChart
        bars={bars}
        max={view === 'score' ? 100 : undefined}
        formatY={(v) =>
          view === 'score' ? `${Math.round(v)}` : view === 'calories' ? `${Math.round(v)}` : `${Math.round(v)} g`
        }
        target={view === 'calories' ? targets.calories : view === 'protein' ? targets.protein_g : null}
        targetLabel="Target"
      />
      <Text style={styles.small}>
        {view === 'score'
          ? 'Last 14 days. Score out of 100: how close each day was to your calorie, protein, carb and fat targets. Green 75+, amber 50 to 74, red under 50.'
          : view === 'calories'
            ? 'Calories per day for the last 14 days. Green: within 10% of your target.'
            : 'Protein per day for the last 14 days. Green: at least 90% of your target.'}{' '}
        Tap a bar for details.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  inputRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  fieldTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  unit: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  big: { color: colors.text, fontSize: 28, fontWeight: '800' },
  link: { color: colors.accent, fontWeight: '700' },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  headline: { color: colors.text, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  small: { color: colors.muted, fontSize: 12 },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  fill: { height: 10, borderRadius: radius.pill, backgroundColor: colors.accent },
  liftName: { color: colors.text, fontSize: 16, fontWeight: '700', flex: 1 },
  badge: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '48.5%',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  tileName: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  tileValue: { color: colors.text, fontSize: 22, fontWeight: '800' },
  chips: { flexDirection: 'row', gap: space.sm },
});
