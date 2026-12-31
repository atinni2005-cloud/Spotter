import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { goalPlan, maintenanceCalories, profileTargets, type Targets, weeklyCheck } from '../lib/nutrition';
import { supabase } from '../lib/supabase';
import { colors, space } from '../lib/theme';
import { toDisplayWeight } from '../lib/progress';
import type { Profile } from '../lib/types';
import { Button, Card } from './ui';

export const SNOOZE_KEY = 'spotter.goalTargetsSnoozedUntil';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const describe = (t: Targets) =>
  `${t.calories.toLocaleString()} kcal · ${t.protein_g} g protein · ${t.carbs_g} g carbs · ${t.fat_g} g fat a day`;

/**
 * Links the daily targets to the goal body weight. Suggests targets for the goal,
 * then a weekly check against the real weight trend. Nothing changes until the
 * user taps "Use these targets".
 */
export function GoalTargetsCard({
  profile,
  goalKg,
  ratePerWeek,
  onChanged,
}: {
  profile: Profile;
  goalKg: number;
  /** Real weight trend in kg per week, null until there's enough data. */
  ratePerWeek: number | null;
  onChanged: () => Promise<void>;
}) {
  const [snoozed, setSnoozed] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(SNOOZE_KEY).then((v) => setSnoozed(Boolean(v && Number(v) > Date.now())));
  }, []);

  const fmt = (kg: number) => `${toDisplayWeight(kg, profile.units)} ${profile.units}`;
  const plan = goalPlan(profile, goalKg);
  if (!plan) {
    return (
      <Card style={styles.card}>
        <Text style={styles.title}>Daily targets for your goal</Text>
        <Text style={styles.body}>
          Add your sex, birth year and height, and Spotter will set your daily calories and protein to reach{' '}
          {fmt(goalKg)} at a safe pace.
        </Text>
        <Button title="Add my details" variant="secondary" onPress={() => router.push('/nutrition-settings')} />
      </Card>
    );
  }

  const current = profileTargets(profile);
  const m = maintenanceCalories(profile);
  const differs = !current || Math.abs(current.calories - plan.targets.calories) >= 100;

  let title: string;
  let message: string;
  let suggestion: Targets | null;
  if (current && ratePerWeek !== null && m) {
    const check = weeklyCheck(plan, current, ratePerWeek, { sex: profile.sex, bmr: m.bmr }, fmt);
    title = check.status === 'on_track' ? 'Weekly check: on track' : 'Weekly check';
    message = check.message;
    suggestion = check.suggestion;
    // If the saved targets never matched the plan, move to the plan rather than a small step.
    const behind =
      (plan.direction === 'lose' && current.calories > plan.targets.calories + 150) ||
      (plan.direction === 'gain' && current.calories < plan.targets.calories - 150);
    if (suggestion && behind && (check.status === 'too_slow' || check.status === 'wrong_way')) {
      suggestion = plan.targets;
    }
    if (!suggestion && differs && check.status === 'on_track' && plan.direction !== 'maintain') {
      message += ' Your weight has changed since your targets were set, so they can be updated to match.';
      suggestion = plan.targets;
    }
  } else {
    title = 'Daily targets for your goal';
    const eta = plan.weeks ? new Date(Date.now() + plan.weeks * WEEK_MS) : null;
    const when = eta ? eta.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
    message =
      plan.direction === 'maintain'
        ? (plan.note ?? 'You are already at your goal. These targets keep your weight steady.')
        : `To ${plan.direction === 'lose' ? 'lose' : 'gain'} about ${fmt(Math.abs(plan.weeklyKg))} a week, a safe and steady pace, you'd reach ${fmt(goalKg)} around ${when}.${plan.note ? ` ${plan.note}` : ''}`;
    suggestion = differs ? plan.targets : null;
    if (!suggestion) message += ' Your current targets already match this plan.';
  }

  // Nothing to apply and on track: show the check quietly. Snoozed suggestions stay hidden for a week.
  if (suggestion && snoozed) return null;

  async function apply() {
    if (!suggestion) return;
    setSaving(true);
    setError(null);
    const { error: err } = await supabase
      .from('profiles')
      .update({
        calorie_target: suggestion.calories,
        protein_target_g: suggestion.protein_g,
        carbs_target_g: suggestion.carbs_g,
        fat_target_g: suggestion.fat_g,
      })
      .eq('id', profile.id);
    setSaving(false);
    if (err) return setError(err.message);
    await AsyncStorage.setItem(SNOOZE_KEY, String(Date.now() + WEEK_MS));
    setSnoozed(true);
    await onChanged();
  }

  async function snooze() {
    await AsyncStorage.setItem(SNOOZE_KEY, String(Date.now() + WEEK_MS));
    setSnoozed(true);
  }

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{message}</Text>
      {suggestion ? (
        <>
          {current ? <Text style={styles.muted}>Now: {describe(current)}</Text> : null}
          <Text style={styles.strong}>New: {describe(suggestion)}</Text>
          {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
          <View style={styles.row}>
            <Button title="Use these targets" onPress={apply} loading={saving} style={{ flex: 1 }} />
            <Button title="Not now" variant="ghost" onPress={snooze} />
          </View>
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 14 },
  strong: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
});
